import { InjectQueue } from "@nestjs/bullmq";
import { Body, Controller, HttpCode, Post, UseGuards } from "@nestjs/common";
import { ApiExcludeController } from "@nestjs/swagger";
import { Queue } from "bullmq";
import { FFD_SYNC_QUEUE } from "../sync-queue.config";
import {
  FEDERATION_CHANGE_JOB,
  FederationChangesDto,
} from "./federation-change";
import { FederationLinkGuard } from "./federation-link.guard";

/** Leaves the registration that caused the notice the time to be saved. */
const CHANGE_DELAY_MS = 1_500;

/**
 * The linked extranet says what has changed; the app then reads it. No data
 * comes in here, and nothing polls: the server sleeps when nobody uses it.
 */
@ApiExcludeController()
@Controller("federation")
@UseGuards(FederationLinkGuard)
export class FederationLinkController {
  constructor(@InjectQueue(FFD_SYNC_QUEUE) private readonly queue: Queue) {}

  @Post("changes")
  @HttpCode(202)
  async receive(@Body() body: FederationChangesDto): Promise<{ jobs: number }> {
    const jobs = body.changed.map(({ competition, what }) => ({
      name: FEDERATION_CHANGE_JOB,
      data: { competition, what },
      opts: { delay: CHANGE_DELAY_MS },
    }));
    await this.queue.addBulk(jobs);
    return { jobs: jobs.length };
  }
}
