import type { DanceTempo } from "@ffd-connect/shared";
import { Prisma } from "@prisma/client";
import { DANCES_MAX, danceTempoSelect } from "../utils/prisma-selects";

/**
 * Every dance of the catalog with its tempo rules (#1028). Dances of an
 * inactive discipline are kept: their tracks still have a tempo.
 */
export function readDances(
  db: Pick<Prisma.TransactionClient, "dance">,
): Promise<DanceTempo[]> {
  return db.dance.findMany({
    select: danceTempoSelect,
    orderBy: { code: "asc" },
    take: DANCES_MAX,
  });
}
