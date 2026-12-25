/**
 * A licence names a club: linking it links its holder to that club (#625), on
 * a real database. Without the `clubId`, a club account linked to its club
 * never saw the members who joined with their licence.
 */
import { randomUUID } from "crypto";
import { readFileSync } from "fs";
import { join } from "path";
import { TestingModule } from "@nestjs/testing";
import { UserRole } from "@prisma/client";
import { AdminClubsService } from "../src/admin/admin-clubs.service";
import { linkClaimedLicence } from "../src/licenses/license-claim-link";
import { PrismaService } from "../src/prisma/prisma.service";
import { UsersService } from "../src/users/users.service";
import { createFactories } from "./factories";
import { buildServiceModule } from "./integration-app.builder";

/** The data statement of the migration that catches up the accounts. */
function linkStatement(): string {
  const sql = readFileSync(
    join(
      __dirname,
      "../prisma/schema/migrations/20261225210000_link_users_to_named_club/migration.sql",
    ),
    "utf8",
  );
  return sql.slice(sql.indexOf('UPDATE "User"'));
}

describe("Licensee linked to the club of their licence (#625, integration, real DB)", () => {
  const suffix = `lic-club-${Date.now()}`;
  let module: TestingModule;
  let prisma: PrismaService;
  let f: ReturnType<typeof createFactories>;
  let adminClubs: AdminClubsService;
  let users: UsersService;
  let adminId: string;

  /** Links a new licence naming `clubName` to a new account. */
  const joinWithLicence = async (
    clubName: string,
    account: { clubId?: string; clubName?: string } = {},
  ) => {
    const { user } = await f.user(UserRole.LICENSEE, {
      clubId: null,
      clubName: null,
      ...account,
    });
    await prisma.$transaction((tx) =>
      linkClaimedLicence(
        tx,
        {
          id: null,
          number: `LC-${randomUUID().slice(0, 12)}`,
          validUntil: new Date("2099-08-31T00:00:00Z"),
          category: "Latin",
          clubName,
          userId: null,
        },
        user.id,
        { reviewed: true },
      ),
    );
    return user.id;
  };
  const clubOf = async (userId: string) =>
    prisma.user.findUniqueOrThrow({
      where: { id: userId },
      select: { clubId: true, clubName: true },
    });

  beforeAll(async () => {
    ({ module, prisma } = await buildServiceModule({ redis: true }));
    f = createFactories(prisma, suffix);
    adminClubs = module.get(AdminClubsService);
    users = module.get(UsersService);
    adminId = (await f.user(UserRole.ADMIN)).user.id;
  });

  afterAll(async () => {
    await f.cleanup();
    await prisma.club.deleteMany({ where: { name: { contains: suffix } } });
    await module.close();
  });

  it("shows a member who joined with their licence to their club", async () => {
    const club = await f.club({ name: `Club Vu ${suffix}` });
    const { user: manager } = await f.user(UserRole.CLUB, {
      clubId: club.id,
      clubName: club.name,
    });

    const memberId = await joinWithLicence(` ${club.name.toUpperCase()} `);

    expect((await clubOf(memberId)).clubId).toBe(club.id);
    const members = await users.findClubMembers(manager.id, {
      skip: 0,
      take: 50,
    });
    expect(members.data.map((m) => m.id)).toEqual([memberId]);
  });

  it("keeps the club an account already has", async () => {
    const own = await f.club({ name: `Club Actuel ${suffix}` });
    const other = await f.club({ name: `Club Licence ${suffix}` });

    const memberId = await joinWithLicence(other.name, {
      clubId: own.id,
      clubName: own.name,
    });

    expect(await clubOf(memberId)).toEqual({
      clubId: own.id,
      clubName: own.name,
    });
  });

  it("links a member when their club is created afterwards", async () => {
    const name = `Club Tardif ${suffix}`;
    const memberId = await joinWithLicence(name);
    expect((await clubOf(memberId)).clubId).toBeNull();

    await adminClubs.create(adminId, { name });

    const club = await prisma.club.findUniqueOrThrow({ where: { name } });
    expect((await clubOf(memberId)).clubId).toBe(club.id);
  });

  it("waits for a disabled club to be reactivated", async () => {
    const club = await f.club({
      name: `Club Suspendu ${suffix}`,
      disabledAt: new Date(),
    });
    const memberId = await joinWithLicence(club.name);
    expect((await clubOf(memberId)).clubId).toBeNull();

    await adminClubs.setStatus(adminId, club.id, true);

    expect((await clubOf(memberId)).clubId).toBe(club.id);
  });

  it("migration: links existing accounts to the one active club they name", async () => {
    const active = await f.club({ name: `Club Actif ${suffix}` });
    const disabled = await f.club({
      name: `Club Inactif ${suffix}`,
      disabledAt: new Date(),
    });
    const account = async (clubName: string | null, clubId?: string) =>
      (await f.user(UserRole.LICENSEE, { clubId: clubId ?? null, clubName }))
        .user.id;
    const named = await account(` ${active.name.toLowerCase()}`);
    const ofDisabled = await account(disabled.name);
    const unknown = await account(`Inconnu ${suffix}`);
    const linkedElsewhere = await account(active.name, disabled.id);

    await prisma.$executeRawUnsafe(linkStatement());

    expect((await clubOf(named)).clubId).toBe(active.id);
    expect((await clubOf(ofDisabled)).clubId).toBeNull();
    expect((await clubOf(unknown)).clubId).toBeNull();
    expect((await clubOf(linkedElsewhere)).clubId).toBe(disabled.id);
  });
});
