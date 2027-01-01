// apps/backend/src/clubs/clubs-helloasso.service.ts
import {
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
} from "@nestjs/common";
import {
  BookingStatus,
  ClubRegistrationMode,
  PaymentProvider,
  Prisma,
} from "@prisma/client";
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
import { SEAT_HOLD_DURATION_MS } from "../payment/seat-hold.service";
import { PrismaService } from "../prisma/prisma.service";
import { ClubsService } from "./clubs.service";
import type { ConnectHelloAssoDto } from "./dto/connect-helloasso.dto";

export const DISCONNECT_REFUNDS_OWED_MESSAGE =
  "Des remboursements sont encore dus à des acheteurs de places. Effectuez-les dans HelloAsso avant de délier le compte.";
export const DISCONNECT_PAYMENTS_IN_PROGRESS_MESSAGE =
  "Des places sont en cours de paiement sur ce compte. Réessayez dans une heure.";

@Injectable()
export class ClubsHelloAssoService {
  private readonly logger = new Logger(ClubsHelloAssoService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly clubsService: ClubsService,
    private readonly secretCipher: SecretCipherService,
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
   * Connecte ou met à jour le compte HelloAsso du club de l'organisateur.
   */
  async connectHelloAsso(
    organizerUserId: string,
    dto: ConnectHelloAssoDto,
  ): Promise<{ clubName: string; helloAssoConnected: true }> {
    const clubId = await this.clubsService.getClubIdForOrganizer(
      organizerUserId,
      "Only organizers can connect HelloAsso",
    );
    const club = await this.prisma.club.findUnique({
      where: { id: clubId },
      select: clubIdNameSelect,
    });
    if (!club) throw new NotFoundException("Club not found");
    await this.prisma.club.update({
      where: { id: club.id },
      data: {
        helloAssoClientId: dto.clientId,
        // Encrypted at rest (#389); plaintext only while no key is configured.
        helloAssoClientSecret: this.secretCipher.encrypt(
          dto.clientSecret,
          clubHelloAssoSecretContext(club.id),
        ),
        helloAssoOrgSlug: dto.organizationSlug,
      },
    });

    return {
      clubName: club.name,
      helloAssoConnected: true,
    };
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
    const club = await this.prisma.club.update({
      where: { id: clubId },
      data: {
        helloAssoClientId: null,
        helloAssoClientSecret: null,
        helloAssoOrgSlug: null,
      },
      select: clubIdNameSelect,
    });
    return { clubName: club.name, helloAssoConnected: false };
  }

  /**
   * Récupère les identifiants HelloAsso du club organisateur d'une compétition
   * (`organizerClubId`, jamais un nom de club — #408). Utilisé par le flux de paiement.
   */
  async getHelloAssoCredentialsForCompetition(competitionId: string): Promise<{
    clientId: string;
    clientSecret: string;
    organizationSlug: string;
  } | null> {
    const competition = await this.prisma.competition.findUnique({
      where: { id: competitionId },
      select: competitionOrganizerSelect,
    });
    if (!competition) return null;
    const clubId = competition.organizerClubId;
    if (!clubId) return null;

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
