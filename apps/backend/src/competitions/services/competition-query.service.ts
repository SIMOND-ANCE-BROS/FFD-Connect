import { Injectable, Logger, NotFoundException } from "@nestjs/common";
import {
  CompetitionStatus,
  Prisma,
  RegistrationStatus,
  UserRole,
} from "@prisma/client";
import { hasRole } from "../../auth/roles";
import {
  clubPendingRegistrationSelect,
  userEligibilityProfileSelect,
  userRolesClubNameSelect,
  userRolesClubSelect,
} from "../../utils/prisma-selects";
import {
  competitionSearchWhere,
  searchWords,
} from "../../admin/admin-search.where";
import { parisMidnightInDays } from "../../admin/stats/stats-period";
import { createPaginatedResponse } from "../../common/utils/pagination.util";
import { PrismaService } from "../../prisma/prisma.service";
import { RedisService } from "../../redis/redis.service";
import {
  CompetitionListPeriod,
  CompetitionListQueryDto,
} from "../dto/competition-list-query.dto";
import {
  clubMembersScopeOf,
  isOrganizedBy,
  organizedByClubWhere,
  type OrganizerClubActor,
} from "../competition-organizer";
import {
  enrichCompetitionsForUser,
  mapEventsWithEligibility,
} from "./competition-query.utils";

/** Champs de base récupérés pour toute compétition — source de vérité unique. */
export const COMPETITION_BASE_SELECT = {
  id: true,
  ffdId: true,
  title: true,
  date: true,
  location: true,
  address: true,
  zipCode: true,
  city: true,
  latitude: true,
  longitude: true,
  description: true,
  eventsDescription: true,
  programUrl: true,
  endDate: true,
  type: true,
  competitionType: true,
  majorSubType: true,
  organizer: true,
  // Organising club link (#408): what "organised by my club" is decided on.
  organizerClubId: true,
  circularUrl: true,
  registrationUrl: true,
  ticketingUrl: true,
  layout: true,
  imageUrl: true,
  registrationDeadline: true,
  // TEMPORARY: GENERIC | DESCRIPTION | CIRCULAR — lets the client flag
  // épreuves deduced from FFD documents as "à vérifier".
  eventsSource: true,
  status: true,
  delayMinutes: true,
  // Rotating entry QR mandatory at check-in (#668): read by the scanners,
  // which cache it to refuse a static QR offline too.
  requireRotatingQr: true,
  createdAt: true,
  updatedAt: true,
} satisfies Prisma.CompetitionSelect;

/** Upper bound of a club's competition list (GET /competitions/club/mine). */
export const CLUB_COMPETITIONS_LIMIT = 100;

/**
 * Upper bound of a club's pending registrations
 * (GET /competitions/club/pending-registrations, #753), most recent first.
 * Far above what a club validates at once; beyond it the oldest requests are
 * left out until the newer ones are handled.
 */
export const CLUB_PENDING_REGISTRATIONS_LIMIT = 500;

export const EVENT_BASE_SELECT = {
  id: true,
  category: true,
  ageGroup: true,
  eventType: true,
  level: true,
  eventKind: true,
  // Club-entered Open (#442/#638): several age classes, restricted levels.
  ageGroups: true,
  openLevels: true,
} as const;

/** `GET /competitions/active` — documented by CompetitionActiveDto (#729). */
export const ACTIVE_COMPETITION_SELECT = {
  ...COMPETITION_BASE_SELECT,
  events: { select: EVENT_BASE_SELECT },
} satisfies Prisma.CompetitionSelect;

/** Registrations that count as "I am registered" (a cancelled one does not). */
const ACTIVE_REGISTRATION_STATUSES = [
  RegistrationStatus.PENDING,
  RegistrationStatus.CONFIRMED,
];

/**
 * Period of `GET /competitions`, with the same rule as the app
 * (`getEffectiveCompetitionStatus`): the stored status can be stale (the FFD
 * sync never moves it), so the dates decide. A competition is LIVE from its
 * first to its last day in Paris (#1471), a cancelled one never is; a stored
 * LIVE is kept.
 *
 * While it is under way it also stays where it was before: UPCOMING on its
 * first day, PAST on the next ones. Installed app versions look for it there
 * and drop it from LIVE. The current app leaves it out after the answer; the
 * back-office, which shows the total, asks for `excludeLive` (#1494).
 */
function periodWhere(
  period: CompetitionListPeriod | undefined,
  now: Date,
  excludeLive = false,
): Prisma.CompetitionWhereInput {
  if (!period) return {};
  const today = parisMidnightInDays(now, 0);
  switch (period) {
    case CompetitionListPeriod.LIVE:
      return {
        OR: [
          { status: CompetitionStatus.LIVE },
          {
            status: { not: CompetitionStatus.CANCELLED },
            date: { lt: parisMidnightInDays(now, 1) },
            OR: [{ date: { gte: today } }, { endDate: { gte: today } }],
          },
        ],
      };
    case CompetitionListPeriod.PAST:
      return {
        status: { not: CompetitionStatus.LIVE },
        date: { lt: today },
        ...(excludeLive && {
          OR: [
            { status: CompetitionStatus.CANCELLED },
            { endDate: null },
            { endDate: { lt: today } },
          ],
        }),
      };
    case CompetitionListPeriod.UPCOMING:
      return {
        status: { not: CompetitionStatus.LIVE },
        date: { gte: today },
        ...(excludeLive && {
          OR: [
            { status: CompetitionStatus.CANCELLED },
            { date: { gte: parisMidnightInDays(now, 1) } },
          ],
        }),
      };
  }
}

const CACHE_TTL = 300; // 5 minutes
const CACHE_PREFIX = "competitions:";

@Injectable()
export class CompetitionQueryService {
  private readonly logger = new Logger(CompetitionQueryService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly redisService: RedisService,
  ) {}

  async findAll(
    userId?: string,
    query: CompetitionListQueryDto = new CompetitionListQueryDto(),
  ) {
    const { skip, take, period, excludeLive } = query;
    // Without an account there is no registration to filter on.
    const registeredUserId = query.registered ? userId : undefined;
    const words = searchWords(query.search ?? "");
    const searchKey = words.length
      ? `:q=${encodeURIComponent(words.join(" ").toLowerCase())}`
      : "";
    const filterKey = `${period ? `:${period}` : ""}${excludeLive ? ":no-live" : ""}${registeredUserId ? ":registered" : ""}${searchKey}`;
    const cacheKey = `${CACHE_PREFIX}all:${userId ?? "public"}:${skip}:${take}${filterKey}`;

    const cached = await this.redisService.get(cacheKey);
    if (cached) {
      try {
        this.logger.debug(`Cache hit for competitions list: ${cacheKey}`);
        // eslint-disable-next-line @typescript-eslint/no-unsafe-return
        return JSON.parse(cached);
      } catch {
        this.logger.warn(
          `Corrupted cache entry for key "${cacheKey}", evicting`,
        );
        await this.redisService.delete(cacheKey);
      }
    }

    const where: Prisma.CompetitionWhereInput = {
      ...periodWhere(period, new Date(), excludeLive),
      ...(words.length > 0 && competitionSearchWhere(words)),
      ...(registeredUserId && {
        events: {
          some: {
            registrations: {
              some: {
                userId: registeredUserId,
                status: { in: ACTIVE_REGISTRATION_STATUSES },
              },
            },
          },
        },
      }),
    };

    const [total, competitions] = await Promise.all([
      this.prisma.competition.count({ where }),
      this.prisma.competition.findMany({
        where,
        // `id` breaks ties: competitions of the same day keep one order from
        // one page to the next.
        orderBy: [
          { date: period === CompetitionListPeriod.PAST ? "desc" : "asc" },
          { id: "asc" },
        ],
        skip,
        take,
        select: {
          ...COMPETITION_BASE_SELECT,
          events: {
            select: {
              ...EVENT_BASE_SELECT,
              registrations: userId
                ? {
                    where: {
                      userId,
                      status: { in: ACTIVE_REGISTRATION_STATUSES },
                    },
                    select: {
                      id: true,
                      userId: true,
                      partnerName: true,
                      status: true,
                      bibNumber: true,
                      checkedIn: true,
                      checkInTime: true,
                      feePaid: true,
                      createdAt: true,
                      coupleAgeGroup: true,
                      coupleDisciplineLatin: true,
                      coupleDisciplineStandard: true,
                    },
                  }
                : false,
            },
          },
        },
      }),
    ]);

    let result = competitions;

    if (userId) {
      const user = await this.prisma.user.findUnique({
        where: { id: userId },
        select: {
          ...userRolesClubSelect,
          ...userEligibilityProfileSelect,
        },
      });
      result = enrichCompetitionsForUser(competitions, user);
      if (user && hasRole(user, UserRole.CLUB) && user.clubId) {
        result = await this.enrichCompetitionsForOrganizer(result, {
          clubId: user.clubId,
        });
      }
    }

    const paginatedResult = createPaginatedResponse(
      result,
      total,
      skip ?? 0,
      take ?? 10,
    );

    await this.redisService.set(
      cacheKey,
      JSON.stringify(paginatedResult),
      CACHE_TTL,
    );
    this.logger.debug(`Cached paginated competitions list: ${cacheKey}`);

    return paginatedResult;
  }

  async findOne(id: string) {
    const cacheKey = `${CACHE_PREFIX}one:${id}`;

    const cached = await this.redisService.get(cacheKey);
    if (cached) {
      try {
        this.logger.debug(`Cache hit for competition: ${id}`);
        // eslint-disable-next-line @typescript-eslint/no-unsafe-return
        return JSON.parse(cached);
      } catch {
        this.logger.warn(
          `Corrupted cache entry for key "${cacheKey}", evicting`,
        );
        await this.redisService.delete(cacheKey);
      }
    }

    const competition = await this.prisma.competition.findUnique({
      where: { id },
      select: {
        ...COMPETITION_BASE_SELECT,
        events: { select: EVENT_BASE_SELECT },
        schedule: {
          select: {
            id: true,
            startTime: true,
            title: true,
            type: true,
            eventId: true,
          },
          orderBy: { startTime: "asc" },
        },
      },
    });

    if (!competition) throw new NotFoundException("Competition not found");

    await this.redisService.set(
      cacheKey,
      JSON.stringify(competition),
      CACHE_TTL,
    );
    this.logger.debug(`Cached competition: ${id}`);

    return competition;
  }

  async findOneForUser(id: string, userId: string) {
    const competition = await this.prisma.competition.findUnique({
      where: { id },
      select: {
        ...COMPETITION_BASE_SELECT,
        events: { select: EVENT_BASE_SELECT },
        schedule: {
          select: {
            id: true,
            startTime: true,
            title: true,
            type: true,
            eventId: true,
          },
          orderBy: { startTime: "asc" },
        },
      },
    });

    if (!competition) throw new NotFoundException("Competition not found");

    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: userEligibilityProfileSelect,
    });

    const eventsWithEligibility = mapEventsWithEligibility(
      competition.events,
      competition,
      user,
    );

    return { ...competition, events: eventsWithEligibility };
  }

  async findActiveCompetition() {
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const tomorrow = new Date(today);
    tomorrow.setDate(tomorrow.getDate() + 1);

    return this.prisma.competition.findFirst({
      where: { date: { gte: today, lt: tomorrow } },
      select: ACTIVE_COMPETITION_SELECT,
    });
  }

  private async enrichCompetitionsForOrganizer<
    T extends {
      id: string;
      organizerClubId?: string | null;
    },
  >(
    competitions: T[],
    club: OrganizerClubActor,
  ): Promise<
    (T & { isOrganizedByMyClub: boolean; clubMembersRegisteredCount: number })[]
  > {
    const scope = clubMembersScopeOf(club);

    if (!scope) {
      return competitions.map((comp) => ({
        ...comp,
        isOrganizedByMyClub: false,
        clubMembersRegisteredCount: 0,
      }));
    }

    const ids = competitions.map((c) => c.id);
    const clubRegistrations = await this.prisma.registration.findMany({
      where: {
        status: {
          in: [RegistrationStatus.PENDING, RegistrationStatus.CONFIRMED],
        },
        user: scope.members,
        event: { competitionId: { in: ids } },
      },
      select: { event: { select: { competitionId: true } } },
    });

    const countByCompetitionId = clubRegistrations.reduce<
      Record<string, number>
    >((acc, r) => {
      const cid = r.event.competitionId;
      acc[cid] = (acc[cid] ?? 0) + 1;
      return acc;
    }, {});

    // Same rule as the edit rights (#408).
    return competitions.map((comp) => ({
      ...comp,
      isOrganizedByMyClub: isOrganizedBy(comp, club),
      clubMembersRegisteredCount: countByCompetitionId[comp.id] ?? 0,
    }));
  }

  /**
   * Filter of the registrations awaiting the club's validation: PENDING ones
   * of the members of the caller's club. `null` (nothing to see) for an
   * account without an active CLUB role or without a club (#749).
   * Shared by the list and its count (#948) so both always agree.
   */
  private async clubPendingRegistrationsWhere(
    organizerUserId: string,
  ): Promise<Prisma.RegistrationWhereInput | null> {
    const organizer = await this.prisma.user.findUnique({
      where: { id: organizerUserId },
      select: userRolesClubSelect,
    });
    if (!organizer || !hasRole(organizer, UserRole.CLUB)) return null;

    const scope = clubMembersScopeOf(organizer);
    if (!scope) return null;
    return { status: RegistrationStatus.PENDING, user: scope.members };
  }

  /**
   * Exact number of registrations awaiting the club's validation (#948), with
   * the same scope as {@link getPendingRegistrationsForClub} but no upper
   * bound: the club dashboard counter stays right beyond
   * CLUB_PENDING_REGISTRATIONS_LIMIT without downloading the list.
   */
  async countPendingRegistrationsForClub(
    organizerUserId: string,
  ): Promise<{ count: number }> {
    const where = await this.clubPendingRegistrationsWhere(organizerUserId);
    if (!where) return { count: 0 };
    return { count: await this.prisma.registration.count({ where }) };
  }

  async getPendingRegistrationsForClub(organizerUserId: string) {
    const where = await this.clubPendingRegistrationsWhere(organizerUserId);
    if (!where) return [];

    const pending = await this.prisma.registration.findMany({
      where,
      select: clubPendingRegistrationSelect,
      orderBy: { createdAt: "desc" },
      take: CLUB_PENDING_REGISTRATIONS_LIMIT,
    });

    const competitionIds = [
      ...new Set(pending.map((r) => r.event.competitionId)),
    ] as string[];
    const competitions =
      competitionIds.length > 0
        ? await this.prisma.competition.findMany({
            where: { id: { in: competitionIds } },
            select: { id: true, title: true, date: true },
          })
        : [];

    const compMap = new Map(competitions.map((c) => [c.id, c]));
    return pending.map((r) => ({
      ...r,
      competition: compMap.get(r.event.competitionId) ?? null,
    }));
  }

  /**
   * Competitions organized by the caller's club (#441), most recent first:
   * linked to the caller's club (`organizerClubId`, #408). Includes `layout` so
   * the editor opened from this list doesn't wipe the seat plan on save.
   * Empty for an account without an active CLUB role or without a club.
   */
  async findOrganizedByClub(userId: string) {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: userRolesClubNameSelect,
    });
    if (!user || !hasRole(user, UserRole.CLUB)) return [];

    const where = organizedByClubWhere(user);
    if (!where) return [];

    return this.prisma.competition.findMany({
      where,
      select: COMPETITION_BASE_SELECT,
      orderBy: { date: "desc" },
      take: CLUB_COMPETITIONS_LIMIT,
    });
  }
}
