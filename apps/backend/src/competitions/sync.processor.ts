import type { WorkshopSyncReport } from "./workshops/workshop-sync.service";
import { Processor, WorkerHost } from "@nestjs/bullmq";
import { Logger } from "@nestjs/common";
import { Job } from "bullmq";
import {
  FEDERATION_CHANGE_JOB,
  FederationChangeDto,
} from "./federation-link/federation-change";
import { FederationChangeService } from "./federation-link/federation-change.service";
import { CompetitionSyncService } from "./services/competition-sync.service";
import { FFD_SYNC_QUEUE } from "./sync-queue.config";

export interface SyncResult {
  synced: number;
  failed: number;
  /** Null when the other federal events could not be read (#1344). */
  workshops?: WorkshopSyncReport | null;
}

@Processor(FFD_SYNC_QUEUE)
export class SyncProcessor extends WorkerHost {
  private readonly logger = new Logger(SyncProcessor.name);

  constructor(
    private readonly syncService: CompetitionSyncService,
    private readonly changes: FederationChangeService,
  ) {
    super();
  }

  async process(job: Job): Promise<SyncResult> {
    if (job.name === FEDERATION_CHANGE_JOB) {
      await this.changes.follow(job.data as FederationChangeDto);
      return { synced: 1, failed: 0 };
    }
    this.logger.log(`Starting FFD sync job ${job.id ?? ""}`);
    return this.syncService.syncFFDCompetitions();
  }
}
