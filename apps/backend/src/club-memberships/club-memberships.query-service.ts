import { Injectable } from "@nestjs/common";
import { ClubMembershipStatus, Prisma, UserRole } from "@prisma/client";
import { withActiveRole } from "../auth/roles";
import {
  clubMembersScopeOf,
  findClubIdByName,
} from "../competitions/competition-organizer";
import { ClubsService } from "../clubs/clubs.service";
import { PrismaService } from "../prisma/prisma.service";
import {
  clubMembershipCampaignSelect,
  clubMembershipSelect,
  userClubRefSelect,
  userNameSelect,
} from "../utils/prisma-selects";
import type {
  ListMembershipFollowUpQueryDto,
  MembershipCampaignDto,
  MembershipFollowUp,
  MembershipFollowUpPageDto,
  MyMembershipCampaignDto,
} from "./dto/club-membership.dto";
import { currentSeason } from "./membership-season";

/** Season memberships of a club: reads (#647). */
@Injectable()
export class ClubMembershipsQueryService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly clubsService: ClubsService,
  ) {}

  /** The club's campaign for a season; closed and empty when never saved. */
  async getCampaign(
    clubUserId: string,
    season: number,
  ): Promise<MembershipCampaignDto> {
    const clubId = await this.clubsService.getClubIdForOrganizer(clubUserId);
    const campaign = await this.prisma.clubMembershipCampaign.findUnique({
      where: { clubId_season: { clubId, season } },
      select: clubMembershipCampaignSelect,
    });
    if (!campaign) return { season, isOpen: false, plans: [] };
    return { season, isOpen: campaign.isOpen, plans: campaign.plans };
  }

  /**
   * Who renewed, who still has to pay, who did nothing: CURRENT licensees of
   * the club only, by name. Nothing else about them is served (minors).
   */
  async getFollowUp(
    clubUserId: string,
    season: number,
    query: ListMembershipFollowUpQueryDto,
  ): Promise<MembershipFollowUpPageDto> {
    const { skip = 0, take = 10, followUp } = query;
    const clubId = await this.clubsService.getClubIdForOrganizer(clubUserId);
    const members = await this.membersWhere(clubUserId);
    const inCampaign = { campaign: { clubId, season } };
    const having = (state?: MembershipFollowUp): Prisma.UserWhereInput => {
      if (!state) return members;
      return {
        AND: [
          members,
          {
            clubMemberships:
              state === "NOT_RENEWED"
                ? { none: inCampaign }
                : { some: { ...inCampaign, status: state } },
          },
        ],
      };
    };
    const [total, paid, pendingPayment, rows] = await Promise.all([
      this.prisma.user.count({ where: members }),
      this.prisma.user.count({ where: having(ClubMembershipStatus.PAID) }),
      this.prisma.user.count({
        where: having(ClubMembershipStatus.PENDING_PAYMENT),
      }),
      this.prisma.user.findMany({
        where: having(followUp),
        select: {
          ...userNameSelect,
          clubMemberships: {
            where: inCampaign,
            select: clubMembershipSelect,
            take: 1,
          },
        },
        orderBy: [{ lastName: "asc" }, { firstName: "asc" }, { id: "asc" }],
        skip,
        take,
      }),
    ]);
    const counts = {
      members: total,
      paid,
      pendingPayment,
      notRenewed: Math.max(0, total - paid - pendingPayment),
    };
    const matching = {
      PAID: counts.paid,
      PENDING_PAYMENT: counts.pendingPayment,
      NOT_RENEWED: counts.notRenewed,
    };
    const listed = followUp ? matching[followUp] : total;
    return {
      counts,
      data: rows.map(({ clubMemberships, ...member }) => ({
        ...member,
        membership: clubMemberships[0] ?? null,
      })),
      meta: { total: listed, skip, take, hasMore: skip + take < listed },
    };
  }

  /**
   * Campaigns the member can act on or has joined: those of their CURRENT
   * club, from the season in progress on, open or already chosen from.
   */
  async getMine(userId: string): Promise<MyMembershipCampaignDto[]> {
    const clubId = await this.clubIdOfMember(userId);
    if (!clubId) return [];
    const campaigns = await this.prisma.clubMembershipCampaign.findMany({
      where: {
        clubId,
        season: { gte: currentSeason() },
        OR: [{ isOpen: true }, { memberships: { some: { userId } } }],
      },
      select: {
        ...clubMembershipCampaignSelect,
        memberships: {
          where: { userId },
          select: clubMembershipSelect,
          take: 1,
        },
      },
      orderBy: { season: "asc" },
      take: 2, // the season in progress and the next one
    });
    return campaigns.map(({ season, isOpen, plans, memberships }) => ({
      season,
      isOpen,
      plans,
      membership: memberships[0] ?? null,
    }));
  }

  /** The member's club: by id, else (legacy) the ONE club its name designates. */
  async clubIdOfMember(userId: string): Promise<string | null> {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: userClubRefSelect,
    });
    if (!user) return null;
    return user.clubId ?? (await findClubIdByName(this.prisma, user.clubName));
  }

  /** Whether `memberId` is a current licensee of the club account's club. */
  async isMemberOfMyClub(
    clubUserId: string,
    memberId: string,
  ): Promise<boolean> {
    const members = await this.membersWhere(clubUserId);
    return (
      (await this.prisma.user.count({
        where: { AND: [{ id: memberId }, members] },
      })) > 0
    );
  }

  private async membersWhere(
    clubUserId: string,
  ): Promise<Prisma.UserWhereInput> {
    const account = await this.prisma.user.findUniqueOrThrow({
      where: { id: clubUserId },
      select: userClubRefSelect,
    });
    const scope = await clubMembersScopeOf(this.prisma, account);
    // Same rule as the member lists (#749): no resolvable club, nobody.
    if (!scope) return { id: { in: [] } };
    return { AND: [withActiveRole(UserRole.LICENSEE), scope.members] };
  }
}
