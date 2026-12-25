import { BadRequestException, Injectable, Logger } from "@nestjs/common";
import { RegistrationStatus } from "@prisma/client";
import { normalizeLicenseNumber } from "../../licenses/license-number.util";
import { PrismaService } from "../../prisma/prisma.service";
import {
  eventResultImportLabelSelect,
  federationCompetitionSelect,
  federationRegistrationSelect,
  licenseNumberSelect,
  licenseNumberUserSelect,
} from "../../utils/prisma-selects";
import { buildEventNameMatcher } from "../results-import/results-event-matcher";
import { CompetitionCacheService } from "../services/competition-cache.service";
import { federationIdOf, ffdIdOf } from "./federation-change";
import { federationEventName } from "./federation-event-names";
import {
  FederationEntryAnswer,
  FederationEntryState,
  FederationLinkClient,
} from "./federation-link.client";

/** Upper bounds of what is read for one competition. */
const MAX_EVENTS = 500;
const MAX_ENTRIES = 10_000;

const STATUS = {
  in: RegistrationStatus.CONFIRMED,
  pending: RegistrationStatus.PENDING,
  out: RegistrationStatus.CANCELLED,
  none: RegistrationStatus.CANCELLED,
} as const satisfies Record<
  FederationEntryAnswer["status"],
  RegistrationStatus
>;

/** What a dancer asks for, seen from the app. */
export interface EntryIntent {
  eventId: string;
  userId: string;
  wanted: boolean;
  partnerUserId?: string | null;
  partnerName?: string | null;
}

/** Outcome of an accepted entry, as our registration must record it. */
export interface LinkedEntry {
  status: RegistrationStatus;
  bibNumber: number | null;
}

/**
 * Entries shared with the linked extranet (#1346), which stays the only one
 * to decide: an entry made in the app is sent there first and refused here
 * when it is refused there; one made there is copied here for the dancers who
 * have an account. Does nothing while no extranet is linked.
 */
@Injectable()
export class FederationEntriesService {
  private readonly logger = new Logger(FederationEntriesService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly link: FederationLinkClient,
    private readonly cache: CompetitionCacheService,
  ) {}

  /**
   * Sends an entry (or its withdrawal). Null when the competition does not
   * come from a linked extranet: the app then keeps its own rules.
   */
  async submit(
    competitionId: string,
    intent: EntryIntent,
  ): Promise<LinkedEntry | null> {
    if (!this.link.isEnabled()) return null;
    const competition = await this.prisma.competition.findUnique({
      where: { id: competitionId },
      select: federationCompetitionSelect,
    });
    const id = federationIdOf(competition?.ffdId ?? null);
    if (!competition || !id) return null;

    const [events, licence, partner] = await Promise.all([
      this.eventsOf(competitionId),
      this.licenceOf(intent.userId),
      intent.partnerUserId ? this.licenceOf(intent.partnerUserId) : null,
    ]);
    if (!licence) {
      throw new BadRequestException(
        "Votre numéro de licence est nécessaire pour vous inscrire.",
      );
    }
    const event = federationEventName(
      competition.eventsDescription,
      events,
      intent.eventId,
    );
    if (!event) {
      throw new BadRequestException(
        "Cette épreuve n'est pas reconnue dans l'extranet. Inscrivez-vous là-bas.",
      );
    }
    const answer = await this.link.submitEntry(id, {
      licence,
      event,
      wanted: intent.wanted,
      ...(partner ? { partner } : {}),
      ...(intent.partnerName ? { partnerName: intent.partnerName } : {}),
    });
    return { status: STATUS[answer.status], bibNumber: answer.bib || null };
  }

  /** Whether the entries of this competition are decided elsewhere. */
  async isLinked(competitionId: string): Promise<boolean> {
    if (!this.link.isEnabled()) return false;
    const competition = await this.prisma.competition.findUnique({
      where: { id: competitionId },
      select: federationCompetitionSelect,
    });
    return federationIdOf(competition?.ffdId ?? null) !== null;
  }

  /** Copies the entries of a competition; safe to run again. */
  async refresh(federationId: string): Promise<void> {
    const readAt = new Date();
    const competition = await this.prisma.competition.findUnique({
      where: { ffdId: ffdIdOf(federationId) },
      select: federationCompetitionSelect,
    });
    if (!competition) return;
    const states = await this.link.entryStates(federationId);
    if (!states) return;

    const [events, holders, current] = await Promise.all([
      this.eventsOf(competition.id),
      this.holdersOf(states),
      this.prisma.registration.findMany({
        where: { event: { competitionId: competition.id } },
        select: federationRegistrationSelect,
        orderBy: { createdAt: "desc" },
        take: MAX_ENTRIES,
      }),
    ]);
    const match = buildEventNameMatcher(events);
    const active = current.filter(
      (r) => r.status !== RegistrationStatus.CANCELLED,
    );
    const seen = new Set<string>();
    const touched = new Set<string>();
    let unknown = 0;

    // One withdrawn there is not copied: its registration is left unseen.
    for (const state of states.filter((s) => s.status !== "out")) {
      const found = match(state.event);
      const status = STATUS[state.status];
      if (found.kind !== "match") {
        unknown++;
        continue;
      }
      const members = state.licences
        .map((n) => holders.get(normalizeLicenseNumber(n) ?? ""))
        .filter((userId): userId is string => userId !== undefined);
      if (members.length === 0) continue;
      const known = active.find(
        (r) =>
          r.eventId === found.eventId &&
          (members.includes(r.userId) ||
            (r.partnerUserId !== null && members.includes(r.partnerUserId))),
      );
      const bibNumber = state.bib || null;
      if (known) {
        seen.add(known.id);
        if (known.status === status && known.bibNumber === bibNumber) continue;
        await this.prisma.registration.update({
          where: { id: known.id },
          data: { status, bibNumber },
        });
        touched.add(known.userId);
      } else {
        const [userId, partnerUserId = null] = members;
        await this.prisma.registration.create({
          data: {
            eventId: found.eventId,
            userId,
            partnerUserId,
            status,
            bibNumber,
          },
        });
        touched.add(userId);
      }
    }

    // Withdrawn in the extranet. One made in the app meanwhile is left alone,
    // and nothing is concluded while an event is not recognised.
    for (const registration of unknown > 0 ? [] : active) {
      if (seen.has(registration.id) || registration.createdAt >= readAt) {
        continue;
      }
      await this.prisma.registration.update({
        where: { id: registration.id },
        data: { status: RegistrationStatus.CANCELLED },
      });
      touched.add(registration.userId);
    }

    for (const userId of touched) {
      await this.cache.invalidateCompetition(competition.id, userId);
    }
    this.logger.log(
      `Entries of ${federationId}: ${states.length} read, ${touched.size} dancers updated, ${unknown} not recognised`,
    );
  }

  private eventsOf(competitionId: string) {
    return this.prisma.event.findMany({
      where: { competitionId },
      select: eventResultImportLabelSelect,
      take: MAX_EVENTS,
    });
  }

  private async licenceOf(userId: string): Promise<string | null> {
    const licence = await this.prisma.license.findUnique({
      where: { userId },
      select: licenseNumberSelect,
    });
    return licence?.number ?? null;
  }

  /** Accounts by licence number. */
  private async holdersOf(
    states: FederationEntryState[],
  ): Promise<Map<string, string>> {
    const numbers = [
      ...new Set(
        states.flatMap((s) =>
          s.licences.flatMap((n) => normalizeLicenseNumber(n) ?? []),
        ),
      ),
    ];
    const licences = await this.prisma.license.findMany({
      where: { number: { in: numbers }, userId: { not: null } },
      select: licenseNumberUserSelect,
      take: numbers.length,
    });
    return new Map(
      licences.flatMap((l) => (l.userId ? [[l.number, l.userId]] : [])),
    );
  }
}
