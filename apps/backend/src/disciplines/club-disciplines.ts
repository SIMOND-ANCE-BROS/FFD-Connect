import type { DanceCapability } from "@ffd-connect/shared";
import { BadRequestException, NotFoundException } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import {
  clubDisciplineSelect,
  disciplineCodeSelect,
  idOnlySelect,
} from "../utils/prisma-selects";
import { knownCapabilities } from "./dance-capabilities";

/** Upper bound of the disciplines of one club (the catalog holds ~35). */
export const CLUB_DISCIPLINES_MAX = 100;

/**
 * Domain of a club that has declared nothing (#1025): the app only covered
 * sport dance before ADR-0026, so such a club keeps its current screens.
 */
export const DEFAULT_CLUB_DOMAIN_CODE = "LATINES_STANDARDS";

export interface ClubDisciplines {
  disciplines: { code: string; label: string; domainCode: string }[];
  capabilities: DanceCapability[];
  declared: boolean;
}

/** Domain order, then discipline order: the order of `GET /disciplines`. */
const CATALOG_ORDER: Prisma.DisciplineOrderByWithRelationInput[] = [
  { domain: { position: "asc" } },
  { position: "asc" },
  { code: "asc" },
];

/** Active disciplines of the default domain. */
function findDefaultDisciplines(db: Prisma.TransactionClient) {
  return db.discipline.findMany({
    where: { active: true, domain: { code: DEFAULT_CLUB_DOMAIN_CODE } },
    select: clubDisciplineSelect,
    orderBy: CATALOG_ORDER,
    take: CLUB_DISCIPLINES_MAX,
  });
}

/** Capabilities of an account that declared nothing (#1026). */
export async function readDefaultCapabilities(
  db: Prisma.TransactionClient,
): Promise<DanceCapability[]> {
  const rows = await findDefaultDisciplines(db);
  return knownCapabilities(rows.flatMap((row) => row.domain.capabilities));
}

/**
 * Disciplines of a club and the union of their domains' capabilities. A club
 * without rows gets the active disciplines of the default domain.
 */
export async function readClubDisciplines(
  db: Prisma.TransactionClient,
  clubId: string,
): Promise<ClubDisciplines> {
  const own = await db.discipline.findMany({
    where: { clubs: { some: { clubId } } },
    select: clubDisciplineSelect,
    orderBy: CATALOG_ORDER,
    take: CLUB_DISCIPLINES_MAX,
  });
  const declared = own.length > 0;
  const rows = declared ? own : await findDefaultDisciplines(db);
  return {
    disciplines: rows.map((row) => ({
      code: row.code,
      label: row.label,
      domainCode: row.domain.code,
    })),
    capabilities: knownCapabilities(
      rows.flatMap((row) => row.domain.capabilities),
    ),
    declared,
  };
}

/**
 * Replaces the disciplines of a club, inside the caller's transaction.
 * Only active disciplines can be added; one that became inactive can be kept
 * by a club that already had it.
 * @returns the codes stored before and after, sorted.
 */
export async function replaceClubDisciplines(
  tx: Prisma.TransactionClient,
  clubId: string,
  codes: readonly string[],
): Promise<{ before: string[]; after: string[] }> {
  // Two concurrent saves must not end up as the union of both lists.
  await tx.$queryRaw(
    Prisma.sql`SELECT id FROM "Club" WHERE id = ${clubId} FOR NO KEY UPDATE`,
  );
  const club = await tx.club.findUnique({
    where: { id: clubId },
    select: idOnlySelect,
  });
  if (!club) throw new NotFoundException("Club introuvable");

  const wanted = [...new Set(codes)].sort();
  const current = await tx.discipline.findMany({
    where: { clubs: { some: { clubId } } },
    select: disciplineCodeSelect,
    take: CLUB_DISCIPLINES_MAX,
  });
  const allowed = await tx.discipline.findMany({
    where: {
      code: { in: wanted },
      OR: [{ active: true }, { clubs: { some: { clubId } } }],
    },
    select: disciplineCodeSelect,
    take: CLUB_DISCIPLINES_MAX,
  });
  const known = new Set(allowed.map((d) => d.code));
  const unknown = wanted.filter((code) => !known.has(code));
  if (unknown.length > 0) {
    throw new BadRequestException(
      `Discipline inconnue ou inactive : ${unknown.join(", ")}`,
    );
  }

  await tx.clubDiscipline.deleteMany({
    where: { clubId, disciplineId: { notIn: allowed.map((d) => d.id) } },
  });
  await tx.clubDiscipline.createMany({
    data: allowed.map((d) => ({ clubId, disciplineId: d.id })),
    skipDuplicates: true,
  });
  return { before: current.map((d) => d.code).sort(), after: wanted };
}
