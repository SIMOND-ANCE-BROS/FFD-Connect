import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
} from "@nestjs/common";
import {
  NotificationType,
  PartnerRequestStatus,
  PartnershipStatus,
  UserRole,
} from "@prisma/client";
import { withActiveRole } from "../auth/roles";
import {
  coupleNotificationLabel,
  coupleWithYouNotificationLabel,
  PARTNERSHIP_MEMBER_DATA_KEYS,
} from "../notifications/member-name-copy";
import { NotificationsService } from "../notifications/notifications.service";
import { PrismaService } from "../prisma/prisma.service";
import {
  partnerRequestCandidateSelect,
  partnerRequestResponseSelect,
  partnerRequestStateSelect,
  partnerRequestValidationSelect,
  personNameSelect,
} from "../utils/prisma-selects";
import { ClubsService } from "./clubs.service";
import type {
  PartnerRequestCreatedDto,
  PartnerRequestStatusDto,
  PartnerRequestValidatedDto,
} from "./dto/partner-request.dto";
import { PartnershipService } from "./partnership.service";

/**
 * Open requests a licensee may have at once: bounds spam and the probing of
 * licence numbers (the answer never says whether a number exists anyway).
 */
export const MAX_OPEN_PARTNER_REQUESTS = 5;

/**
 * After the partner declined a request, or the requester cancelled one, the
 * same requester cannot notify the same partner again for this long: a new
 * request is answered as usual but nobody is notified (no harassment, and
 * the requester cannot tell). PRODUCT CHOICE, to be confirmed by the owner.
 */
export const PARTNER_REQUEST_COOLDOWN_DAYS = 30;

const DAY_MS = 24 * 60 * 60 * 1000;

const OPEN_STATUSES = [
  PartnerRequestStatus.PENDING_PARTNER,
  PartnerRequestStatus.PENDING_CLUB,
];

const NOT_FOUND_MESSAGE = "Demande de couple introuvable.";
const ALREADY_HANDLED_MESSAGE = "Cette demande de couple a déjà été traitée.";

type PersonName = { firstName: string; lastName: string };

/**
 * Couple requests made by a licensee (#875): the partner, designated by
 * their exact licence number, answers first; then the requester's club
 * validates and the couple is created through the usual club flow.
 *
 * Never log a name or a licence number (docs/exploitation/donnees-personnelles-logs.md).
 */
@Injectable()
export class PartnerRequestService {
  private readonly logger = new Logger(PartnerRequestService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly clubsService: ClubsService,
    private readonly partnershipService: PartnershipService,
    private readonly notificationsService: NotificationsService,
  ) {}

  /**
   * Same answer whether the number designates an account or not: the
   * requester learns nothing about the partner before they accept.
   */
  async create(
    requesterId: string,
    licenseNumber: string,
  ): Promise<PartnerRequestCreatedDto> {
    const number = licenseNumber.trim();
    const requester = await this.prisma.user.findUnique({
      where: { id: requesterId },
      select: { ...personNameSelect, clubId: true },
    });
    if (!requester) throw new NotFoundException("Utilisateur introuvable");
    if (!requester.clubId) {
      throw new BadRequestException(
        "Vous devez être rattaché à un club pour demander à former un couple.",
      );
    }

    // Only an active licensee account holding this exact number counts.
    const partner = await this.prisma.user.findFirst({
      where: {
        AND: [
          withActiveRole(UserRole.LICENSEE),
          { disabledAt: null, license: { is: { number } } },
        ],
      },
      select: partnerRequestCandidateSelect,
    });
    if (partner?.id === requesterId) {
      throw new BadRequestException(
        "Vous ne pouvez pas former un couple avec vous-même.",
      );
    }
    // A partner without a club can never be validated into a couple: treated
    // like an unknown number (same answer, nobody notified).
    const partnerId = partner?.clubId ? partner.id : null;

    const open = await this.prisma.partnerRequest.findMany({
      where: { requesterId, status: { in: OPEN_STATUSES } },
      select: {
        ...partnerRequestResponseSelect,
        partnerId: true,
      },
      orderBy: { createdAt: "desc" },
      take: MAX_OPEN_PARTNER_REQUESTS + 1,
    });
    // Idempotent: the same number (or the same account) is not asked twice.
    const existing = open.find(
      (r) =>
        r.partnerLicenseNumber === number ||
        (partnerId !== null && r.partnerId === partnerId),
    );
    if (existing) {
      const { partnerId: _partnerId, ...response } = existing;
      return response;
    }
    if (open.length >= MAX_OPEN_PARTNER_REQUESTS) {
      throw new BadRequestException(
        `Vous avez déjà ${MAX_OPEN_PARTNER_REQUESTS} demandes de couple en cours. Annulez-en une ou attendez une réponse.`,
      );
    }

    // Declined or cancelled recently: the request is recorded like one to an
    // unknown number (no partner, never shown to them, nobody notified), so
    // the answer cannot reveal that a cooldown applied.
    const coolingDown =
      partnerId !== null &&
      (await this.prisma.partnerRequest.count({
        where: {
          requesterId,
          partnerId,
          status: {
            in: [
              PartnerRequestStatus.DECLINED_BY_PARTNER,
              PartnerRequestStatus.CANCELLED,
            ],
          },
          updatedAt: {
            gte: new Date(Date.now() - PARTNER_REQUEST_COOLDOWN_DAYS * DAY_MS),
          },
        },
      })) > 0;
    const notifiedPartnerId = coolingDown ? null : partnerId;

    const created = await this.prisma.partnerRequest.create({
      data: {
        requesterId,
        partnerId: notifiedPartnerId,
        partnerLicenseNumber: number,
        clubId: requester.clubId,
      },
      select: partnerRequestResponseSelect,
    });

    if (notifiedPartnerId) {
      // Not awaited: the push (preferences, devices) would make an existing
      // number answer slower than an unknown one (timing oracle). The
      // requester consents to showing their name by sending the request.
      void this.notifyDancer(notifiedPartnerId, requesterId, requester, {
        type: "partner_request_received",
        title: "Demande de couple",
        body: "nouvelle demande pour former un couple. Répondez-y depuis l'onglet Carrière.",
        partnerRequestId: created.id,
      }).catch(() => {
        // No name, no licence number: the request id only.
        this.logger.warn(
          `Couple request ${created.id}: partner notification failed`,
        );
      });
    }
    return created;
  }

  /** The partner accepts (the club then validates) or declines. */
  async respond(
    userId: string,
    requestId: string,
    accepted: boolean,
  ): Promise<PartnerRequestStatusDto> {
    const request = await this.prisma.partnerRequest.findFirst({
      where: {
        id: requestId,
        partnerId: userId,
        status: PartnerRequestStatus.PENDING_PARTNER,
      },
      select: {
        ...partnerRequestStateSelect,
        requester: { select: personNameSelect },
        partner: { select: personNameSelect },
        club: { select: { id: true, name: true } },
      },
    });
    if (!request?.partner) throw new NotFoundException(NOT_FOUND_MESSAGE);

    const status = accepted
      ? PartnerRequestStatus.PENDING_CLUB
      : PartnerRequestStatus.DECLINED_BY_PARTNER;
    const { count } = await this.prisma.partnerRequest.updateMany({
      where: { id: requestId, status: PartnerRequestStatus.PENDING_PARTNER },
      data: { status, partnerRespondedAt: new Date() },
    });
    if (count === 0) throw new ConflictException(ALREADY_HANDLED_MESSAGE);

    if (accepted) {
      await this.notifyDancer(request.requesterId, userId, request.partner, {
        type: "partner_request_accepted",
        title: "Demande de couple acceptée",
        body: "demande de couple acceptée par votre partenaire. Votre club doit maintenant la valider.",
        partnerRequestId: requestId,
      });
      await this.partnershipService.notifyClubOrganizersForClub(request.club, {
        type: "partner_request_to_validate",
        title: "Demande de couple à valider",
        body: `${coupleNotificationLabel(request.requester, request.partner)} : ces deux licenciés demandent à former un couple. Validez ou refusez la demande.`,
        partnerRequestId: requestId,
        memberUserIds: [request.requesterId, userId],
        push: true,
      });
    } else {
      // No name: the decline reveals nothing about the partner.
      await this.notificationsService.sendToUser(
        request.requesterId,
        NotificationType.CLUB_PARTNERSHIP,
        "Demande de couple refusée",
        "Votre demande de couple n'a pas été acceptée.",
        { type: "partner_request_declined", partnerRequestId: requestId },
      );
    }
    return { id: requestId, status };
  }

  /** The requester withdraws a request that is still open. */
  async cancel(
    userId: string,
    requestId: string,
  ): Promise<PartnerRequestStatusDto> {
    const { count } = await this.prisma.partnerRequest.updateMany({
      where: {
        id: requestId,
        requesterId: userId,
        status: { in: OPEN_STATUSES },
      },
      data: { status: PartnerRequestStatus.CANCELLED },
    });
    if (count === 0) throw new NotFoundException(NOT_FOUND_MESSAGE);
    return { id: requestId, status: PartnerRequestStatus.CANCELLED };
  }

  /**
   * The requester's club validates (the couple is created, inter-club when
   * the partner is licensed elsewhere) or rejects a request the partner has
   * accepted. Claimed by a conditional update: a second validation fails.
   */
  async validate(
    organizerUserId: string,
    requestId: string,
    accepted: boolean,
  ): Promise<PartnerRequestValidatedDto> {
    const clubId =
      await this.clubsService.getClubIdForOrganizer(organizerUserId);
    const request = await this.prisma.partnerRequest.findFirst({
      where: {
        id: requestId,
        clubId,
        status: PartnerRequestStatus.PENDING_CLUB,
        // The requester's CURRENT club: a club they left no longer decides.
        requester: { clubId },
      },
      select: partnerRequestValidationSelect,
    });
    if (!request?.partner || !request.partnerId) {
      throw new NotFoundException(NOT_FOUND_MESSAGE);
    }
    const partnerId = request.partnerId;

    const status = accepted
      ? PartnerRequestStatus.ACCEPTED
      : PartnerRequestStatus.REJECTED_BY_CLUB;
    const { count } = await this.prisma.partnerRequest.updateMany({
      where: { id: requestId, status: PartnerRequestStatus.PENDING_CLUB },
      data: { status, clubRespondedAt: new Date() },
    });
    if (count === 0) throw new ConflictException(ALREADY_HANDLED_MESSAGE);

    let partnershipId: string | null = null;
    let partnershipStatus: PartnershipStatus | null = null;
    if (accepted) {
      const partnerClubId = request.partner.clubId;
      try {
        const { partnership } =
          await this.partnershipService.createPartnershipForClub(
            clubId,
            {
              user1Id: request.requesterId,
              user2Id: partnerId,
              ...(partnerClubId &&
                partnerClubId !== clubId && { secondaryClubId: partnerClubId }),
            },
            // Linked to the request in the couple's own write.
            { partnerRequestId: requestId },
          );
        partnershipId = partnership.id;
        partnershipStatus = partnership.status;
      } catch (error: unknown) {
        // Couple refused by the club checks (already a couple, a dancer left
        // the club…): the request goes back to the club, unchanged.
        await this.prisma.partnerRequest.updateMany({
          where: { id: requestId, status, partnershipId: null },
          data: {
            status: PartnerRequestStatus.PENDING_CLUB,
            clubRespondedAt: null,
          },
        });
        throw error;
      }
    }

    const decision = accepted
      ? `couple validé par le club ${request.club.name}.`
      : `couple refusé par le club ${request.club.name}.`;
    // Inter-club: the partner's club still confirms (PENDING_SECOND_CLUB).
    const secondClubPending =
      partnershipStatus === PartnershipStatus.PENDING_SECOND_CLUB;
    const notification = {
      type: accepted
        ? "partner_request_validated"
        : "partner_request_rejected_by_club",
      title: accepted
        ? "Couple validé par le club"
        : "Couple refusé par le club",
      partnerRequestId: requestId,
      ...(partnershipId && { partnershipId }),
    };
    await this.notifyDancer(request.requesterId, partnerId, request.partner, {
      ...notification,
      body: secondClubPending
        ? `${decision} Le club de votre partenaire doit encore le confirmer.`
        : decision,
    });
    await this.notifyDancer(partnerId, request.requesterId, request.requester, {
      ...notification,
      body: secondClubPending
        ? `${decision} Votre club doit encore le confirmer.`
        : decision,
    });
    return { id: requestId, status, partnershipId, partnershipStatus };
  }

  /**
   * Notification to one dancer naming the other one, in the couple label
   * format `<other> & vous : <body>` so that the account deletion scrub
   * (#423) can replace the other dancer's name.
   */
  private async notifyDancer(
    recipientId: string,
    otherId: string,
    other: PersonName,
    notification: {
      type: string;
      title: string;
      body: string;
      partnerRequestId: string;
      partnershipId?: string;
    },
  ): Promise<void> {
    await this.notificationsService.sendToUser(
      recipientId,
      NotificationType.CLUB_PARTNERSHIP,
      notification.title,
      `${coupleWithYouNotificationLabel(other)} : ${notification.body}`,
      {
        type: notification.type,
        partnerRequestId: notification.partnerRequestId,
        ...(notification.partnershipId && {
          partnershipId: notification.partnershipId,
        }),
        [PARTNERSHIP_MEMBER_DATA_KEYS[0]]: otherId,
        [PARTNERSHIP_MEMBER_DATA_KEYS[1]]: recipientId,
      },
    );
  }
}
