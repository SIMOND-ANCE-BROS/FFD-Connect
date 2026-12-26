import { Injectable, Logger } from "@nestjs/common";
import { PrismaService } from "../../prisma/prisma.service";
import { getErrorMessage } from "../../utils/error.utils";
import { normalizeExternalWebUrl } from "../../utils/url.utils";
import type { FFDCompetitionItem } from "../interfaces/ffd-competition.interface";
import { FfdApiClient } from "../services/ffd-api.client";
import { isOver, notOver } from "./workshop-period";

/** Category of the workshops in the federal calendar. */
const WORKSHOP_CATEGORY = "Stages";
/** Newest first: 100 workshops cover everything to come. */
const MAX_PAGES = 2;
const BATCH_SIZE = 5;

/** What the last read of the calendar gave: a count of 0 is not a failure. */
export interface WorkshopSyncReport {
  /** Entries of the category, past ones included. */
  listed: number;
  synced: number;
  failed: number;
}

/** Copies the workshops to come of the federal calendar (#1344, ADR-0028). */
@Injectable()
export class WorkshopSyncService {
  private readonly logger = new Logger(WorkshopSyncService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly ffdApi: FfdApiClient,
  ) {}

  /**
   * Never throws: the competitions of the same run must not fail with it. Null
   * when the calendar could not be copied.
   */
  async sync(): Promise<WorkshopSyncReport | null> {
    try {
      return await this.copyCalendar();
    } catch (error: unknown) {
      this.logger.error(`Workshop sync failed: ${getErrorMessage(error)}`);
      return null;
    }
  }

  /** Whether this entry of the calendar is a known workshop. */
  async isWorkshop(ffdId: string): Promise<boolean> {
    return (await this.prisma.workshop.count({ where: { ffdId } })) > 0;
  }

  private async copyCalendar(): Promise<WorkshopSyncReport> {
    const { items, complete } = await this.ffdApi.list(
      WORKSHOP_CATEGORY,
      MAX_PAGES,
    );
    const upcoming = items.filter((item) => !isOver(item.startAt, item.endAt));

    let failed = 0;
    for (let i = 0; i < upcoming.length; i += BATCH_SIZE) {
      const results = await Promise.allSettled(
        upcoming.slice(i, i + BATCH_SIZE).map((item) => this.save(item["@id"])),
      );
      for (const result of results) {
        if (result.status === "fulfilled") continue;
        failed++;
        this.logger.warn(
          `Workshop not synced: ${getErrorMessage(result.reason)}`,
        );
      }
    }

    // Withdrawn from the calendar. An empty answer proves nothing.
    if (complete && items.length > 0) {
      await this.prisma.workshop.deleteMany({
        where: {
          ...notOver(),
          ffdId: { notIn: upcoming.map((item) => item["@id"]) },
        },
      });
    }
    const synced = upcoming.length - failed;
    this.logger.log(
      `Workshops: ${items.length} listed, ${synced} synced, ${failed} failed`,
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

function toWorkshop(details: FFDCompetitionItem) {
  return {
    title: details.title.trim(),
    startsAt: new Date(details.startAt),
    endsAt: details.endAt ? new Date(details.endAt) : null,
    city: details.city?.trim() || null,
    organizer: details.company?.name.trim() || null,
    url: normalizeExternalWebUrl(details.communicationLink),
  };
}
