/**
 * Resync of `UserDiscipline` by migration
 * `20261225140000_user_discipline_resync` (#1024, ADR-0026 step 3), on a real
 * database. The migration already ran in the global setup, before these users
 * existed, so the test replays its statement — read from the migration file
 * itself — and checks that, whatever the rows were, each dancer ends with
 * exactly the rows deriveUserDisciplines() computes from the legacy columns.
 */
import { readFileSync } from "fs";
import { join } from "path";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "@prisma/client";
import { Pool } from "pg";
import {
  deriveUserDisciplines,
  type LegacyDisciplineProfile,
} from "../src/disciplines/user-disciplines.sync";

const MIGRATION = join(
  __dirname,
  "../prisma/schema/migrations/20261225140000_user_discipline_resync/migration.sql",
);

/** The statement of the migration (from its CTE to the end). */
function resyncStatement(): string {
  const sql = readFileSync(MIGRATION, "utf8");
  const start = sql.indexOf("WITH raw AS");
  if (start < 0) throw new Error("Resync statement not found");
  return sql.slice(start);
}

describe("UserDiscipline resync (#1024, integration, real DB)", () => {
  const suffix = `ud-resync-${Date.now()}`;
  let pool: Pool;
  let prisma: PrismaClient;

  const profiles: LegacyDisciplineProfile[] = [
    { category: "Latin" },
    { category: "Standard", competitionLevelStandard: "Avancé" },
    { category: " latines ", passportLevelLatin: "VERT" },
    { category: "STANDARDS", competitionLevelLatin: "International" },
    {
      category: "Ten Dance",
      passportLevelLatin: "BLEU",
      passportLevelStandard: "VIOLET",
      competitionLevelLatin: "Avancé",
      competitionLevelStandard: "Débutant",
    },
    { category: "10 danses" },
    { category: "dix  danses" },
    { category: "ten dances" },
    { category: "Adulte" },
    { category: "", competitionLevelLatin: "   " },
    { category: null, passportLevelStandard: "JAUNE" },
    { category: null },
    // Deprecated single level only (#239 read fallback).
    { category: "Latin", competitionLevel: "Avancé" },
    { category: "Standards", competitionLevel: "Débutant" },
    { category: "10 danses", competitionLevel: " International " },
    { category: null, competitionLevel: "Intermédiaire" },
    { category: "Latin", competitionLevel: "Expert" },
    // A valid per-discipline level wins; an invalid one does not.
    {
      category: "Ten Dance",
      competitionLevel: "Avancé",
      competitionLevelStandard: "Débutant",
    },
    {
      category: "Latin",
      competitionLevel: "Avancé",
      competitionLevelLatin: "x",
    },
    // Spellings normalizeDiscipline() knows and the first backfill did not.
    { category: "Ten-Dance" },
    { category: "TEN_DANCE" },
    { category: "Latins" },
    { category: "10 danse" },
  ];

  const rowsOf = async (userId: string) =>
    (
      await prisma.userDiscipline.findMany({
        where: { userId },
        select: {
          passportLevel: true,
          competitionLevel: true,
          primary: true,
          discipline: { select: { code: true } },
        },
        orderBy: { discipline: { position: "asc" } },
        take: 10,
      })
    ).map(({ discipline, ...levels }) => ({
      code: discipline.code,
      ...levels,
    }));

  beforeAll(() => {
    pool = new Pool({ connectionString: process.env.DATABASE_URL });
    prisma = new PrismaClient({ adapter: new PrismaPg(pool) });
  });

  afterAll(async () => {
    await prisma.user.deleteMany({
      where: { email: { endsWith: `-${suffix}@example.test` } },
    });
    await prisma.$disconnect();
    await pool.end();
  });

  const createUser = async (key: string, profile: LegacyDisciplineProfile) =>
    (
      await prisma.user.create({
        data: {
          email: `${key}-${suffix}@example.test`,
          password: "x",
          firstName: "Test",
          lastName: key,
          ...profile,
        },
        select: { id: true },
      })
    ).id;

  it("creates the missing rows like the dual write", async () => {
    const ids: string[] = [];
    for (const [i, profile] of profiles.entries()) {
      ids.push(await createUser(`u${i}`, profile));
    }

    await prisma.$executeRawUnsafe(resyncStatement());

    for (const [i, id] of ids.entries()) {
      expect([profiles[i], await rowsOf(id)]).toEqual([
        profiles[i],
        deriveUserDisciplines(profiles[i]),
      ]);
    }
  });

  it("corrects a stale row, removes an extra one, and writes nothing twice", async () => {
    const profile: LegacyDisciplineProfile = {
      category: "Latin",
      passportLevelLatin: "BLEU",
      competitionLevelLatin: "Avancé",
    };
    const id = await createUser("stale", profile);
    const idOf = async (code: string) =>
      (
        await prisma.discipline.findUniqueOrThrow({
          where: { code },
          select: { id: true },
        })
      ).id;
    await prisma.userDiscipline.createMany({
      data: [
        {
          userId: id,
          disciplineId: await idOf("LATIN"),
          competitionLevel: "Débutant",
        },
        {
          userId: id,
          disciplineId: await idOf("TEN_DANCE"),
          primary: true,
        },
      ],
    });

    await prisma.$executeRawUnsafe(resyncStatement());

    expect(await rowsOf(id)).toEqual([
      {
        code: "LATIN",
        passportLevel: "BLEU",
        competitionLevel: "Avancé",
        primary: true,
      },
    ]);
    expect(await prisma.$executeRawUnsafe(resyncStatement())).toBe(0);
  });

  it("never touches a discipline of another domain", async () => {
    const id = await createUser("other", { category: "Latin" });
    const domain = await prisma.danceDomain.create({
      data: {
        code: `TEST_${suffix}`,
        label: "Test",
        position: 99,
        disciplines: {
          create: { code: `TEST_${suffix}`, label: "Test", position: 1 },
        },
      },
      select: { id: true, disciplines: { select: { id: true } } },
    });
    const disciplineId = domain.disciplines[0].id;
    try {
      await prisma.userDiscipline.create({
        data: { userId: id, disciplineId, primary: true },
        select: { id: true },
      });

      await prisma.$executeRawUnsafe(resyncStatement());

      expect((await rowsOf(id)).map((row) => row.code).sort()).toEqual([
        "LATIN",
        `TEST_${suffix}`,
      ]);
    } finally {
      await prisma.userDiscipline.deleteMany({ where: { disciplineId } });
      await prisma.discipline.delete({ where: { id: disciplineId } });
      await prisma.danceDomain.delete({ where: { id: domain.id } });
    }
  });
});
