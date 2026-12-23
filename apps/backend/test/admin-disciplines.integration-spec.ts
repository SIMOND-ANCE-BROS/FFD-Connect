/**
 * Back-office management of the discipline catalog (#1027) on a real
 * database: what the public catalog and the clubs see, the audit rows, and
 * concurrent changes.
 */
import { randomUUID } from "crypto";
import { ConflictException } from "@nestjs/common";
import { TestingModule } from "@nestjs/testing";
import { UserRole } from "@prisma/client";
import { AdminDisciplinesService } from "../src/admin/admin-disciplines.service";
import { DisciplineCatalogQueryService } from "../src/disciplines/discipline-catalog.query-service";
import { PrismaService } from "../src/prisma/prisma.service";
import { buildServiceModule } from "./integration-app.builder";

describe("Admin discipline catalog (#1027, integration, real DB)", () => {
  const tag = `it${randomUUID().slice(0, 8)}`;
  let moduleRef: TestingModule;
  let prisma: PrismaService;
  let admin: AdminDisciplinesService;
  let catalog: DisciplineCatalogQueryService;
  let actorId: string;
  let domainId: string;

  const mine = async () => {
    const { domains } = await admin.getCatalog();
    const domain = domains.find((d) => d.id === domainId);
    if (!domain) throw new Error("Domain not found");
    return domain;
  };
  const add = async (label: string, aliases: string[] = []) => {
    await admin.createDiscipline(actorId, { domainId, label, aliases });
    const created = (await mine()).disciplines.find((d) => d.label === label);
    if (!created) throw new Error("Discipline not found");
    return created.id;
  };

  beforeAll(async () => {
    const built = await buildServiceModule();
    moduleRef = built.module;
    prisma = built.prisma;
    admin = moduleRef.get(AdminDisciplinesService);
    catalog = moduleRef.get(DisciplineCatalogQueryService);
    actorId = (
      await prisma.user.create({
        data: {
          email: `${tag}@test.local`,
          password: "x",
          firstName: "Test",
          lastName: "Test",
          role: UserRole.ADMIN,
        },
      })
    ).id;
  });

  beforeEach(async () => {
    const label = `${tag} domaine`;
    const { domains } = await admin.createDomain(actorId, {
      label,
      capabilities: ["COUPLE"],
    });
    domainId = domains.find((d) => d.label === label)?.id ?? "";
  });

  afterEach(async () => {
    await prisma.clubDiscipline.deleteMany({
      where: { discipline: { domainId } },
    });
    await prisma.discipline.deleteMany({ where: { domainId } });
    await prisma.danceDomain.deleteMany({ where: { id: domainId } });
    await prisma.adminAuditLog.deleteMany({ where: { actorId } });
  });

  afterAll(async () => {
    await prisma.club.deleteMany({ where: { name: { startsWith: tag } } });
    await prisma.user.delete({ where: { id: actorId } });
    await moduleRef.close();
  });

  it("publishes an added discipline, and withdraws a deactivated one", async () => {
    const published = async () =>
      (await catalog.getCatalog()).domains
        .find((d) => d.label === `${tag} domaine`)
        ?.disciplines.map((d) => d.label);
    const id = await add(`${tag} swing`);
    expect(await published()).toEqual([`${tag} swing`]);
    await admin.updateDiscipline(actorId, id, { active: false });
    expect(await published()).toEqual([]);
    expect((await mine()).disciplines[0].active).toBe(false);
  });

  it("refuses to delete a discipline a club offers, deletes it once free", async () => {
    const id = await add(`${tag} lindy`);
    const club = await prisma.club.create({
      data: {
        name: `${tag} club`,
        disciplines: { create: { disciplineId: id } },
      },
    });
    await expect(admin.deleteDiscipline(actorId, id)).rejects.toThrow(
      ConflictException,
    );
    await prisma.clubDiscipline.deleteMany({ where: { clubId: club.id } });
    await admin.deleteDiscipline(actorId, id);
    await admin.deleteDomain(actorId, domainId);
    expect(await prisma.danceDomain.count({ where: { id: domainId } })).toBe(0);
    const actions = await prisma.adminAuditLog.findMany({
      where: { actorId },
      select: { action: true },
      orderBy: { createdAt: "asc" },
    });
    expect(actions.map((a) => a.action)).toEqual([
      "DANCE_DOMAIN_CREATE",
      "DISCIPLINE_CREATE",
      "DISCIPLINE_DELETE",
      "DANCE_DOMAIN_DELETE",
    ]);
  });

  it("moves a discipline and keeps the new order", async () => {
    await add(`${tag} a`);
    await add(`${tag} b`);
    const last = await add(`${tag} c`);
    await admin.updateDiscipline(actorId, last, { position: 1 });
    expect((await mine()).disciplines.map((d) => d.label)).toEqual([
      `${tag} c`,
      `${tag} a`,
      `${tag} b`,
    ]);
  });

  it("gives an alias to one of two concurrent disciplines only", async () => {
    const results = await Promise.allSettled([
      add(`${tag} x`, [`${tag} commun`]),
      add(`${tag} y`, [`${tag} commun`]),
    ]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect((await mine()).disciplines).toHaveLength(1);
  });
});
