/**
 * Backfill of `Event.disciplineId` by migration
 * `20261223150000_event_discipline` (#1024, ADR-0026 step 3), on a real
 * database. The migration already ran in the global setup, before these
 * events existed, so the test replays its backfill statement — read from the
 * migration file itself — and checks that it maps each category like
 * eventDisciplineCode(), and never overwrites a discipline.
 */
import { readFileSync } from "fs";
import { join } from "path";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "@prisma/client";
import { Pool } from "pg";
import { eventDisciplineCode } from "../src/disciplines/event-disciplines";

const MIGRATION = join(
  __dirname,
  "../prisma/schema/migrations/20261223150000_event_discipline/migration.sql",
);

function backfillStatement(): string {
  const sql = readFileSync(MIGRATION, "utf8");
  const start = sql.indexOf('UPDATE "Event" e');
  if (start < 0) throw new Error("Backfill statement not found");
  return sql.slice(start);
}

describe("Event.disciplineId backfill (#1024, integration, real DB)", () => {
  let pool: Pool;
  let prisma: PrismaClient;
  let competitionId: string;

  const expected: [category: string, code: string | null][] = [
    ["Latin", "LATIN"],
    ["latine", "LATIN"],
    [" LATINES ", "LATIN"],
    ["Standard", "STANDARD"],
    ["Standards", "STANDARD"],
    ["Ten Dance", "TEN_DANCE"],
    ["ten  dances", "TEN_DANCE"],
    ["10 danses", "TEN_DANCE"],
    ["Dix danses", "TEN_DANCE"],
    ["Solo Team", null],
    ["Adulte", null],
    ["", null],
  ];

  const codeOf = async (id: string) =>
    (
      await prisma.event.findUniqueOrThrow({
        where: { id },
        select: { discipline: { select: { code: true } } },
      })
    ).discipline?.code ?? null;

  beforeAll(async () => {
    pool = new Pool({ connectionString: process.env.DATABASE_URL });
    prisma = new PrismaClient({ adapter: new PrismaPg(pool) });
    const competition = await prisma.competition.create({
      data: {
        title: "Event discipline backfill",
        date: new Date("2027-01-10T09:00:00Z"),
        location: "Test",
      },
      select: { id: true },
    });
    competitionId = competition.id;
  });

  afterAll(async () => {
    await prisma.event.deleteMany({ where: { competitionId } });
    await prisma.competition.delete({ where: { id: competitionId } });
    await prisma.$disconnect();
    await pool.end();
  });

  it("maps the category like the server, idempotently", async () => {
    const ids: string[] = [];
    for (const [category] of expected) {
      const event = await prisma.event.create({
        data: { competitionId, category, ageGroup: "Adulte" },
        select: { id: true },
      });
      ids.push(event.id);
    }

    await prisma.$executeRawUnsafe(backfillStatement());

    for (const [i, [category, code]] of expected.entries()) {
      expect([category, await codeOf(ids[i])]).toEqual([category, code]);
      expect(eventDisciplineCode(category)).toBe(code);
    }

    // A discipline already set is never overwritten.
    await prisma.event.update({
      where: { id: ids[0] },
      data: { category: "Standard" },
      select: { id: true },
    });
    expect(await prisma.$executeRawUnsafe(backfillStatement())).toBe(0);
    expect(await codeOf(ids[0])).toBe("LATIN");
  });
});
