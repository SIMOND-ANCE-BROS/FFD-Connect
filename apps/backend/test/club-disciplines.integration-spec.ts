/**
 * Disciplines of a club (#1025, ADR-0026 step 4) on a real database: the
 * migration's backfill, the default of a club without rows, the club's and
 * the back-office's choice, and the audit entry.
 */
import { randomUUID } from "crypto";
import { readFileSync } from "fs";
import { join } from "path";
import { BadRequestException } from "@nestjs/common";
import { TestingModule } from "@nestjs/testing";
import { UserRole } from "@prisma/client";
import { AdminClubDisciplinesService } from "../src/admin/admin-club-disciplines.service";
import { ClubDisciplinesQueryService } from "../src/clubs/club-disciplines.query-service";
import { ClubDisciplinesService } from "../src/clubs/club-disciplines.service";
import { MyCapabilitiesQueryService } from "../src/disciplines/my-capabilities.query-service";
import { PrismaService } from "../src/prisma/prisma.service";
import { buildServiceModule } from "./integration-app.builder";

const MIGRATION = join(
  __dirname,
  "../prisma/schema/migrations/20261223100000_club_disciplines/migration.sql",
);

function backfillStatement(): string {
  const sql = readFileSync(MIGRATION, "utf8");
  const start = sql.indexOf('INSERT INTO "ClubDiscipline"');
  if (start < 0) throw new Error("Backfill statement not found");
  return sql.slice(start);
}

describe("Club disciplines (#1025, integration, real DB)", () => {
  const suffix = randomUUID();
  let moduleRef: TestingModule;
  let prisma: PrismaService;
  let admin: AdminClubDisciplinesService;
  let clubWrite: ClubDisciplinesService;
  let clubRead: ClubDisciplinesQueryService;
  let clubId: string;
  let accountId: string;
  let memberId: string;

  const storedCodes = async () =>
    (
      await prisma.discipline.findMany({
        where: { clubs: { some: { clubId } } },
        select: { code: true },
        orderBy: { position: "asc" },
      })
    ).map((d) => d.code);

  beforeAll(async () => {
    const built = await buildServiceModule();
    moduleRef = built.module;
    prisma = built.prisma;
    admin = moduleRef.get(AdminClubDisciplinesService);
    clubWrite = moduleRef.get(ClubDisciplinesService);
    clubRead = moduleRef.get(ClubDisciplinesQueryService);
  });

  beforeEach(async () => {
    const name = `Club ${randomUUID()}`;
    clubId = (await prisma.club.create({ data: { name } })).id;
    const user = (role: UserRole) =>
      prisma.user.create({
        data: {
          email: `${randomUUID()}-${suffix}@test.local`,
          password: "x",
          firstName: "Test",
          lastName: "Test",
          role,
          clubId,
          clubName: name,
        },
      });
    accountId = (await user(UserRole.CLUB)).id;
    memberId = (await user(UserRole.LICENSEE)).id;
  });

  afterEach(async () => {
    await prisma.adminAuditLog.deleteMany({ where: { targetId: clubId } });
    await prisma.user.deleteMany({ where: { clubId } });
    // Its ClubDiscipline rows go with it.
    await prisma.club.delete({ where: { id: clubId } });
    expect(await prisma.clubDiscipline.count({ where: { clubId } })).toBe(0);
  });

  afterAll(async () => {
    await moduleRef.close();
  });

  it("backfills an existing club with sport dance, idempotently", async () => {
    await prisma.$executeRawUnsafe(backfillStatement());
    expect(await storedCodes()).toEqual(["LATIN", "STANDARD", "TEN_DANCE"]);
    await prisma.$executeRawUnsafe(backfillStatement());
    expect(await storedCodes()).toHaveLength(3);
  });

  it("serves sport dance by default, then the club's own choice, to its members", async () => {
    const byDefault = await clubRead.getMyClubDisciplines(memberId);
    expect(byDefault.declared).toBe(false);
    expect(byDefault.disciplines.map((d) => d.code)).toEqual([
      "LATIN",
      "STANDARD",
      "TEN_DANCE",
    ]);
    expect(byDefault.capabilities).toContain("PASSPORT");

    await clubWrite.setMyClubDisciplines(accountId, ["STANDARD"]);
    const chosen = await clubRead.getMyClubDisciplines(memberId);
    expect(chosen.declared).toBe(true);
    expect(chosen.disciplines.map((d) => d.code)).toEqual(["STANDARD"]);
  });

  it("gives a member the capabilities of the club's choice (#1026)", async () => {
    const mine = moduleRef.get(MyCapabilitiesQueryService);
    expect(await mine.getMyCapabilities(memberId)).toContain("PASSPORT");

    const code = `IT_ROCK_${suffix}`;
    const domain = await prisma.danceDomain.create({
      data: {
        code,
        label: "Rock",
        position: 99,
        capabilities: ["COUPLE"],
        disciplines: { create: { code, label: "Rock", position: 1 } },
      },
    });
    try {
      await clubWrite.setMyClubDisciplines(accountId, [code]);
      expect(await mine.getMyCapabilities(memberId)).toEqual(["COUPLE"]);
      expect(await mine.getMyCapabilities(accountId)).toEqual(["COUPLE"]);
    } finally {
      await prisma.clubDiscipline.deleteMany({ where: { clubId } });
      await prisma.discipline.deleteMany({ where: { code } });
      await prisma.danceDomain.delete({ where: { id: domain.id } });
    }
  });

  it("refuses a licensee and an unknown discipline, keeping the list", async () => {
    await clubWrite.setMyClubDisciplines(accountId, ["LATIN"]);
    await expect(
      clubWrite.setMyClubDisciplines(memberId, ["STANDARD"]),
    ).rejects.toThrow(BadRequestException);
    await expect(
      clubWrite.setMyClubDisciplines(accountId, ["NOPE"]),
    ).rejects.toThrow(BadRequestException);
    expect(await storedCodes()).toEqual(["LATIN"]);
  });

  it("audits a back-office change once, and not an identical save", async () => {
    await admin.set(accountId, clubId, ["LATIN", "STANDARD"]);
    await admin.set(accountId, clubId, ["STANDARD", "LATIN"]);
    const logs = await prisma.adminAuditLog.findMany({
      where: { targetId: clubId },
    });
    expect(logs).toHaveLength(1);
    expect(logs[0]).toMatchObject({
      action: "CLUB_UPDATE",
      before: { disciplines: [] },
      after: { disciplines: ["LATIN", "STANDARD"] },
    });
    expect((await admin.get(clubId)).declared).toBe(true);
  });

  it("keeps one of the two lists when two saves run at once", async () => {
    await Promise.all([
      admin.set(accountId, clubId, ["LATIN"]),
      admin.set(accountId, clubId, ["STANDARD"]),
    ]);
    expect(await storedCodes()).toHaveLength(1);
  });
});
