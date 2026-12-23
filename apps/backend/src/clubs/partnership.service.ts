// apps/backend/src/clubs/partnership.service.ts
import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import {
  NotificationType,
  PartnerRequestStatus,
  PartnershipManagementMode,
  PartnershipStatus,
  Prisma,
  UserRole,
} from "@prisma/client";
import { withActiveRole } from "../auth/roles";
import {
  coupleNotificationLabel,
  PARTNERSHIP_MEMBER_DATA_KEYS,
} from "../notifications/member-name-copy";
import { NotificationsService } from "../notifications/notifications.service";
import { PrismaService } from "../prisma/prisma.service";
import { clubManagersOfClubWhere } from "../competitions/competition-organizer";
import { partnershipCandidateSelect } from "../utils/prisma-selects";
import { ClubsService } from "./clubs.service";
import type { CreatePartnershipDto } from "./dto/create-partnership.dto";
import type { EndPartnershipDto } from "./dto/end-partnership.dto";
import { partnerRequestPairWhere } from "./partner-request-pair.util";
import { computePartnershipSuggestion } from "./partnership-suggestion.util";

@Injectable()
export class PartnershipService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly clubsService: ClubsService,
    private readonly notificationsService: NotificationsService,
  ) {}

  async createPartnership(organizerUserId: string, dto: CreatePartnershipDto) {
    const clubId =
      await this.clubsService.getClubIdForOrganizer(organizerUserId);
    return this.createPartnershipForClub(clubId, dto);
  }

  /**
   * Creates a couple on behalf of `clubId` (the primary club), with the same
   * checks as a club organiser's creation.
   */
  async createPartnershipForClub(clubId: string, dto: CreatePartnershipDto) {
    const { result, notify } = await this.prisma.$transaction((tx) =>
      this.writePartnership(tx, clubId, dto),
    );
    await notify();
    return result;
  }

  /**
   * Same creation inside the caller's transaction (#875: a club validating a
   * licensee's couple request claims the request and creates the couple
   * atomically). `partnerRequestId` is linked to the couple in its own write.
   * Nothing is notified here: the caller runs `notifySecondClub` once the
   * transaction is committed.
   */
  async createPartnershipInTransaction(
    tx: Prisma.TransactionClient,
    clubId: string,
    dto: CreatePartnershipDto,
    options: { partnerRequestId?: string } = {},
  ) {
    const { result, notify } = await this.writePartnership(
      tx,
      clubId,
      dto,
      options,
    );
    return { ...result, notifySecondClub: notify };
  }

  private async writePartnership(
    db: Prisma.TransactionClient,
    clubId: string,
    dto: CreatePartnershipDto,
    options: { partnerRequestId?: string } = {},
  ) {
    const club = await db.club.findUnique({
      where: { id: clubId },
      select: { id: true, name: true },
    });
    if (!club) throw new NotFoundException("Club not found");
    const [u1, u2] = await Promise.all([
      db.user.findUnique({
        where: { id: dto.user1Id },
        select: partnershipCandidateSelect,
      }),
      db.user.findUnique({
        where: { id: dto.user2Id },
        select: partnershipCandidateSelect,
      }),
    ]);
    if (!u1 || !u2) throw new NotFoundException("One or both users not found");
    if (dto.user1Id === dto.user2Id)
      throw new BadRequestException("Cannot create partnership with same user");
    const user1Id = dto.user1Id < dto.user2Id ? dto.user1Id : dto.user2Id;
    const user2Id = dto.user1Id < dto.user2Id ? dto.user2Id : dto.user1Id;
    const startDate = dto.startDate ? new Date(dto.startDate) : new Date();

    const belongsToPrimary = (u: {
      clubId: string | null;
      clubName: string | null;
    }) =>
      u.clubId === clubId ||
      u.clubName?.trim().toLowerCase() === club.name.toLowerCase();

    let secondaryClubId: string | null = null;
    let status: PartnershipStatus = PartnershipStatus.ACTIVE;
    let managementMode: PartnershipManagementMode =
      PartnershipManagementMode.PRIMARY_ONLY;
    let secondaryClub: { id: string; name: string } | null = null;

    if (dto.secondaryClubId) {
      if (dto.secondaryClubId === clubId) {
        throw new BadRequestException(
          "Le second club doit être différent de votre club",
        );
      }
      secondaryClub = await db.club.findUnique({
        where: { id: dto.secondaryClubId },
        select: { id: true, name: true },
      });
      if (!secondaryClub) throw new NotFoundException("Second club not found");
      const belongsToSecondary = (u: {
        clubId: string | null;
        clubName: string | null;
      }) =>
        u.clubId === dto.secondaryClubId ||
        u.clubName?.trim().toLowerCase() === secondaryClub!.name.toLowerCase();
      if (!belongsToPrimary(u1) && !belongsToSecondary(u1)) {
        throw new BadRequestException(
          "Le premier licencié doit appartenir à votre club ou au club partenaire",
        );
      }
      if (!belongsToPrimary(u2) && !belongsToSecondary(u2)) {
        throw new BadRequestException(
          "Le second licencié doit appartenir à votre club ou au club partenaire",
        );
      }
      secondaryClubId = dto.secondaryClubId;
      status = PartnershipStatus.PENDING_SECOND_CLUB;
      managementMode = dto.managementMode ?? PartnershipManagementMode.BOTH;
    } else {
      if (!belongsToPrimary(u1) || !belongsToPrimary(u2)) {
        throw new BadRequestException(
          "Les deux licenciés doivent être membres de votre club",
        );
      }
    }

    const existingActive = await db.partnership.findFirst({
      where: {
        user1Id,
        user2Id,
        endDate: null,
        status: {
          in: [PartnershipStatus.ACTIVE, PartnershipStatus.PENDING_SECOND_CLUB],
        },
      },
    });
    if (existingActive) {
      throw new BadRequestException(
        "Un couple actif existe déjà entre ces deux partenaires. Clôturez-le avant d'en créer un nouveau.",
      );
    }

    const partnership = await db.partnership.create({
      data: {
        clubId,
        secondaryClubId,
        user1Id,
        user2Id,
        startDate,
        status,
        managementMode,
        ...(options.partnerRequestId && {
          partnerRequests: { connect: { id: options.partnerRequestId } },
        }),
      },
      include: {
        user1: { select: { id: true, firstName: true, lastName: true } },
        user2: { select: { id: true, firstName: true, lastName: true } },
        secondaryClub: { select: { id: true, name: true } },
      },
    });

    // The couple exists: any other open request between these two dancers
    // (crossed requests, or a couple the club declared itself) is over,
    // whichever club it was waiting for (#1134). One the partner had accepted
    // is answered by the couple; one they had not is only closed, because
    // ACCEPTED would show their name on an answer they never gave.
    const pair = partnerRequestPairWhere(user1Id, user2Id);
    await db.partnerRequest.updateMany({
      where: { ...pair, status: PartnerRequestStatus.PENDING_CLUB },
      data: {
        status: PartnerRequestStatus.ACCEPTED,
        clubRespondedAt: new Date(),
        partnershipId: partnership.id,
      },
    });
    // Including a request recorded without a link to the partner (an adult's to
    // a minor, a recent refusal: #875), found by the number typed. Left open,
    // it would differ from a linked one and tell its requester why.
    const numbers = await db.license.findMany({
      where: { userId: { in: [user1Id, user2Id] } },
      select: { userId: true, number: true },
      take: 2,
    });
    await db.partnerRequest.updateMany({
      where: {
        status: PartnerRequestStatus.PENDING_PARTNER,
        OR: [
          pair,
          ...numbers.map(({ userId, number }) => ({
            requesterId: userId === user1Id ? user2Id : user1Id,
            partnerId: null,
            partnerLicenseNumber: number,
          })),
        ],
      },
      data: { status: PartnerRequestStatus.CANCELLED },
    });

    const {
      coupleAgeGroup,
      suggestedLevel,
      suggestedLevelLatin,
      suggestedLevelStandard,
      suggestedCategories,
    } = computePartnershipSuggestion(u1, u2, startDate);

    // Notification au club partenaire lorsqu'un couple inter-club est créé,
    // envoyée par l'appelant APRÈS l'écriture (après le commit en transaction).
    const notify = async (): Promise<void> => {
      if (!secondaryClub || status !== PartnershipStatus.PENDING_SECOND_CLUB) {
        return;
      }
      const pLabel = coupleNotificationLabel(
        partnership.user1,
        partnership.user2,
      );

      let modeLabel: string;
      let inviteOperations = "";
      if (managementMode === PartnershipManagementMode.BOTH) {
        modeLabel = "Mode : co-gestion (les deux clubs gèrent ce couple).";
        inviteOperations =
          "Les opérations importantes sur ce couple devront être validées par les deux clubs.";
      } else if (managementMode === PartnershipManagementMode.SECONDARY_ONLY) {
        modeLabel = `Mode : gestion par votre club (le club ${club.name} vous délègue la gestion de ce couple).`;
      } else {
        modeLabel = `Mode : gestion par le club ${club.name} (votre club ne gère pas directement ce couple).`;
      }

      const firstSentence =
        managementMode === PartnershipManagementMode.BOTH
          ? `${pLabel} : votre club est invité à co-gérer ce couple avec le club ${club.name}.`
          : managementMode === PartnershipManagementMode.SECONDARY_ONLY
            ? `${pLabel} : votre club est invité à gérer ce couple pour le compte du club ${club.name}.`
            : `${pLabel} : votre club est indiqué comme club partenaire, la gestion reste faite par le club ${club.name}.`;

      const body = [firstSentence, modeLabel, inviteOperations]
        .filter(Boolean)
        .join("\n");

      await this.notifyClubOrganizersForClub(secondaryClub, {
        type: "partnership_interclub_request",
        title: "Nouveau couple inter-club à valider",
        body,
        partnershipId: partnership.id,
        memberUserIds: [partnership.user1.id, partnership.user2.id],
        // Appelle une action du club partenaire.
        push: true,
      });
    };

    const result = {
      partnership,
      coupleAgeGroup,
      // Deprecated single level (older clients): lower of the two below.
      suggestedLevel: suggestedLevel ?? null,
      suggestedLevelLatin,
      suggestedLevelStandard,
      suggestedCategories,
    };
    return { result, notify };
  }

  async endPartnership(
    organizerUserId: string,
    partnershipId: string,
    dto: EndPartnershipDto,
  ) {
    const clubId =
      await this.clubsService.getClubIdForOrganizer(organizerUserId);
    const p = await this.prisma.partnership.findFirst({
      where: {
        id: partnershipId,
        endDate: null,
        status: PartnershipStatus.ACTIVE,
      },
      select: {
        id: true,
        clubId: true,
        secondaryClubId: true,
        managementMode: true,
        club: { select: { id: true, name: true } },
        secondaryClub: { select: { id: true, name: true } },
      },
    });
    if (!p)
      throw new NotFoundException("Partnership not found or already ended");
    const canManageAsPrimary =
      p.club.id === clubId &&
      (p.managementMode === PartnershipManagementMode.PRIMARY_ONLY ||
        p.managementMode === PartnershipManagementMode.BOTH);
    const canManageAsSecondary =
      p.secondaryClub?.id === clubId &&
      (p.managementMode === PartnershipManagementMode.SECONDARY_ONLY ||
        p.managementMode === PartnershipManagementMode.BOTH);
    if (!canManageAsPrimary && !canManageAsSecondary) {
      throw new BadRequestException(
        "Seul le club gestionnaire de ce couple peut le clôturer.",
      );
    }
    const updated = await this.prisma.partnership.update({
      where: { id: partnershipId },
      data: { endDate: new Date(dto.endDate) },
      include: {
        user1: { select: { id: true, firstName: true, lastName: true } },
        user2: { select: { id: true, firstName: true, lastName: true } },
        club: { select: { id: true, name: true } },
        secondaryClub: { select: { id: true, name: true } },
      },
    });

    {
      const actingClubId = clubId;
      const otherClub =
        actingClubId === updated.club.id
          ? updated.secondaryClub
          : actingClubId === updated.secondaryClub?.id
            ? updated.club
            : null;
      if (otherClub) {
        const pLabel = coupleNotificationLabel(updated.user1, updated.user2);
        await this.notifyClubOrganizersForClub(otherClub, {
          type: "partnership_interclub_ended",
          // Information, pas action : elle peut attendre l'ouverture de l'app.
          push: false,
          title: "Couple inter-club clôturé",
          body: `${pLabel} : le couple inter-club a été clôturé par l'autre club.`,
          partnershipId: updated.id,
          memberUserIds: [updated.user1.id, updated.user2.id],
        });
      }
    }

    return updated;
  }

  async validatePartnership(
    organizerUserId: string,
    partnershipId: string,
    accepted: boolean,
  ) {
    const clubId =
      await this.clubsService.getClubIdForOrganizer(organizerUserId);
    const p = await this.prisma.partnership.findFirst({
      where: {
        id: partnershipId,
        secondaryClubId: clubId,
        status: PartnershipStatus.PENDING_SECOND_CLUB,
        endDate: null,
      },
      include: {
        user1: { select: { id: true, firstName: true, lastName: true } },
        user2: { select: { id: true, firstName: true, lastName: true } },
        club: { select: { id: true, name: true } },
        secondaryClub: { select: { id: true, name: true } },
      },
    });
    if (!p) {
      throw new NotFoundException(
        "Aucun couple en attente de validation par votre club pour cet ID.",
      );
    }
    const newStatus = accepted
      ? PartnershipStatus.ACTIVE
      : PartnershipStatus.REJECTED;
    const updated = await this.prisma.partnership.update({
      where: { id: partnershipId },
      data: { status: newStatus },
      include: {
        user1: { select: { id: true, firstName: true, lastName: true } },
        user2: { select: { id: true, firstName: true, lastName: true } },
        secondaryClub: { select: { id: true, name: true } },
      },
    });

    {
      const pLabel = coupleNotificationLabel(p.user1, p.user2);
      const decisionText = accepted ? "validé" : "refusé";
      const type = accepted
        ? "partnership_interclub_accepted"
        : "partnership_interclub_rejected";
      await this.notifyClubOrganizersForClub(
        { id: p.club.id, name: p.club.name },
        {
          type,
          title: `Couple inter-club ${decisionText} par le club partenaire`,
          body: `${pLabel} : le club ${
            p.secondaryClub?.name ?? "partenaire"
          } a ${decisionText} le couple inter-club.`,
          partnershipId: p.id,
          memberUserIds: [p.user1.id, p.user2.id],
          // Décision prise par le club partenaire sur un couple du club : subie,
          // et elle conditionne la suite (inscriptions possibles ou non).
          push: true,
        },
      );
    }

    return updated;
  }

  async notifyClubOrganizersForClub(
    club: { id: string; name: string },
    notification: {
      type: string;
      title: string;
      body: string;
      /** Couple concerned, or the couple request (#875) before it exists. */
      partnershipId?: string;
      partnerRequestId?: string;
      /**
       * user1 and user2 ids, in the order of the couple label: they keep the
       * link to each member once the Partnership row is gone, so the account
       * deletion can scrub the name (#423).
       */
      memberUserIds: readonly [string, string];
      /**
       * `true` quand la notification appelle une action ou annonce une décision
       * subie, `false` quand elle ne fait qu'informer. Décidé au point d'appel :
       * c'est là qu'on sait ce que l'événement représente pour le destinataire.
       */
      push: boolean;
    },
  ): Promise<void> {
    const organizers = await this.prisma.user.findMany({
      where: {
        AND: [
          withActiveRole(UserRole.CLUB),
          // Never a CLUB account linked to a homonym club (#743).
          await clubManagersOfClubWhere(this.prisma, club),
        ],
      },
      select: { id: true },
      take: 50,
    });
    if (organizers.length === 0) return;
    const data: Record<string, string> = {
      type: notification.type,
      ...(notification.partnershipId && {
        partnershipId: notification.partnershipId,
      }),
      ...(notification.partnerRequestId && {
        partnerRequestId: notification.partnerRequestId,
      }),
      [PARTNERSHIP_MEMBER_DATA_KEYS[0]]: notification.memberUserIds[0],
      [PARTNERSHIP_MEMBER_DATA_KEYS[1]]: notification.memberUserIds[1],
    };
    const recipients = organizers.map((organizer) => organizer.id);
    if (notification.push) {
      await this.notificationsService.sendToUsers(
        recipients,
        NotificationType.CLUB_PARTNERSHIP,
        notification.title,
        notification.body,
        data,
      );
      return;
    }
    // Sans push : la cloche suffit, le téléphone ne vibre pas.
    await this.notificationsService.createManyForUsers(
      recipients,
      NotificationType.CLUB_PARTNERSHIP,
      notification.title,
      notification.body,
      data,
    );
  }
}
