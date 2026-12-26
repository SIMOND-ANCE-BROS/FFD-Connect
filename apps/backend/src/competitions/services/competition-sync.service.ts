import { BadRequestException, Injectable, Logger } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { withDisciplineIds } from "../../disciplines/event-disciplines";
import { PrismaService } from "../../prisma/prisma.service";
import { getErrorMessage, getErrorStack } from "../../utils/error.utils";
import { idOnlySelect } from "../../utils/prisma-selects";
import { normalizeExternalWebUrl } from "../../utils/url.utils";
import { competitionLinkedOrganizerClubSelect } from "../../utils/prisma-selects";
import { matchClubByName } from "../competition-organizer";
import { FFDCompetitionItem } from "../interfaces/ffd-competition.interface";
import { CompetitionCacheService } from "./competition-cache.service";
import { CompetitionEventNotificationService } from "./competition-event-notification.service";
import { CompetitionEventsDeductionService } from "./competition-events-deduction.service";
import { FfdApiClient } from "./ffd-api.client";
import { WorkshopSyncService } from "../workshops/workshop-sync.service";

/** FFD free text, trimmed; tolerates a missing value whatever the typing says. */
function trimmedLabel(value: string | null | undefined): string | undefined {
  return value?.trim();
}

@Injectable()
export class CompetitionSyncService {
  private readonly logger = new Logger(CompetitionSyncService.name);
  private readonly SYNC_BATCH_SIZE = 5;
  // Pages of competitions to pull (newest first). Bounds the sync to upcoming +
  // recent past instead of the full ~390-item history.
  private readonly FFD_MAX_PAGES = 4;

  constructor(
    private readonly prisma: PrismaService,
    private readonly ffdApi: FfdApiClient,
    private readonly configService: ConfigService,
    private readonly cacheService: CompetitionCacheService,
    private readonly eventNotificationService: CompetitionEventNotificationService,
    private readonly eventsDeductionService: CompetitionEventsDeductionService,
    private readonly workshops: WorkshopSyncService,
  ) {}

  async syncFFDCompetitions() {
    try {
      this.logger.log("Syncing competitions from FFD API");
      const { items } = await this.ffdApi.list(
        this.configService.get<string>("ffd.eventCategory") ?? "",
        this.FFD_MAX_PAGES,
      );
      this.logger.log(`Found ${items.length} competitions from FFD`);

      const syncResult = await this.processCompetitionsSync(items);

      this.logger.log(
        `Sync completed: ${syncResult.synced} synced, ${syncResult.failed} failed`,
      );

      this.validateSyncResult(syncResult, items.length);

      const result = {
        total: items.length,
        synced: syncResult.synced,
        failed: syncResult.failed,
      };

      await this.cacheService.invalidateAll();
      await this.workshops.sync();

      return result;
    } catch (error: unknown) {
      const errorMessage = getErrorMessage(error);
      const errorStack = getErrorStack(error);
      this.logger.error(`Sync failed: ${errorMessage}`, errorStack);
      if (error instanceof BadRequestException) {
        throw error;
      }
      throw new BadRequestException(
        `Failed to sync competitions: ${errorMessage}`,
      );
    }
  }

  private async processCompetitionsSync(
    items: Pick<FFDCompetitionItem, "@id">[],
  ): Promise<{ synced: number; failed: number }> {
    let syncedCount = 0;
    let failedCount = 0;

    for (let i = 0; i < items.length; i += this.SYNC_BATCH_SIZE) {
      const batch = items.slice(i, i + this.SYNC_BATCH_SIZE);
      const results = await Promise.allSettled(
        batch.map((item) => this.syncSingleCompetition(item["@id"])),
      );

      const syncedIds: string[] = [];
      const newCompetitionIds: string[] = [];
      for (let j = 0; j < results.length; j++) {
        const result = results[j];
        if (result.status === "fulfilled") {
          syncedCount++;
          syncedIds.push(result.value.id);
          if (result.value.isNew) {
            newCompetitionIds.push(result.value.id);
          }
        } else {
          const ffdId = batch[j]["@id"];
          this.logger.error(
            `Failed to sync competition ${ffdId}: ${getErrorMessage(result.reason)}`,
            getErrorStack(result.reason),
          );
          failedCount++;
        }
      }

      // FFD exposes no structured épreuves, so we seed generic ones per
      // competition (Standard/Latin × Adult/Senior) to power in-app
      // registration + the career/results views. The real FFD programme stays
      // available via competition.eventsDescription/programUrl.
      await this.ensureDefaultEventsBatch(syncedIds);

      // TEMPORARY: replace those generic events by the real épreuves deduced
      // from the FFD description / circular PDF (once per document, never
      // when registrations exist). Never throws.
      await this.eventsDeductionService.deduceForCompetitions(
        syncedIds,
        (url) => this.ffdApi.downloadDocument(url),
      );

      // In-app notifications (never throw — they must not break the sync):
      //  - newly-created competitions → eligible licensees
      //  - competitions that now have published results → participants
      await this.dispatchNewCompetitionNotifications(newCompetitionIds);
      await this.dispatchResultsNotifications(syncedIds);
    }

    return { synced: syncedCount, failed: failedCount };
  }

  /** One competition, when the linked extranet says it has changed (#1346). */
  async syncCompetition(ffdId: string): Promise<void> {
    const { failed } = await this.processCompetitionsSync([{ "@id": ffdId }]);
    if (failed > 0) throw new Error(`Failed to sync ${ffdId}`);
    await this.cacheService.invalidateAll();
  }

  private async syncSingleCompetition(
    ffdId: string,
  ): Promise<{ id: string; isNew: boolean }> {
    const details = await this.ffdApi.details(ffdId);
    // Distinguish create vs update: the FFD upsert doesn't report which branch
    // ran, so we check existence by ffdId first. A missing row = new competition.
    const existing = await this.prisma.competition.findUnique({
      where: { ffdId },
      select: { id: true },
    });
    const competition = await this.upsertCompetition(ffdId, details);
    return { id: competition.id, isNew: existing === null };
  }

  /**
   * Fire the "Nouvelle compétition" notification for competitions created in
   * this sync run. Loads events so eligibility can be computed. Isolated so a
   * notification failure can never bubble up into the sync result.
   */
  private async dispatchNewCompetitionNotifications(
    competitionIds: string[],
  ): Promise<void> {
    if (competitionIds.length === 0) return;

    const competitions = await this.prisma.competition.findMany({
      where: { id: { in: competitionIds } },
      select: {
        id: true,
        title: true,
        location: true,
        date: true,
        events: {
          select: { category: true, level: true, ageGroup: true },
        },
      },
    });

    for (const competition of competitions) {
      await this.eventNotificationService.notifyNewCompetition(competition);
    }
  }

  /**
   * Fire "Résultats disponibles" for synced competitions that now have at least
   * one Result row. The notification service itself guards against re-sending,
   * so this only ever notifies once per competition (results count 0 → N).
   */
  private async dispatchResultsNotifications(
    competitionIds: string[],
  ): Promise<void> {
    if (competitionIds.length === 0) return;

    const withResults = await this.prisma.competition.findMany({
      where: {
        id: { in: competitionIds },
        events: { some: { results: { some: {} } } },
      },
      select: { id: true },
    });

    for (const { id } of withResults) {
      await this.eventNotificationService.notifyResultsPublished(id);
    }
  }

  private validateSyncResult(
    result: { synced: number; failed: number },
    total: number,
  ): void {
    if (result.failed > 0 && result.synced === 0) {
      throw new BadRequestException(
        `Failed to sync all competitions: ${result.failed} failed out of ${total}`,
      );
    }
  }

  private async upsertCompetition(ffdId: string, details: FFDCompetitionItem) {
    const competitionData = {
      ...this.mapFFDCompetitionToDB(details),
      organizerClubId: await this.organizerClubIdFor(
        ffdId,
        details.company?.name,
      ),
    };
    this.logger.debug(`Upserting competition: ${competitionData.title}`);

    return this.prisma.competition.upsert({
      where: { ffdId },
      update: competitionData,
      create: {
        ...competitionData,
        ffdId,
        status: "UPCOMING",
      },
    });
  }

  /**
   * Organising club link (#408) for the FFD organiser name: the ONE club with
   * that name (case ignored). When several clubs share it (case only), the
   * current link is kept if it still designates one of them — never a guess;
   * otherwise (no club, organiser changed to an ambiguous name) no link:
   * the competition is nobody's until a club takes that name (#625).
   */
  private async organizerClubIdFor(
    ffdId: string,
    organizerName: string | undefined,
  ): Promise<string | null> {
    const match = await matchClubByName(this.prisma, organizerName);
    if (match.kind === "match") return match.clubId;
    if (match.kind === "none" || !organizerName) return null;

    const current = await this.prisma.competition.findUnique({
      where: { ffdId },
      select: competitionLinkedOrganizerClubSelect,
    });
    const linkedName = current?.organizerClub?.name.trim().toLowerCase();
    return linkedName === organizerName.trim().toLowerCase()
      ? (current?.organizerClub?.id ?? null)
      : null;
  }

  private mapFFDCompetitionToDB(details: FFDCompetitionItem) {
    return {
      title: details.title,
      date: new Date(details.startAt),
      endDate: details.endAt ? new Date(details.endAt) : null,
      location: details.city ?? "Lieu non spécifié",
      address: details.address1,
      zipCode: details.zipCode,
      city: details.city,
      latitude: details.latitude,
      longitude: details.longitude,
      description: details.description,
      // The only "épreuves" info FFD exposes: free-text programme + PDF.
      eventsDescription: details.danceEventDescription,
      programUrl: details.fileEvents?.path ?? null,
      type: details.type?.title,
      // Trimmed (#625): a club rename relabels unlinked rows by an exact
      // (case-insensitive) match, which surrounding spaces would defeat.
      organizer: trimmedLabel(details.company?.name),
      // Free text typed by the organiser: often lacks the scheme (#583).
      registrationUrl: normalizeExternalWebUrl(details.communicationLink),
      imageUrl:
        typeof details.communicationPhoto === "string"
          ? details.communicationPhoto
          : details.communicationPhoto?.path,
      circularUrl: details.fileLogisticInformation?.path,
    };
  }

  /**
   * Seed generic events (Standard/Latin × Adult/Senior) for competitions that
   * have none. FFD does not expose structured épreuves, so these are the
   * registration targets used by the licensee flow + career/results. The real
   * FFD programme remains on the competition (eventsDescription/programUrl).
   */
  private async ensureDefaultEventsBatch(competitionIds: string[]) {
    if (competitionIds.length === 0) return;

    // One row per competition (deduced programmes can hold hundreds of events).
    const competitionsWithEvents = await this.prisma.event.findMany({
      where: { competitionId: { in: competitionIds } },
      select: { competitionId: true },
      distinct: ["competitionId"],
      take: competitionIds.length,
    });

    const idsWithEvents = new Set(
      competitionsWithEvents.map((e) => e.competitionId),
    );
    const idsWithoutEvents = competitionIds.filter(
      (id) => !idsWithEvents.has(id),
    );
    if (idsWithoutEvents.length === 0) return;

    // A club that saved an empty programme in its editor (#442) meant it:
    // its competition is not re-seeded.
    const seedable = await this.prisma.competition.findMany({
      where: { id: { in: idsWithoutEvents }, programEditedAt: null },
      select: idOnlySelect,
      take: idsWithoutEvents.length,
    });
    const idsToSeed = seedable.map((c) => c.id);

    if (idsToSeed.length === 0) return;

    const defaultEvents = idsToSeed.flatMap((competitionId) => [
      {
        competitionId,
        category: "Standard",
        ageGroup: "Adult",
        eventType: "COUPLE" as const,
      },
      {
        competitionId,
        category: "Latin",
        ageGroup: "Adult",
        eventType: "COUPLE" as const,
      },
      {
        competitionId,
        category: "Standard",
        ageGroup: "Senior",
        eventType: "COUPLE" as const,
      },
      {
        competitionId,
        category: "Latin",
        ageGroup: "Senior",
        eventType: "COUPLE" as const,
      },
    ]);

    await this.prisma.event.createMany({
      data: await withDisciplineIds(this.prisma, defaultEvents),
    });
    await this.prisma.competition.updateMany({
      where: { id: { in: idsToSeed } },
      data: { eventsSource: "GENERIC" },
    });

    this.logger.debug(
      `Seeded default events for ${idsToSeed.length} competitions`,
    );
  }
}
