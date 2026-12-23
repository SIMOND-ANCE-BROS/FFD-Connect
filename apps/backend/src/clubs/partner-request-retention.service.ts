import { Injectable } from "@nestjs/common";
import { PartnerRequestStatus, Prisma } from "@prisma/client";
import { DAY_MS } from "../common/retention/configured-days";
import { PrismaService } from "../prisma/prisma.service";
import { idOnlySelect } from "../utils/prisma-selects";

/**
 * Retention of the couple requests (`PartnerRequest`, #1135), owner's decision
 * announced in the privacy policy (§5):
 *
 * - a closed request (accepted, declined, rejected, cancelled) is deleted
 *   **30 days** after it was closed. Never shorten this below
 *   PARTNER_REQUEST_COOLDOWN_DAYS: the cooldown after a refusal is read from
 *   these rows;
 * - an open request is deleted **90 days** after its last change of state,
 *   whether the partner or the club has not answered. This also ends a request
 *   no club sees any more because the requester left it. The rule is the same
 *   whether the number designates an account or not, so that a deletion tells
 *   the requester nothing.
 *
 * The couple created by an accepted request is a `Partnership` of its own: it
 * is not touched.
 *
 * Run by the hourly SessionCleanupService pass (in-process cron + boot): it
 * never wakes the scale-to-zero app, and each pass is bounded.
 */
export const CLOSED_PARTNER_REQUEST_RETENTION_DAYS = 30;
export const OPEN_PARTNER_REQUEST_RETENTION_DAYS = 90;

/** Rows deleted per batch, and batches per pass. */
export const PARTNER_REQUEST_PURGE_BATCH = 1000;
export const PARTNER_REQUEST_MAX_BATCHES_PER_PASS = 10;

const OPEN_STATUSES = [
  PartnerRequestStatus.PENDING_PARTNER,
  PartnerRequestStatus.PENDING_CLUB,
];

/** Requests past their retention at `now`. */
const expiredWhere = (now: Date): Prisma.PartnerRequestWhereInput => {
  const daysBefore = (days: number) => new Date(now.getTime() - days * DAY_MS);
  return {
    OR: [
      {
        status: { notIn: OPEN_STATUSES },
        updatedAt: { lt: daysBefore(CLOSED_PARTNER_REQUEST_RETENTION_DAYS) },
      },
      {
        status: { in: OPEN_STATUSES },
        updatedAt: { lt: daysBefore(OPEN_PARTNER_REQUEST_RETENTION_DAYS) },
      },
    ],
  };
};

@Injectable()
export class PartnerRequestRetentionService {
  constructor(private readonly prisma: PrismaService) {}

  /** Deletes the requests past their retention; returns how many. */
  async purge(now: Date = new Date()): Promise<number> {
    const where = expiredWhere(now);
    let deleted = 0;
    for (let i = 0; i < PARTNER_REQUEST_MAX_BATCHES_PER_PASS; i++) {
      const rows = await this.prisma.partnerRequest.findMany({
        where,
        orderBy: { updatedAt: "asc" },
        select: idOnlySelect,
        take: PARTNER_REQUEST_PURGE_BATCH,
      });
      if (rows.length === 0) break;
      // The condition again: a request answered since the read is kept.
      const { count } = await this.prisma.partnerRequest.deleteMany({
        where: { id: { in: rows.map((row) => row.id) }, ...where },
      });
      deleted += count;
      if (rows.length < PARTNER_REQUEST_PURGE_BATCH) break;
    }
    return deleted;
  }
}
