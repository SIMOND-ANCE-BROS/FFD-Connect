import { Injectable } from "@nestjs/common";
import { PartnerRequestStatus } from "@prisma/client";
import { PrismaService } from "../prisma/prisma.service";
import {
  partnerRequestClubSelect,
  partnerRequestReceivedSelect,
  partnerRequestSentSelect,
} from "../utils/prisma-selects";
import { ClubsService } from "./clubs.service";
import type {
  ClubPartnerRequestDto,
  MyPartnerRequestsDto,
} from "./dto/partner-request.dto";
import { becameAdultToMinorRequest } from "./partner-request-age.util";
import { partnerRequestPairKey } from "./partner-request-pair.util";
import { computePartnershipSuggestion } from "./partnership-suggestion.util";

/** Bound of each list of couple requests. */
export const PARTNER_REQUEST_LIST_LIMIT = 50;

/**
 * Steps at which the partner has accepted: only then does the requester see
 * the partner's name (#875). Before, a request to an unknown number and one
 * waiting for an existing account look exactly the same.
 */
const PARTNER_NAME_VISIBLE: ReadonlySet<PartnerRequestStatus> = new Set([
  PartnerRequestStatus.PENDING_CLUB,
  PartnerRequestStatus.ACCEPTED,
  PartnerRequestStatus.REJECTED_BY_CLUB,
]);

/** Reads of couple requests made by licensees (#875). */
@Injectable()
export class PartnerRequestQueryService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly clubsService: ClubsService,
  ) {}

  /** Requests I sent, and requests waiting for my answer. */
  async getMine(userId: string): Promise<MyPartnerRequestsDto> {
    const [sent, received] = await Promise.all([
      this.prisma.partnerRequest.findMany({
        where: { requesterId: userId },
        select: partnerRequestSentSelect,
        orderBy: { createdAt: "desc" },
        take: PARTNER_REQUEST_LIST_LIMIT,
      }),
      this.prisma.partnerRequest.findMany({
        where: {
          partnerId: userId,
          status: PartnerRequestStatus.PENDING_PARTNER,
        },
        select: partnerRequestReceivedSelect,
        orderBy: { createdAt: "desc" },
        take: PARTNER_REQUEST_LIST_LIMIT,
      }),
    ]);
    return {
      sent: sent.map(({ partner, ...request }) => ({
        ...request,
        partner:
          partner && PARTNER_NAME_VISIBLE.has(request.status) ? partner : null,
      })),
      received: received
        // The requester came of age while I was a minor: it is over.
        .filter((request) => !becameAdultToMinorRequest(request))
        .map(({ id, status, createdAt, requester, club }) => ({
          id,
          status,
          createdAt,
          requester: {
            firstName: requester.firstName,
            lastName: requester.lastName,
          },
          requesterClubName: club.name,
        })),
    };
  }

  /** Requests accepted by the partner, waiting for the organiser's club. */
  async getForClub(organizerUserId: string): Promise<ClubPartnerRequestDto[]> {
    const clubId =
      await this.clubsService.getClubIdForOrganizer(organizerUserId);
    const requests = await this.prisma.partnerRequest.findMany({
      where: {
        clubId,
        status: PartnerRequestStatus.PENDING_CLUB,
        // The requester's CURRENT club: a club they left no longer sees it.
        requester: { clubId },
      },
      select: partnerRequestClubSelect,
      orderBy: { partnerRespondedAt: "asc" },
      take: PARTNER_REQUEST_LIST_LIMIT,
    });
    const now = new Date();
    // Two dancers who asked each other are one couple to decide on: only the
    // request accepted first is listed, its decision closes both (#1134).
    const listedPairs = new Set<string>();
    return requests.flatMap(({ requester, partner, ...request }) => {
      // A PENDING_CLUB request always has a partner; a row whose partner
      // account is gone cascades away with it.
      if (!partner) return [];
      const pair = partnerRequestPairKey(requester.id, partner.id);
      if (listedPairs.has(pair)) return [];
      listedPairs.add(pair);
      const suggestion = computePartnershipSuggestion(requester, partner, now);
      const dancer = (u: typeof requester) => ({
        id: u.id,
        firstName: u.firstName,
        lastName: u.lastName,
        clubName: u.club?.name ?? u.clubName,
      });
      return [
        {
          ...request,
          requester: dancer(requester),
          partner: dancer(partner),
          interClub: partner.clubId !== null && partner.clubId !== clubId,
          coupleAgeGroup: suggestion.coupleAgeGroup,
          suggestedLevelLatin: suggestion.suggestedLevelLatin,
          suggestedLevelStandard: suggestion.suggestedLevelStandard,
          suggestedCategories: suggestion.suggestedCategories,
        },
      ];
    });
  }
}
