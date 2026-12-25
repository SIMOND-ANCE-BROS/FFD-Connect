import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { ClubMembershipStatus } from "@prisma/client";
import { ClubAnnouncementsService } from "../announcements/club-announcements.service";
import type { ClubAnnouncementDto } from "../announcements/dto/club-announcement.dto";
import { ClubsService } from "../clubs/clubs.service";
import { PrismaService } from "../prisma/prisma.service";
import {
  clubMembershipCampaignSelect,
  clubMembershipSelect,
  idOnlySelect,
} from "../utils/prisma-selects";
import { ClubMembershipsQueryService } from "./club-memberships.query-service";
import {
  MAX_MEMBERSHIP_PLANS,
  type ChooseMembershipDto,
  type MembershipCampaignDto,
  type MembershipDto,
  type RecordMembershipDto,
  type SaveMembershipCampaignDto,
} from "./dto/club-membership.dto";
import {
  currentSeason,
  isEditableSeason,
  seasonLabel,
} from "./membership-season";

/** Members, some of them minors, are not chased more often than this. */
export const REMINDER_INTERVAL_DAYS = 7;

/** Season memberships of a club: writes (#647). */
@Injectable()
export class ClubMembershipsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly clubsService: ClubsService,
    private readonly query: ClubMembershipsQueryService,
    private readonly announcements: ClubAnnouncementsService,
  ) {}

  /**
   * Saves the campaign and its whole list of plans. A plan left out is
   * archived, never deleted: memberships already taken still refer to it.
   */
  async saveCampaign(
    clubUserId: string,
    season: number,
    input: SaveMembershipCampaignDto,
  ): Promise<MembershipCampaignDto> {
    const clubId = await this.clubsService.getClubIdForOrganizer(clubUserId);
    if (!isEditableSeason(season)) {
      throw new BadRequestException(
        "Seules la saison en cours et la suivante peuvent être préparées.",
      );
    }
    if (input.isOpen && input.plans.length === 0) {
      throw new BadRequestException(
        "Ajoutez au moins un tarif avant d'ouvrir les adhésions.",
      );
    }
    const keptIds = input.plans.flatMap((plan) => plan.id ?? []);
    if (new Set(keptIds).size !== keptIds.length) {
      throw new BadRequestException("Un tarif apparaît deux fois.");
    }

    return this.prisma.$transaction(async (tx) => {
      // The upsert locks the row: two saves of one campaign run in turn.
      const campaign = await tx.clubMembershipCampaign.upsert({
        where: { clubId_season: { clubId, season } },
        create: { clubId, season, isOpen: input.isOpen },
        update: { isOpen: input.isOpen },
        select: idOnlySelect,
      });
      const known = await tx.clubMembershipPlan.findMany({
        where: { campaignId: campaign.id, archivedAt: null },
        select: idOnlySelect,
        take: MAX_MEMBERSHIP_PLANS,
      });
      const knownIds = new Set(known.map((plan) => plan.id));
      if (keptIds.some((id) => !knownIds.has(id))) {
        throw new BadRequestException(
          "Un tarif n'existe plus. Rechargez la page.",
        );
      }
      await tx.clubMembershipPlan.updateMany({
        where: {
          campaignId: campaign.id,
          archivedAt: null,
          id: { notIn: keptIds },
        },
        data: { archivedAt: new Date() },
      });
      for (const [position, plan] of input.plans.entries()) {
        const data = {
          label: plan.label,
          description: plan.description || null,
          priceCents: plan.priceCents,
          position,
        };
        if (plan.id) {
          await tx.clubMembershipPlan.update({
            where: { id: plan.id },
            data,
            select: idOnlySelect,
          });
        } else {
          await tx.clubMembershipPlan.create({
            data: { ...data, campaignId: campaign.id },
            select: idOnlySelect,
          });
        }
      }
      const saved = await tx.clubMembershipCampaign.findUniqueOrThrow({
        where: { id: campaign.id },
        select: clubMembershipCampaignSelect,
      });
      return { season, isOpen: saved.isOpen, plans: saved.plans };
    });
  }

  /**
   * The member picks a plan and says how they will pay the club. They may
   * change their mind until the club has recorded the payment.
   */
  async chooseMine(
    userId: string,
    season: number,
    input: ChooseMembershipDto,
  ): Promise<MembershipDto> {
    const clubId = await this.query.clubIdOfMember(userId);
    const campaign =
      clubId && season >= currentSeason()
        ? await this.findCampaign(clubId, season)
        : null;
    if (!campaign?.isOpen) {
      throw new NotFoundException(
        "Votre club n'a pas ouvert les adhésions pour cette saison.",
      );
    }
    const chosen = {
      ...this.planTerms(campaign.plans, input.planId),
      paymentMethod: input.paymentMethod,
    };
    const key = { campaignId: campaign.id, userId };
    // Insert if absent, else update only while unpaid: a payment recorded by
    // the club meanwhile is never overwritten.
    const { count: created } = await this.prisma.clubMembership.createMany({
      data: { ...key, ...chosen },
      skipDuplicates: true,
    });
    if (created === 0) {
      const { count: updated } = await this.prisma.clubMembership.updateMany({
        where: { ...key, status: ClubMembershipStatus.PENDING_PAYMENT },
        data: chosen,
      });
      if (updated === 0) {
        throw new ConflictException(
          "Votre adhésion est déjà réglée. Contactez votre club pour la modifier.",
        );
      }
    }
    return this.prisma.clubMembership.findUniqueOrThrow({
      where: { campaignId_userId: key },
      select: clubMembershipSelect,
    });
  }

  /** The club records a member's membership, paid or not, open campaign or not. */
  async recordForMember(
    clubUserId: string,
    season: number,
    memberId: string,
    input: RecordMembershipDto,
  ): Promise<MembershipDto> {
    const clubId = await this.clubsService.getClubIdForOrganizer(clubUserId);
    await this.assertMyMember(clubUserId, memberId);
    const campaign = await this.findCampaign(clubId, season);
    if (!campaign) {
      throw new NotFoundException("Aucune campagne pour cette saison.");
    }
    const key = { campaignId: campaign.id, userId: memberId };
    const current = await this.prisma.clubMembership.findUnique({
      where: { campaignId_userId: key },
      select: clubMembershipSelect,
    });
    const isPaid = input.status === ClubMembershipStatus.PAID;
    const data = {
      // Same plan: keep the price agreed when it was chosen, even if the plan
      // changed or was archived since.
      ...(current?.planId === input.planId
        ? {}
        : this.planTerms(campaign.plans, input.planId)),
      paymentMethod: input.paymentMethod,
      status: input.status,
      paidAt: isPaid ? (current?.paidAt ?? new Date()) : null,
    };
    if (current) {
      return this.prisma.clubMembership.update({
        where: { campaignId_userId: key },
        data,
        select: clubMembershipSelect,
      });
    }
    const terms = this.planTerms(campaign.plans, input.planId);
    return this.prisma.clubMembership.upsert({
      where: { campaignId_userId: key },
      // The member chose at the same moment: the club's entry wins.
      create: { ...key, ...data, ...terms },
      update: { ...data, ...terms },
      select: clubMembershipSelect,
    });
  }

  /** The club removes a membership entered by mistake; a paid one is refused. */
  async removeForMember(
    clubUserId: string,
    season: number,
    memberId: string,
  ): Promise<void> {
    const clubId = await this.clubsService.getClubIdForOrganizer(clubUserId);
    await this.assertMyMember(clubUserId, memberId);
    const where = { userId: memberId, campaign: { clubId, season } };
    const { count } = await this.prisma.clubMembership.deleteMany({
      where: { ...where, status: ClubMembershipStatus.PENDING_PAYMENT },
    });
    if (count > 0) return;
    if ((await this.prisma.clubMembership.count({ where })) > 0) {
      throw new ConflictException(
        "Cette adhésion est réglée. Repassez-la « en attente » avant de la retirer.",
      );
    }
    throw new NotFoundException("Ce membre n'a pas d'adhésion à retirer.");
  }

  /**
   * Reminds the members without a membership that the campaign is open. Fixed
   * wording, sent as an announcement of the club: same audience rules, same
   * daily limit, and the club only learns how many members received it.
   */
  async remindNotRenewed(
    clubUserId: string,
    season: number,
    id: string,
  ): Promise<ClubAnnouncementDto> {
    const clubId = await this.clubsService.getClubIdForOrganizer(clubUserId);
    const campaign = isEditableSeason(season)
      ? await this.findCampaign(clubId, season)
      : null;
    if (!campaign?.isOpen) {
      throw new BadRequestException(
        "Ouvrez les adhésions de cette saison avant de relancer vos membres.",
      );
    }
    const title = `Votre adhésion ${seasonLabel(season)}`;
    const since = new Date();
    since.setDate(since.getDate() - REMINDER_INTERVAL_DAYS);
    const recent = await this.prisma.announcement.count({
      where: { sentByClubId: clubId, title, createdAt: { gt: since } },
    });
    if (recent > 0) {
      throw new ConflictException(
        `Vos membres ont déjà été relancés il y a moins de ${REMINDER_INTERVAL_DAYS} jours.`,
      );
    }
    return this.announcements.send(
      clubUserId,
      {
        id,
        title,
        body: "Les adhésions au club sont ouvertes. Choisissez votre tarif dans l'onglet Carrière. Si vous avez déjà vu cela avec votre club, ne tenez pas compte de ce message.",
      },
      {
        where: { clubMemberships: { none: { campaign: { clubId, season } } } },
        noneMessage:
          "Aucun membre à relancer : tous ont une adhésion ou n'utilisent pas encore l'application.",
      },
    );
  }

  private findCampaign(clubId: string, season: number) {
    return this.prisma.clubMembershipCampaign.findUnique({
      where: { clubId_season: { clubId, season } },
      select: clubMembershipCampaignSelect,
    });
  }

  /** Same answer for an unknown account and another club's member. */
  private async assertMyMember(
    clubUserId: string,
    memberId: string,
  ): Promise<void> {
    if (!(await this.query.isMemberOfMyClub(clubUserId, memberId))) {
      throw new NotFoundException("Membre introuvable dans votre club.");
    }
  }

  /** Label and price frozen into the membership when the plan is chosen. */
  private planTerms(
    plans: readonly { id: string; label: string; priceCents: number }[],
    planId: string,
  ) {
    const plan = plans.find((candidate) => candidate.id === planId);
    if (!plan) {
      throw new BadRequestException("Ce tarif n'est plus proposé.");
    }
    return {
      planId: plan.id,
      planLabel: plan.label,
      amountCents: plan.priceCents,
    };
  }
}
