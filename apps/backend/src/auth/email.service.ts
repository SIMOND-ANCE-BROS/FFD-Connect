import { Injectable, Logger } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { UserRole } from "@prisma/client";
import { Resend } from "resend";
import { CircuitBreakerService } from "../common/circuit-breaker/circuit-breaker.service";
import {
  EmailContent,
  plainName,
  RenderedEmail,
  renderEmail,
} from "../common/email/email-layout";
import { getErrorMessage } from "../utils/error.utils";
import { maskEmail } from "../utils/pii.utils";
import { withTimeout } from "../utils/timeout.utils";

/** Upper bound of one Resend call made through the circuit breaker. */
export const EMAIL_SEND_TIMEOUT_MS = 8_000;

/** A Resend refusal, with its HTTP status when Resend gave one. */
export class EmailSendError extends Error {
  constructor(
    message: string,
    readonly statusCode: number | null | undefined,
  ) {
    super(`Failed to send email: ${message}`);
    this.name = "EmailSendError";
  }
}

/**
 * Loggable cause of a failed send. A Resend refusal is reduced to its status:
 * its message may quote the recipient address (RGPD, #527).
 */
function describeSendFailure(error: unknown): string {
  if (error instanceof EmailSendError) {
    return `refused by Resend (status ${error.statusCode ?? "unknown"})`;
  }
  return getErrorMessage(error);
}

/** Roles an admin can create and invite. ADMIN is granted afterwards, never invited. */
export type InvitationRole = Exclude<UserRole, "ADMIN">;

const INVITATION_COPY: Record<
  InvitationRole,
  { subject: string; intro: string; next: string }
> = {
  LICENSEE: {
    subject: "Votre compte FFD Connect",
    intro: "Un compte licencié vient d'être créé pour vous sur FFD Connect.",
    next: "Vous pourrez ensuite vous connecter à l'application avec cet email.",
  },
  CLUB: {
    subject: "Votre accès club FFD Connect",
    intro: "Un compte club vient d'être créé pour vous sur FFD Connect.",
    next: "Vous pourrez ensuite gérer votre club depuis l'application.",
  },
  STAFF: {
    subject: "Votre accès staff FFD Connect",
    intro: "Un compte staff vient d'être créé pour vous sur FFD Connect.",
    next: "Vous pourrez ensuite accéder aux outils de la fédération dans l'application.",
  },
};

/**
 * Service d'envoi d'email pour la réinitialisation de mot de passe
 * Utilise Resend comme service d'envoi d'emails transactionnels
 *
 * Configuration requise dans .env:
 * - RESEND_API_KEY: Clé API Resend
 * - RESEND_FROM_EMAIL: Email de l'expéditeur (doit être vérifié dans Resend)
 */
@Injectable()
export class EmailService {
  private readonly logger = new Logger(EmailService.name);
  private readonly resend: Resend | null = null;
  private readonly fromEmail: string;

  constructor(
    private readonly configService: ConfigService,
    private readonly breaker: CircuitBreakerService,
  ) {
    const apiKey = this.configService.get<string>("RESEND_API_KEY");
    this.fromEmail =
      this.configService.get<string>("RESEND_FROM_EMAIL") ??
      "onboarding@resend.dev";

    if (apiKey) {
      this.resend = new Resend(apiKey);
      this.logger.log("Resend email service initialized");
    } else {
      this.logger.warn(
        "RESEND_API_KEY not configured or ConfigService missing. Email sending will be logged only.",
      );
    }
  }

  /**
   * Envoie un email de réinitialisation de mot de passe
   *
   * @param email - Email du destinataire
   * @param resetToken - Token de réinitialisation
   * @param resetUrl - URL de réinitialisation (optionnel)
   */
  async sendPasswordResetEmail(
    email: string,
    resetToken: string,
    resetUrl?: string,
  ): Promise<void> {
    const url =
      resetUrl ??
      `${
        this.configService.get<string>("FRONTEND_URL") ??
        "http://localhost:3000"
      }/reset-password?token=${resetToken}`;

    // Without Resend, only log: never the token nor the address (RGPD, #527).
    if (!this.resend) {
      this.logger.log(
        `Password reset email for ${maskEmail(email)} (no Resend config, URL not sent)`,
      );
      return;
    }

    try {
      const id = await this.send(
        this.resend,
        "email-auth",
        {
          to: email,
          subject: "Réinitialisation de votre mot de passe",
          ...this.passwordResetEmail(url),
        },
        "resend:password-reset",
      );
      this.logger.log(
        `Password reset email sent successfully to ${maskEmail(email)} (ID: ${id})`,
      );
    } catch (error) {
      this.logger.error(
        `Error sending password reset email to ${maskEmail(email)}: ${describeSendFailure(error)}`,
      );
      throw error;
    }
  }

  /** Invitation of an account created from the admin back-office. */
  async sendInvitationEmail(
    email: string,
    token: string,
    firstName: string,
    role: InvitationRole,
  ): Promise<void> {
    const url = `${
      this.configService.get<string>("FRONTEND_URL") ?? "http://localhost:3000"
    }/reset-password?token=${token}`;
    const copy = INVITATION_COPY[role];

    if (!this.resend) {
      this.logger.log(
        `Invitation email for ${maskEmail(email)} (no Resend config, URL not sent)`,
      );
      return;
    }

    try {
      const id = await this.send(
        this.resend,
        "email",
        {
          to: email,
          subject: copy.subject,
          ...this.invitationEmail(url, firstName, copy),
        },
        "resend:invitation",
      );
      this.logger.log(
        `Invitation email sent to ${maskEmail(email)} (ID: ${id})`,
      );
    } catch (error) {
      this.logger.error(
        `Failed to send invitation email: ${describeSendFailure(error)}`,
      );
      throw error;
    }
  }

  /**
   * Security notice to the PREVIOUS login address after an administrator
   * changed it (#448). It names neither the new address nor any link: the
   * person only learns that the change happened and whom to contact.
   * Circuit breaker + timeout; throws on failure, the caller degrades.
   */
  async sendEmailChangedNotice(
    previousEmail: string,
    firstName: string,
  ): Promise<void> {
    if (!this.resend) {
      this.logger.log("Email-changed notice not sent (no Resend config)");
      return;
    }
    await this.send(
      this.resend,
      "email",
      {
        to: previousEmail,
        subject: "L'email de votre compte FFD Connect a été modifié",
        ...this.emailChangedEmail(firstName),
      },
      "resend:email-changed",
    );
  }

  /** Whether e-mails really leave (Resend configured), not just logged. */
  canSend(): boolean {
    return this.resend !== null;
  }

  /**
   * Inactive-account warning (#991), 30 days before the deletion announced by
   * the privacy policy (3 years without login). Unlike the other mails it
   * THROWS when Resend is not configured: the purge records the warning only
   * once it really left, and never deletes an account it did not warn.
   * Circuit breaker + timeout; throws on failure, the caller degrades.
   * Returns the Resend message id: the proof the provider accepted it.
   */
  async sendInactiveAccountWarning(
    email: string,
    firstName: string,
    deletionDate: Date,
  ): Promise<string> {
    if (!this.resend) {
      throw new Error("Inactive-account warning not sent (no Resend config)");
    }
    return this.send(
      this.resend,
      "email",
      {
        to: email,
        subject: "Votre compte FFD Connect va être supprimé",
        ...this.inactiveAccountWarningEmail(firstName, deletionDate),
      },
      "resend:inactive-account-warning",
    );
  }

  /**
   * One Resend call through a circuit breaker, bounded by
   * EMAIL_SEND_TIMEOUT_MS (ADR-0009, #464). Password resets use their own
   * `email-auth` breaker so a forgot-password flood cannot block the other
   * mails (`email`). Resend reports failures in its result instead of
   * throwing: they are rethrown with their status so the breaker counts
   * outages (5xx, 401/403, 429, network) but not refused messages (4xx).
   * Returns the Resend message id; throws on any failure, the caller degrades.
   */
  private async send(
    resend: Resend,
    breakerKey: "email" | "email-auth",
    message: { to: string; subject: string } & RenderedEmail,
    label: string,
  ): Promise<string> {
    return this.breaker.fire(breakerKey, async () => {
      const { data, error } = await withTimeout(
        resend.emails.send({ from: this.fromEmail, ...message }),
        EMAIL_SEND_TIMEOUT_MS,
        label,
      );
      if (error) throw new EmailSendError(error.message, error.statusCode);
      return data.id;
    });
  }

  private render(content: EmailContent): RenderedEmail {
    return renderEmail(content, this.configService.get<string>("FRONTEND_URL"));
  }

  private emailChangedEmail(firstName: string): RenderedEmail {
    return this.render({
      title: "L'email de votre compte a été modifié",
      firstName: plainName(firstName),
      intro: [
        "Un administrateur de FFD Connect a modifié l'adresse email de connexion de votre compte. Cette adresse-ci n'est plus associée à votre compte.",
        "Par sécurité, vos sessions ouvertes ont été fermées : reconnectez-vous avec votre nouvelle adresse et votre mot de passe habituel.",
      ],
      notice:
        "Si vous n'êtes pas à l'origine de cette demande, contactez au plus vite votre club ou la fédération.",
    });
  }

  private inactiveAccountWarningEmail(
    firstName: string,
    deletionDate: Date,
  ): RenderedEmail {
    const date = new Intl.DateTimeFormat("fr-FR", {
      day: "numeric",
      month: "long",
      year: "numeric",
      timeZone: "Europe/Paris",
    }).format(deletionDate);
    return this.render({
      title: "Votre compte va être supprimé",
      firstName: plainName(firstName),
      intro: [
        "Vous ne vous êtes pas connecté à FFD Connect depuis bientôt 3 ans. Comme l'annonce notre politique de confidentialité, un compte est supprimé 3 ans après la dernière connexion, avec les données qui y sont liées.",
      ],
      notice: `Sans connexion de votre part, votre compte sera supprimé définitivement à partir du ${date}.`,
      outro: [
        "Pour le conserver, il vous suffit de vous connecter à l'application FFD Connect avant cette date. Si vous avez oublié votre mot de passe, utilisez « Mot de passe oublié » sur l'écran de connexion. Si vous ne parvenez pas à vous connecter, contactez votre club ou la fédération.",
        "Si vous n'avez plus besoin de ce compte, vous n'avez rien à faire.",
      ],
    });
  }

  private invitationEmail(
    url: string,
    firstName: string,
    copy: { subject: string; intro: string; next: string },
  ): RenderedEmail {
    return this.render({
      title: copy.subject,
      firstName: plainName(firstName),
      intro: [copy.intro, "Pour l'activer, choisissez votre mot de passe :"],
      button: { label: "Définir mon mot de passe", url },
      outro: [
        "Ce lien est valable 7 jours et ne peut servir qu'une fois.",
        copy.next,
        "Si vous n'attendiez pas cet email, ignorez-le.",
      ],
    });
  }

  private passwordResetEmail(url: string): RenderedEmail {
    return this.render({
      title: "Réinitialisation de votre mot de passe",
      intro: [
        "Vous avez demandé à réinitialiser le mot de passe de votre compte FFD Connect. Choisissez-en un nouveau :",
      ],
      button: { label: "Réinitialiser mon mot de passe", url },
      notice: "Ce lien expire dans 1 heure.",
      outro: [
        "Si vous n'avez pas demandé cette réinitialisation, ignorez cet email. Votre mot de passe ne sera pas modifié.",
      ],
    });
  }
}
