import type { Prisma } from "@prisma/client";

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * A workshop is over a day after its last date: the calendar often gives a
 * day without a time, and it must stay listed on that day.
 */
const cutoff = () => new Date(Date.now() - DAY_MS);

export function isOver(startsAt: string, endsAt?: string): boolean {
  return new Date(endsAt ?? startsAt) < cutoff();
}

export function notOver(): Prisma.WorkshopWhereInput {
  const since = cutoff();
  return {
    OR: [
      { endsAt: { gte: since } },
      { endsAt: null, startsAt: { gte: since } },
    ],
  };
}
