import { Injectable } from "@nestjs/common";
import {
  CompetitionStatus,
  PartnershipStatus,
  RegistrationStatus,
} from "@prisma/client";
import {
  currentSeason,
  seasonLabel,
} from "../club-memberships/membership-season";
import { PrismaService } from "../prisma/prisma.service";
import type {
  CareerPartnership,
  CareerRegistration,
  CareerResult,
  CareerSelection,
} from "./career.types";
import {
  buildSelectionPath,
  SELECTION_CUPS_COUNT,
  type SelectionEntry,
} from "./selection-path.util";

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
    // 1er septembre, 00:00 à Paris (heure d'été : UTC+2).
    const seasonStart = new Date(Date.UTC(season, 7, 31, 22));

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
        totalParticipants?: number;
      } | null;
      const trimmed = details?.participant?.trim();
      const participant = trimmed ? trimmed : null;
      const totalParticipants =
        typeof details?.totalParticipants === "number"
          ? details.totalParticipants
          : null;
      const comp = compMap.get(r.event.competitionId);
      return {
        id: r.id,
        eventId: r.eventId,
        round: r.round,
        ranking: r.ranking,
        totalParticipants,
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
