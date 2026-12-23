/**
 * Discipline of a competition event (ADR-0026 §5, step 3 — #1024).
 *
 * `Event.category` stays the source of truth; every write of an event also
 * sets `Event.disciplineId`, through {@link eventDisciplineIds}. The backfill
 * of migration `20261223150000_event_discipline` applies the same mapping in
 * SQL; `test/event-discipline-backfill.integration-spec.ts` checks that both
 * agree.
 */
import type { Prisma } from "@prisma/client";
import {
  normalizeDiscipline,
  type Discipline,
} from "../common/competition-level";
import { disciplineCodeSelect } from "../utils/prisma-selects";
import type { SportDanceDisciplineCode } from "./user-disciplines.sync";

const CODE_BY_DISCIPLINE: Record<Discipline, SportDanceDisciplineCode> = {
  Latin: "LATIN",
  Standard: "STANDARD",
  "Ten Dance": "TEN_DANCE",
};

/** Catalog code of an event category; null when unknown (« Solo Team »). */
export function eventDisciplineCode(
  category: string | null | undefined,
): SportDanceDisciplineCode | null {
  const discipline = normalizeDiscipline(category);
  return discipline ? CODE_BY_DISCIPLINE[discipline] : null;
}

type DisciplineReader = Pick<Prisma.TransactionClient, "discipline">;

/**
 * Reads the disciplines of these event categories, and returns the lookup
 * category -> `disciplineId`. Null when the category names no discipline or
 * its code is missing from the catalog (the migration inserts all three): an
 * event is never refused for it.
 */
export async function eventDisciplineIds(
  db: DisciplineReader,
  categories: readonly string[],
): Promise<(category: string) => string | null> {
  const codes = [
    ...new Set(categories.flatMap((c) => eventDisciplineCode(c) ?? [])),
  ];
  if (codes.length === 0) return () => null;
  const rows = await db.discipline.findMany({
    where: { code: { in: codes } },
    select: disciplineCodeSelect,
    take: codes.length,
  });
  const idByCode = new Map<string, string>(
    rows.map((row) => [row.code, row.id]),
  );
  return (category) => {
    const code = eventDisciplineCode(category);
    return (code && idByCode.get(code)) ?? null;
  };
}

/** The events with the `disciplineId` of their category, in the same order. */
export async function withDisciplineIds<T extends { category: string }>(
  db: DisciplineReader,
  events: readonly T[],
): Promise<(T & { disciplineId: string | null })[]> {
  const disciplineIdOf = await eventDisciplineIds(
    db,
    events.map((event) => event.category),
  );
  return events.map((event) => ({
    ...event,
    disciplineId: disciplineIdOf(event.category),
  }));
}
