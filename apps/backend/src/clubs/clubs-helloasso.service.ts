// apps/backend/src/clubs/clubs-helloasso.service.ts
import {
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
  ServiceUnavailableException,
} from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import {
  BookingStatus,
  ClubRegistrationMode,
  PaymentProvider,
  Prisma,
} from "@prisma/client";
import { API_GLOBAL_PREFIX } from "../common/api-prefix";
import { CodedBadRequestException } from "../common/errors/coded-bad-request.exception";
import { SecretDecryptionError } from "../common/crypto/secret-cipher";
import { SecretCipherService } from "../common/crypto/secret-cipher.service";
import { clubHelloAssoSecretContext } from "../common/crypto/secret-contexts";
import {
  clubHelloAssoCredentialsSelect,
  clubHelloAssoStatusSelect,
  clubIdNameSelect,
  clubNameRegistrationModeSelect,
  clubRegistrationModeSelect,
  competitionOrganizerSelect,
  userClubIdSelect,
} from "../utils/prisma-selects";
import {
  type HelloAssoCredentials,
  HelloAssoService,
  isRejectedCredentials,
} from "../payment/hello-asso.service";
import { SEAT_HOLD_DURATION_MS } from "../payment/seat-hold.service";
import { PrismaService } from "../prisma/prisma.service";
import { ClubsService } from "./clubs.service";
import type {
  ConnectHelloAssoDto,
  ConnectHelloAssoResultDto,
} from "./dto/connect-helloasso.dto";

export const DISCONNECT_REFUNDS_OWED_MESSAGE =
  "Des remboursements sont encore dus à des acheteurs de places. Effectuez-les dans HelloAsso avant de délier ou de changer de compte.";
export const DISCONNECT_PAYMENTS_IN_PROGRESS_MESSAGE =
  "Des places sont en cours de paiement sur ce compte. Réessayez dans une heure.";

export const HELLOASSO_KEY_REJECTED_MESSAGE =
  "HelloAsso ne reconnaît pas cette clé. Recopiez le Client ID et le Client Secret depuis HelloAsso, rubrique Mon compte puis Intégrations et API.";
export const HELLOASSO_UNREACHABLE_MESSAGE =
  "HelloAsso ne répond pas. Réessayez dans quelques minutes.";
export const HELLOASSO_ORGANIZATION_UNKNOWN_MESSAGE =
  "HelloAsso ne connaît pas cette association, ou cette clé n'y donne pas accès. Vérifiez son nom dans l'adresse de votre page HelloAsso.";
export const HELLOASSO_ORGANIZATION_REQUIRED_MESSAGE =
  "HelloAsso n'a pas indiqué à quelle association appartient cette clé. Saisissez son nom tel qu'il apparaît dans l'adresse de votre page HelloAsso.";

@Injectable()
export class ClubsHelloAssoService {
  private readonly logger = new Logger(ClubsHelloAssoService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly clubsService: ClubsService,
    private readonly secretCipher: SecretCipherService,
    private readonly helloAsso: HelloAssoService,
    private readonly configService: ConfigService,
  ) {}

  async getMyClubHelloAssoStatus(organizerUserId: string): Promise<{
    clubName: string;
    helloAssoConnected: boolean;
    organizationSlug: string | null;
    registrationMode: ClubRegistrationMode;
  }> {
    const clubId = await this.clubsService.getClubIdForOrganizer(
      organizerUserId,
      "Only organizers can manage club HelloAsso",
    );
    const club = await this.prisma.club.findUnique({
      where: { id: clubId },
      select: clubHelloAssoStatusSelect,
    });
    if (!club) throw new NotFoundException("Club not found");
    const helloAssoConnected = !!(
      club.helloAssoClientId &&
      club.helloAssoClientSecret &&
      club.helloAssoOrgSlug
    );

    return {
      clubName: club.name,
      helloAssoConnected,
      organizationSlug: helloAssoConnected ? club.helloAssoOrgSlug : null,
      registrationMode: club.registrationMode,
    };
  }

  /**
   * Récupère le mode d'inscription du club d'un utilisateur (par clubId, ou le seul club que désigne son clubName).
   * Retourne MEMBERS_AUTO_CONFIRM si l'utilisateur n'a pas de club ou si le club n'existe pas encore.
   */
  async getRegistrationModeForUser(
    userId: string,
  ): Promise<ClubRegistrationMode> {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: userClubIdSelect,
    });
    const club = user?.clubId
      ? await this.prisma.club.findUnique({
          where: { id: user.clubId },
          select: clubRegistrationModeSelect,
        })
      : null;
    return club?.registrationMode ?? ClubRegistrationMode.MEMBERS_AUTO_CONFIRM;
  }

  /**
   * Met à jour le mode d'inscription du club de l'organisateur.
   */
  async setRegistrationMode(
    organizerUserId: string,
    mode: ClubRegistrationMode,
  ): Promise<{ clubName: string; registrationMode: ClubRegistrationMode }> {
    const clubId = await this.clubsService.getClubIdForOrganizer(
      organizerUserId,
      "Only organizers can set club registration mode",
    );
    const updated = await this.prisma.club.update({
      where: { id: clubId },
      data: { registrationMode: mode },
      select: clubNameRegistrationModeSelect,
    });
    return {
      clubName: updated.name,
      registrationMode: updated.registrationMode,
    };
  }

  /**
   * Connects (or replaces) the HelloAsso account of the organiser's club
   * (#1582): the key is tried before it is stored, its organisation is read
   * from HelloAsso, and our notification address is registered there.
   */
  async connectHelloAsso(
    organizerUserId: string,
    dto: ConnectHelloAssoDto,
  ): Promise<ConnectHelloAssoResultDto> {
    const clubId = await this.clubsService.getClubIdForOrganizer(
      organizerUserId,
      "Only organizers can connect HelloAsso",
    );
    const club = await this.prisma.club.findUnique({
      where: { id: clubId },
      select: clubIdNameSelect,
    });
    if (!club) throw new NotFoundException("Club not found");
    const clientId = dto.clientId.trim();
    const clientSecret = dto.clientSecret.trim();
    const organizationSlug = await this.resolveOrganization(
      clientId,
      clientSecret,
      dto.organizationSlug,
    );
    // A new key for the same association is always accepted; another
    // association means leaving the current account, as when unlinking it.
    const previous = await this.readCredentials(club.id);
    const leftAccount =
      previous && previous.organizationSlug !== organizationSlug
        ? previous
        : null;
    if (leftAccount) await this.assertAccountCanBeLeft(club.id);
    await this.prisma.club.update({
      where: { id: club.id },
      data: {
        helloAssoClientId: clientId,
        // Encrypted at rest (#389); plaintext only while no key is configured.
        helloAssoClientSecret: this.secretCipher.encrypt(
          clientSecret,
          clubHelloAssoSecretContext(club.id),
        ),
        helloAssoOrgSlug: organizationSlug,
      },
    });

    if (leftAccount) await this.stopNotifications(leftAccount);
    const notificationUrl = this.notificationUrl();
    const registered =
      notificationUrl !== null &&
      (await this.helloAsso.registerNotificationUrl(
        { clientId, clientSecret, organizationSlug },
        notificationUrl,
      ));
    return {
      clubName: club.name,
      helloAssoConnected: true,
      organizationSlug,
      notificationUrlToRegister: registered ? null : notificationUrl,
    };
  }

  /**
   * HelloAsso's answer wins over the name typed by the club, which only
   * settles what HelloAsso does not tell (no answer, several organisations).
   */
  private async resolveOrganization(
    clientId: string,
    clientSecret: string,
    typedSlug: string | undefined,
  ): Promise<string> {
    let slugs: string[];
    try {
      slugs = await this.helloAsso.listOrganizationSlugs(
        clientId,
        clientSecret,
      );
    } catch (error) {
      if (isRejectedCredentials(error)) {
        throw new CodedBadRequestException(
          "HELLOASSO_KEY_REJECTED",
          HELLOASSO_KEY_REJECTED_MESSAGE,
        );
      }
      throw new ServiceUnavailableException(HELLOASSO_UNREACHABLE_MESSAGE);
    }
    if (slugs.length === 1) return slugs[0];
    if (typedSlug) {
      if (
        slugs.length > 0
          ? slugs.includes(typedSlug)
          : await this.organizationExists(clientId, clientSecret, typedSlug)
      ) {
        return typedSlug;
      }
      throw new CodedBadRequestException(
        "HELLOASSO_ORGANIZATION_REQUIRED",
        HELLOASSO_ORGANIZATION_UNKNOWN_MESSAGE,
      );
    }
    throw new CodedBadRequestException(
      "HELLOASSO_ORGANIZATION_REQUIRED",
      HELLOASSO_ORGANIZATION_REQUIRED_MESSAGE,
    );
  }

  private async organizationExists(
    clientId: string,
    clientSecret: string,
    organizationSlug: string,
  ): Promise<boolean> {
    try {
      return await this.helloAsso.organizationExists({
        clientId,
        clientSecret,
        organizationSlug,
      });
    } catch {
      throw new ServiceUnavailableException(HELLOASSO_UNREACHABLE_MESSAGE);
    }
  }

  /**
   * Best effort. Kept while another club sells on the same HelloAsso
   * account: without notifications its paid seats would never be confirmed.
   */
  private async stopNotifications(
    credentials: HelloAssoCredentials,
  ): Promise<void> {
    const stillUsed = await this.prisma.club.count({
      where: { helloAssoOrgSlug: credentials.organizationSlug },
    });
    if (stillUsed === 0) {
      await this.helloAsso.removeNotificationUrl(credentials);
    }
  }

  /** Public address of our HelloAsso webhook; null when none is configured. */
  private notificationUrl(): string | null {
    const appUrl = this.configService.get<string>("APP_URL");
    if (!appUrl) {
      this.logger.warn("APP_URL is not set: no HelloAsso notification address");
      return null;
    }
    return `${appUrl.replace(/\/+$/, "")}/${API_GLOBAL_PREFIX}/payment/webhook/helloasso`;
  }

  /**
   * Erases the HelloAsso credentials of the organiser's club (#1563). Refused
   * while they are still needed to read a payment back: a refund owed (settled
   * by HelloAsso's notification), or a checkout HelloAsso may still accept.
   * Seats already paid are kept.
   */
  async disconnectHelloAsso(
    organizerUserId: string,
  ): Promise<{ clubName: string; helloAssoConnected: false }> {
    const clubId = await this.clubsService.getClubIdForOrganizer(
      organizerUserId,
      "Only organizers can disconnect HelloAsso",
    );
    await this.assertAccountCanBeLeft(clubId);
    const credentials = await this.readCredentials(clubId);
    const club = await this.prisma.club.update({
      where: { id: clubId },
      data: {
        helloAssoClientId: null,
        helloAssoClientSecret: null,
        helloAssoOrgSlug: null,
      },
      select: clubIdNameSelect,
    });
    if (credentials) await this.stopNotifications(credentials);
    return { clubName: club.name, helloAssoConnected: false };
  }

  /** 409 while the current account is still needed to read a payment back. */
  private async assertAccountCanBeLeft(clubId: string): Promise<void> {
    const now = Date.now();
    const onThisAccount: Prisma.SeatBookingWhereInput = {
      competition: { organizerClubId: clubId },
      // NULL is read as HelloAsso (#388).
      OR: [
        { paymentProvider: null },
        { paymentProvider: PaymentProvider.HELLOASSO },
      ],
    };
    const [refundsOwed, paymentsInProgress] = await Promise.all([
      this.prisma.seatBooking.count({
        where: { ...onThisAccount, refundOwedAt: { not: null } },
      }),
      this.prisma.seatBooking.count({
        where: {
          AND: [
            onThisAccount,
            {
              OR: [
                {
                  status: BookingStatus.PENDING,
                  expiresAt: { gt: new Date(now) },
                },
                // Hold given up, checkout page maybe still open.
                {
                  status: {
                    in: [
                      BookingStatus.PENDING,
                      BookingStatus.EXPIRED,
                      BookingStatus.CANCELLED,
                    ],
                  },
                  checkoutCreatedAt: {
                    gt: new Date(now - SEAT_HOLD_DURATION_MS),
                  },
                },
              ],
            },
          ],
        },
      }),
    ]);
    if (refundsOwed > 0) {
      throw new ConflictException(DISCONNECT_REFUNDS_OWED_MESSAGE);
    }
    if (paymentsInProgress > 0) {
      throw new ConflictException(DISCONNECT_PAYMENTS_IN_PROGRESS_MESSAGE);
    }
  }

  /**
   * Récupère les identifiants HelloAsso du club organisateur d'une compétition
   * (`organizerClubId`, jamais un nom de club — #408). Utilisé par le flux de paiement.
   */
  async getHelloAssoCredentialsForCompetition(
    competitionId: string,
  ): Promise<HelloAssoCredentials | null> {
    const competition = await this.prisma.competition.findUnique({
      where: { id: competitionId },
      select: competitionOrganizerSelect,
    });
    if (!competition) return null;
    const clubId = competition.organizerClubId;
    if (!clubId) return null;
    return this.readCredentials(clubId);
  }

  /** The club's credentials, decrypted; null when not (readably) connected. */
  private async readCredentials(
    clubId: string,
  ): Promise<HelloAssoCredentials | null> {
    const club = await this.prisma.club.findUnique({
      where: { id: clubId },
      select: clubHelloAssoCredentialsSelect,
    });
    if (
      !club?.helloAssoClientId ||
      !club.helloAssoClientSecret ||
      !club.helloAssoOrgSlug
    ) {
      return null;
    }

    let clientSecret: string;
    let needsReEncryption: boolean;
    try {
      ({ plaintext: clientSecret, needsReEncryption } =
        this.secretCipher.decrypt(
          club.helloAssoClientSecret,
          clubHelloAssoSecretContext(club.id),
        ));
    } catch (error) {
      // Never log the stored value. Without readable credentials the club is
      // treated as not connected (same as before it connected HelloAsso).
      this.logger.error(
        `HelloAsso secret of club ${club.id} could not be decrypted: ${
          error instanceof SecretDecryptionError
            ? error.message
            : "unexpected error"
        }`,
      );
      return null;
    }
    if (needsReEncryption) {
      await this.reEncryptSecret(
        club.id,
        club.helloAssoClientSecret,
        clientSecret,
      );
    }

    return {
      clientId: club.helloAssoClientId,
      clientSecret,
      organizationSlug: club.helloAssoOrgSlug,
    };
  }

  /**
   * Lazy migration (#389): rewrites a legacy plaintext secret (or one
   * encrypted with the previous key) with the current key. Compare-and-set on
   * the stored value so a concurrent `connectHelloAsso` is never overwritten.
   * Best effort: a failure is logged and never breaks the payment flow.
   */
  private async reEncryptSecret(
    clubId: string,
    storedValue: string,
    plaintext: string,
  ): Promise<void> {
    try {
      await this.prisma.club.updateMany({
        where: { id: clubId, helloAssoClientSecret: storedValue },
        data: {
          helloAssoClientSecret: this.secretCipher.encrypt(
            plaintext,
            clubHelloAssoSecretContext(clubId),
          ),
        },
      });
    } catch (error) {
      this.logger.warn(
        // Error name only: a Prisma error message can echo the query
        // arguments, i.e. the secret.
        `HelloAsso secret of club ${clubId} could not be re-encrypted (${
          error instanceof Error ? error.name : "unknown error"
        })`,
      );
    }
  }
}
