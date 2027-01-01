import { Injectable } from "@nestjs/common";
import {
  CompetitionStatus,
  EventType,
  PartnershipStatus,
  RegistrationStatus,
} from "@prisma/client";
import {
  currentSeason,
  seasonLabel,
} from "../club-memberships/membership-season";
import { resolveDisciplineProfile } from "../common/competition-level";
import { PrismaService } from "../prisma/prisma.service";
import type {
  CareerLevelProgress,
  CareerPartnership,
  CareerRegistration,
  CareerResult,
  CareerSelection,
} from "./career.types";
import { careerLevelProfileSelect } from "../utils/prisma-selects";
import { buildLevelProgress, type LevelEntry } from "./level-progress.util";
import {
  buildSelectionPath,
  SELECTION_CUPS_COUNT,
  type SelectionEntry,
} from "./selection-path.util";

/** Nombre de couples classés, écrit par l'import des résultats (#652). */
function totalParticipantsOf(details: unknown): number | null {
  const total = (details as { totalParticipants?: unknown } | null)
    ?.totalParticipants;
  return typeof total === "number" ? total : null;
}

/** 1er septembre, 00:00 à Paris (heure d'été : UTC+2). */
const seasonStartDate = (season: number): Date =>
  new Date(Date.UTC(season, 7, 31, 22));

@Injectable()
export class CareerQueryService {
  constructor(private readonly prisma: PrismaService) {}

  async getPartnershipsForUser(userId: string): Promise<CareerPartnership[]> {
    const list = await this.prisma.partnership.findMany({
      where: {
        OR: [{ user1Id: userId }, { user2Id: userId }],
      },
      include: {
        user1: {
          select: { id: true, firstName: true, lastName: true, clubName: true },
        },
        user2: {
          select: { id: true, firstName: true, lastName: true, clubName: true },
        },
        club: { select: { name: true } },
        secondaryClub: { select: { name: true } },
      },
      orderBy: { startDate: "desc" },
      take: 200,
    });

    return list.map((p) => {
      const partner = p.user1Id === userId ? p.user2 : p.user1;
      const isCurrent = p.status === PartnershipStatus.ACTIVE && !p.endDate;
      return {
        id: p.id,
        status: p.status,
        startDate: p.startDate.toISOString(),
        endDate: p.endDate?.toISOString() ?? null,
        partner: {
          id: partner.id,
          firstName: partner.firstName,
          lastName: partner.lastName,
          clubName: partner.clubName,
        },
        clubName: p.club.name,
        secondaryClubName: p.secondaryClub?.name ?? null,
        isCurrent,
      };
    });
  }

  async getRegistrationsWithCompetition(
    userId: string,
  ): Promise<CareerRegistration[]> {
    const list = await this.prisma.registration.findMany({
      where: { userId },
      include: {
        event: {
          select: {
            id: true,
            category: true,
            ageGroup: true,
            level: true,
            competitionId: true,
          },
        },
      },
      // By competition, not by registration order; `id` breaks ties.
      orderBy: [{ event: { competition: { date: "desc" } } }, { id: "asc" }],
      take: 500,
    });

    const competitionIds = [...new Set(list.map((r) => r.event.competitionId))];
    const competitions = await this.prisma.competition.findMany({
      where: { id: { in: competitionIds } },
      select: {
        id: true,
        title: true,
        date: true,
        location: true,
        status: true,
      },
    });
    const compMap = new Map(competitions.map((c) => [c.id, c]));

    return list.map((r) => {
      const comp = compMap.get(r.event.competitionId);
      return {
        id: r.id,
        status: r.status,
        bibNumber: r.bibNumber,
        partnerName: r.partnerName,
        event: {
          id: r.event.id,
          category: r.event.category,
          ageGroup: r.event.ageGroup,
          level: r.event.level,
        },
        competition: comp
          ? {
              id: comp.id,
              title: comp.title,
              date: comp.date.toISOString(),
              location: comp.location,
              status: comp.status,
            }
          : {
              id: "",
              title: "",
              date: "",
              location: "",
              status: "",
            },
      };
    });
  }

  /** Parcours vers le championnat de France du licencié (#6). */
  async getSelectionPath(
    userId: string,
    now: Date = new Date(),
  ): Promise<CareerSelection> {
    const season = currentSeason(now);
    const seasonStart = seasonStartDate(season);

    const cups = await this.prisma.competition.findMany({
      where: {
        // Copie sans casse ni accents (#566). Le calendrier fédéral ne porte
        // pas de sous-type : une Coupe de France se reconnaît à son titre.
        titleSearch: { contains: "coupe de france" },
        status: { not: CompetitionStatus.CANCELLED },
        date: { lte: now },
      },
      select: { id: true, title: true, date: true },
      orderBy: { date: "desc" },
      take: SELECTION_CUPS_COUNT,
    });

    const event = {
      competition: {
        status: { not: CompetitionStatus.CANCELLED },
        OR: [
          { date: { gte: seasonStart } },
          { id: { in: cups.map((c) => c.id) } },
        ],
      },
    };
    const eventSelect = {
      category: true,
      ageGroup: true,
      eventType: true,
      eventKind: true,
      competition: {
        select: { id: true, title: true, date: true, majorSubType: true },
      },
    } as const;
    const [results, registrations] = await Promise.all([
      this.prisma.result.findMany({
        where: { OR: [{ userId }, { partnerUserId: userId }], event },
        select: { event: { select: eventSelect } },
        take: 500,
      }),
      this.prisma.registration.findMany({
        where: {
          OR: [{ userId }, { partnerUserId: userId }],
          status: RegistrationStatus.CONFIRMED,
          event,
        },
        select: { checkedIn: true, event: { select: eventSelect } },
        take: 500,
      }),
    ]);

    const toEntry = (
      { competition, ...rest }: (typeof results)[number]["event"],
      proof: SelectionEntry["proof"],
    ): SelectionEntry => ({ proof, event: rest, competition });
    return buildSelectionPath({
      seasonLabel: seasonLabel(season),
      seasonStart,
      cups,
      entries: [
        ...results.map((r) => toEntry(r.event, "PLAYED")),
        ...registrations.map((r) =>
          toEntry(r.event, r.checkedIn ? "PLAYED" : "REGISTERED"),
        ),
      ],
    });
  }

  /** Ce qu'il reste à faire pour monter de niveau (#6). */
  async getLevelProgress(
    userId: string,
    now: Date = new Date(),
  ): Promise<CareerLevelProgress> {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: careerLevelProfileSelect,
    });
    const profile = user && resolveDisciplineProfile(user);
    const levels = {
      Latin: profile?.competitionLevelLatin ?? null,
      Standard: profile?.competitionLevelStandard ?? null,
    };
    const seasonStart = seasonStartDate(currentSeason(now));
    const passports = {
      Latin: profile?.passportLevelLatin ?? null,
      Standard: profile?.passportLevelStandard ?? null,
    };
    const heldLevels = Object.values(levels).filter((l) => l !== null);
    if (heldLevels.length === 0) {
      return buildLevelProgress({
        profile: { levels, passports },
        entries: [],
        seasonStart,
        coupleSince: null,
      });
    }

    const event = {
      level: { in: heldLevels },
      eventType: EventType.COUPLE,
      competition: {
        status: { not: CompetitionStatus.CANCELLED },
        date: { lte: now },
      },
    };
    const eventSelect = {
      id: true,
      category: true,
      ageGroup: true,
      level: true,
      eventType: true,
      eventKind: true,
      competition: {
        select: {
          id: true,
          title: true,
          date: true,
          majorSubType: true,
          competitionType: true,
        },
      },
    } as const;
    const mine = { OR: [{ userId }, { partnerUserId: userId }] };
    const [results, checkIns, couple] = await Promise.all([
      this.prisma.result.findMany({
        where: { ...mine, event },
        select: {
          ranking: true,
          details: true,
          event: { select: eventSelect },
        },
        orderBy: { event: { competition: { date: "desc" } } },
        take: 500,
      }),
      this.prisma.registration.findMany({
        where: {
          ...mine,
          status: RegistrationStatus.CONFIRMED,
          checkedIn: true,
          event,
        },
        select: { event: { select: eventSelect } },
        orderBy: { event: { competition: { date: "desc" } } },
        take: 500,
      }),
      this.prisma.partnership.findFirst({
        where: {
          OR: [{ user1Id: userId }, { user2Id: userId }],
          status: PartnershipStatus.ACTIVE,
          endDate: null,
        },
        select: { startDate: true },
        orderBy: { startDate: "desc" },
      }),
    ]);

    const toEntry = (
      { id, ...rest }: (typeof checkIns)[number]["event"],
      result: LevelEntry["result"],
    ): LevelEntry => ({ eventId: id, ...rest, result });
    return buildLevelProgress({
      profile: { levels, passports },
      entries: [
        ...results.map((r) =>
          toEntry(r.event, {
            ranking: r.ranking,
            totalParticipants: totalParticipantsOf(r.details),
          }),
        ),
        ...checkIns.map((r) => toEntry(r.event, null)),
      ],
      seasonStart,
      coupleSince: couple?.startDate ?? null,
    });
  }

  async getResultsForUser(userId: string): Promise<CareerResult[]> {
    // Résultats du licencié : rattachés par userId (source de vérité). On ne
    // filtre PLUS par details.participant (matching par nom, fragile : homonymes,
    // changement de nom, import qui ne renseigne pas le champ → résultat perdu),
    // ni par ses inscriptions dans l'app : un résultat importé (#652) est
    // rattaché par licence, souvent sans inscription faite dans l'app, au
    // titulaire (userId) ou au second membre reconnu du couple (partnerUserId).
    const results = await this.prisma.result.findMany({
      where: { OR: [{ userId }, { partnerUserId: userId }] },
      include: {
        event: {
          select: {
            id: true,
            category: true,
            ageGroup: true,
            competitionId: true,
          },
        },
      },
      orderBy: [{ eventId: "asc" }, { ranking: "asc" }],
      take: 1000,
    });

    const competitionIds = [
      ...new Set(results.map((r) => r.event.competitionId)),
    ];
    const competitions = await this.prisma.competition.findMany({
      where: { id: { in: competitionIds } },
      select: { id: true, title: true, date: true },
    });
    const compMap = new Map(competitions.map((c) => [c.id, c]));

    const out: CareerResult[] = results.map((r) => {
      const details = r.details as {
        participant?: string;
      } | null;
      const trimmed = details?.participant?.trim();
      const participant = trimmed ? trimmed : null;
      const comp = compMap.get(r.event.competitionId);
      return {
        id: r.id,
        eventId: r.eventId,
        round: r.round,
        ranking: r.ranking,
        totalParticipants: totalParticipantsOf(r.details),
        participantLabel: participant,
        event: {
          category: r.event.category,
          ageGroup: r.event.ageGroup,
        },
        competition: comp
          ? { id: comp.id, title: comp.title, date: comp.date.toISOString() }
          : { id: "", title: "", date: "" },
      };
    });

    return out.sort(
      (a, b) =>
        new Date(b.competition.date).getTime() -
        new Date(a.competition.date).getTime(),
    );
  }
}
