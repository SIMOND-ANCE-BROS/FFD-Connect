/**
 * Member lists of a club account (#749, #625), on a real database: a club
 * lists the accounts linked to it, and nobody else. A club name without link
 * gives nothing: neither to the club account that carries it, nor to the
 * member that carries it.
 */
import { TestingModule } from "@nestjs/testing";
import { RegistrationStatus, UserRole } from "@prisma/client";
import { PartnershipQueryService } from "../src/clubs/partnership-query.service";
import { CompetitionQueryService } from "../src/competitions/services/competition-query.service";
import { PrismaService } from "../src/prisma/prisma.service";
import { UsersService } from "../src/users/users.service";
import { createFactories } from "./factories";
import { buildServiceModule } from "./integration-app.builder";

describe("Club member lists by club id (#749, integration, real DB)", () => {
  const suffix = `club-members-${Date.now()}`;
  let module: TestingModule;
  let prisma: PrismaService;
  let f: ReturnType<typeof createFactories>;
  let users: UsersService;
  let partnerships: PartnershipQueryService;
  let query: CompetitionQueryService;
  const ids = { organizer: "", unlinkedOrganizer: "", linkedMember: "" };
  const clubName = `Club_Membres ${suffix}`;

  const idsOf = (rows: readonly { id: string }[]) =>
    rows.map((row) => row.id).sort();

  beforeAll(async () => {
    ({ module, prisma } = await buildServiceModule({ redis: true }));
    f = createFactories(prisma, suffix);
    users = module.get(UsersService);
    partnerships = module.get(PartnershipQueryService);
    query = module.get(CompetitionQueryService);

    const club = await f.club({ name: clubName });
    const other = await f.club({ name: `Autre ${suffix}` });

    const account = async (
      role: UserRole,
      link: { clubId: string | null; clubName: string },
    ) => (await f.user(role, link)).user.id;
    ids.organizer = await account(UserRole.CLUB, { clubId: club.id, clubName });
    ids.unlinkedOrganizer = await account(UserRole.CLUB, {
      clubId: null,
      clubName,
    });
    ids.linkedMember = await account(UserRole.LICENSEE, {
      clubId: club.id,
      clubName,
    });
    const unlinkedMember = await account(UserRole.LICENSEE, {
      clubId: null,
      clubName,
    });
    // Linked to another club, with a stale copy of this club's name.
    const otherMember = await account(UserRole.LICENSEE, {
      clubId: other.id,
      clubName,
    });

    const competition = await f.competition();
    const event = await f.event(competition.id);
    for (const userId of [ids.linkedMember, unlinkedMember, otherMember]) {
      await f.registration(userId, event.id, {
        status: RegistrationStatus.PENDING,
        feePaid: false,
      });
    }
  });

  afterAll(async () => {
    await f.cleanup();
    await module.close();
  });

  it("lists the linked members only", async () => {
    const page = await users.findClubMembers(ids.organizer, {
      skip: 0,
      take: 50,
    });
    expect(idsOf(page.data)).toEqual([ids.linkedMember]);
    expect(page.meta.total).toBe(1);

    expect(
      idsOf(await partnerships.getMembersForPartnership(ids.organizer)),
    ).toEqual([ids.linkedMember]);

    const pending = await query.getPendingRegistrationsForClub(ids.organizer);
    expect(pending.map((registration) => registration.user.id)).toEqual([
      ids.linkedMember,
    ]);
    await expect(
      query.countPendingRegistrationsForClub(ids.organizer),
    ).resolves.toEqual({ count: 1 });
  });

  it("gives nothing to a club account without link, whatever its club name", async () => {
    await expect(users.findClubMembers(ids.unlinkedOrganizer)).rejects.toThrow(
      "Organizer has no club assigned",
    );
    await expect(
      partnerships.getMembersForPartnership(ids.unlinkedOrganizer),
    ).resolves.toEqual([]);
    await expect(
      query.getPendingRegistrationsForClub(ids.unlinkedOrganizer),
    ).resolves.toEqual([]);
    await expect(
      query.countPendingRegistrationsForClub(ids.unlinkedOrganizer),
    ).resolves.toEqual({ count: 0 });
  });
});
