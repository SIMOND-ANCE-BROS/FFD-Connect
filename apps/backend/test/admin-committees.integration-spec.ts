/**
 * Federal committees (#649) on a real database: hierarchy, clubs moved from
 * one committee to another, deletion rules, audit rows, concurrent changes.
 */
import { randomUUID } from "crypto";
import { ConflictException, NotFoundException } from "@nestjs/common";
import { TestingModule } from "@nestjs/testing";
import { UserRole } from "@prisma/client";
import { AdminClubsQueryService } from "../src/admin/admin-clubs.query-service";
import { AdminCommitteesService } from "../src/admin/admin-committees.service";
import { PrismaService } from "../src/prisma/prisma.service";
import { buildServiceModule } from "./integration-app.builder";

describe("Admin committees (#649, integration, real DB)", () => {
  const tag = `it${randomUUID().slice(0, 8)}`;
  let moduleRef: TestingModule;
  let prisma: PrismaService;
  let admin: AdminCommitteesService;
  let actorId: string;
  let regionId: string;
  let clubIds: string[];

  const add = async (name: string, parentId?: string) => {
    const { committees } = await admin.create(actorId, {
      name: `${tag} ${name}`,
      parentId,
    });
    const created = committees.find((c) => c.name === `${tag} ${name}`);
    if (!created) throw new Error("Committee not found");
    return created.id;
  };
  const committee = async (id: string) =>
    (await admin.list()).committees.find((c) => c.id === id);

  beforeAll(async () => {
    const built = await buildServiceModule();
    moduleRef = built.module;
    prisma = built.prisma;
    admin = moduleRef.get(AdminCommitteesService);
    const user = await prisma.user.create({
      data: {
        email: `${tag}@test.local`,
        password: "x",
        firstName: "Test",
        lastName: "Test",
        role: UserRole.ADMIN,
      },
    });
    actorId = user.id;
  });

  beforeEach(async () => {
    regionId = await add("Région");
    clubIds = [];
    for (const n of ["A", "B"]) {
      const club = await prisma.club.create({ data: { name: `${tag} ${n}` } });
      clubIds.push(club.id);
    }
  });

  afterEach(async () => {
    const mine = { name: { startsWith: tag } };
    await prisma.club.deleteMany({ where: mine });
    await prisma.committee.deleteMany({
      where: { ...mine, parentId: { not: null } },
    });
    await prisma.committee.deleteMany({ where: mine });
    await prisma.adminAuditLog.deleteMany({ where: { actorId } });
  });

  afterAll(async () => {
    await prisma.user.deleteMany({ where: { id: actorId } });
    await moduleRef.close();
  });

  it("attaches, moves and detaches clubs, one audit row each time", async () => {
    const departmentId = await add("Département", regionId);
    await prisma.adminAuditLog.deleteMany({ where: { actorId } });

    await admin.setClubs(actorId, regionId, clubIds);
    expect((await committee(regionId))?.clubCount).toBe(2);

    await admin.setClubs(actorId, departmentId, [clubIds[0]]);
    expect((await committee(regionId))?.clubCount).toBe(1);
    const club = await moduleRef.get(AdminClubsQueryService).detail(clubIds[0]);
    expect(club.committee).toEqual({
      id: departmentId,
      name: `${tag} Département`,
    });

    await admin.setClubs(actorId, regionId, []);
    // Same list again: nothing written, nothing logged.
    await admin.setClubs(actorId, regionId, []);
    const rows = await prisma.adminAuditLog.findMany({
      where: { actorId },
      orderBy: { createdAt: "asc" },
      select: { action: true, after: true },
    });
    expect(rows.map((r) => r.after)).toEqual([
      {
        committeeName: `${tag} Région`,
        clubsAdded: [`${tag} A`, `${tag} B`],
        clubsRemoved: [],
      },
      {
        committeeName: `${tag} Département`,
        clubsAdded: [`${tag} A`],
        clubsRemoved: [],
      },
      {
        committeeName: `${tag} Région`,
        clubsAdded: [],
        clubsRemoved: [`${tag} B`],
      },
    ]);
  });

  it("changes nothing when one of the clubs does not exist", async () => {
    await expect(
      admin.setClubs(actorId, regionId, [clubIds[0], randomUUID()]),
    ).rejects.toThrow(NotFoundException);
    expect((await committee(regionId))?.clubCount).toBe(0);
  });

  it("deletes a committee only once it is empty", async () => {
    const departmentId = await add("Département", regionId);
    await admin.setClubs(actorId, departmentId, [clubIds[0]]);
    await expect(admin.delete(actorId, regionId)).rejects.toThrow(
      ConflictException,
    );
    await expect(admin.delete(actorId, departmentId)).rejects.toThrow(
      ConflictException,
    );
    await admin.setClubs(actorId, departmentId, []);
    await admin.delete(actorId, departmentId);
    await admin.delete(actorId, regionId);
    expect(await committee(regionId)).toBeUndefined();
  });

  it("links a competition to its committee, which can no longer be deleted", async () => {
    const { id } = await prisma.competition.create({
      data: { title: tag, date: new Date(), location: "Rennes" },
      select: { id: true },
    });
    try {
      await admin.setCompetitionCommittee(actorId, id, regionId);
      expect(await admin.competitionCommittee(id)).toEqual({
        committeeId: regionId,
      });
      expect((await committee(regionId))?.competitionCount).toBe(1);
      await expect(admin.delete(actorId, regionId)).rejects.toThrow(
        ConflictException,
      );
    } finally {
      await prisma.competition.delete({ where: { id } });
    }
  });

  it("keeps one level when two committees are nested into each other at once", async () => {
    const otherId = await add("Autre");
    const results = await Promise.allSettled([
      admin.update(actorId, regionId, { parentId: otherId }),
      admin.update(actorId, otherId, { parentId: regionId }),
    ]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
  });

  it("creates a name once when two admins send it together", async () => {
    const results = await Promise.allSettled([add("Double"), add("Double")]);
    const refused = results.filter((r) => r.status === "rejected");
    expect(refused).toHaveLength(1);
    expect(refused[0].reason).toBeInstanceOf(ConflictException);
  });
});
