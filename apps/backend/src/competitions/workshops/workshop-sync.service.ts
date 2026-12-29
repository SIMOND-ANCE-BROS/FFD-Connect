import { Injectable, Logger } from "@nestjs/common";
import { PrismaService } from "../../prisma/prisma.service";
import { ConfigService } from "@nestjs/config";
import { foldSearchText } from "../../common/list-filters/search-fold";
import { getErrorMessage } from "../../utils/error.utils";
import { normalizeExternalWebUrl } from "../../utils/url.utils";
import type { FFDCompetitionItem } from "../interfaces/ffd-competition.interface";
import { FfdApiClient } from "../services/ffd-api.client";
import { isOver, notOver } from "./workshop-period";

/** Newest first: 200 entries cover everything to come. */
const MAX_PAGES = 4;
const BATCH_SIZE = 5;

/** What the last read of the calendar gave: a count of 0 is not a failure. */
export interface WorkshopSyncReport {
  /** Entries of the calendar but the competitions, past ones included. */
  listed: number;
  synced: number;
  failed: number;
}

/**
 * Copies the events to come of the federal calendar, whatever their type, but
 * the competitions, which have their own sync (#1344, #1443, ADR-0028).
 */
@Injectable()
export class WorkshopSyncService {
  private readonly logger = new Logger(WorkshopSyncService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly ffdApi: FfdApiClient,
    private readonly configService: ConfigService,
  ) {}

  /**
   * Never throws: the competitions of the same run must not fail with it. Null
   * when the calendar could not be copied.
   */
  async sync(): Promise<WorkshopSyncReport | null> {
    try {
      return await this.copyCalendar();
    } catch (error: unknown) {
      this.logger.error(`Federal event sync failed: ${getErrorMessage(error)}`);
      return null;
    }
  }

  /** Whether this entry of the calendar is a known event, not a competition. */
  async isWorkshop(ffdId: string): Promise<boolean> {
    return (await this.prisma.workshop.count({ where: { ffdId } })) > 0;
  }

  private async copyCalendar(): Promise<WorkshopSyncReport> {
    const competitions = await this.ffdApi.list(
      this.configService.get<string>("ffd.eventCategory") ?? "",
      MAX_PAGES,
    );
    // An unknown category lists nothing, without an error: every competition
    // would then pass for another event.
    // So would the nearest ones if a page failed before the list reached today.
    const last = competitions.items.at(-1);
    if (!last || !(competitions.complete || isOver(last.startAt))) {
      throw new Error("competitions not all listed, cannot tell other events");
    }
    const competitionIds = new Set(competitions.items.map((i) => i["@id"]));
    const competitionKeys = new Set(competitions.items.map(sameEventKey));
    const calendar = await this.ffdApi.list(null, MAX_PAGES);
    const items = calendar.items.filter(
      (i) =>
        !competitionIds.has(i["@id"]) && !competitionKeys.has(sameEventKey(i)),
    );
    const upcoming = items.filter((i) => !isOver(i.startAt, i.endAt));

    let failed = 0;
    for (let i = 0; i < upcoming.length; i += BATCH_SIZE) {
      const results = await Promise.allSettled(
        upcoming.slice(i, i + BATCH_SIZE).map((item) => this.save(item["@id"])),
      );
      for (const result of results) {
        if (result.status === "fulfilled") continue;
        failed++;
        this.logger.warn(
          `Federal event not synced: ${getErrorMessage(result.reason)}`,
        );
      }
    }

    // Withdrawn from the calendar. An empty answer proves nothing, and a list
    // cut short says nothing of what starts before its last entry.
    if (calendar.items.length > 0) {
      const readFrom = calendar.complete
        ? undefined
        : new Date(calendar.items[calendar.items.length - 1].startAt);
      await this.prisma.workshop.deleteMany({
        where: {
          ...notOver(),
          startsAt: { gt: readFrom },
          ffdId: { notIn: upcoming.map((item) => item["@id"]) },
        },
      });
    }
    const synced = upcoming.length - failed;
    this.logger.log(
      `Federal events: ${items.length} listed, ${synced} synced, ${failed} failed`,
    );
    return { listed: items.length, synced, failed };
  }

  private async save(ffdId: string): Promise<void> {
    const data = toWorkshop(await this.ffdApi.details(ffdId));
    await this.prisma.workshop.upsert({
      where: { ffdId },
      update: data,
      create: { ...data, ffdId },
    });
  }
}

/**
 * An organiser may announce one competition twice, in two categories (#1443):
 * the "FFD" tab already shows it.
 */
function sameEventKey({ title, startAt, city }: FFDCompetitionItem): string {
  return JSON.stringify([
    foldSearchText(title.trim()),
    new Date(startAt).getTime(),
    foldSearchText(city?.trim() ?? ""),
  ]);
}

function toWorkshop(details: FFDCompetitionItem) {
  return {
    title: details.title.trim(),
    type: details.type?.title?.trim() || null,
    startsAt: new Date(details.startAt),
    endsAt: details.endAt ? new Date(details.endAt) : null,
    city: details.city?.trim() || null,
    organizer: details.company?.name.trim() || null,
    url: normalizeExternalWebUrl(details.communicationLink),
  };
}
