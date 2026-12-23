/**
 * Announcements of a club to its members (#646) on a real database: who
 * receives them, the daily limit, and what other clubs and the back-office see.
 */
import { randomUUID } from "crypto";
import { BadRequestException, ConflictException } from "@nestjs/common";
import { TestingModule } from "@nestjs/testing";
import { UserRole, type Prisma } from "@prisma/client";
import { AdminAnnouncementsService } from "../src/admin/admin-announcements.service";
import {
  CLUB_ANNOUNCEMENTS_PER_DAY,
  ClubAnnouncementsService,
} from "../src/announcements/club-announcements.service";
import { PrismaService } from "../src/prisma/prisma.service";
import { buildServiceModule } from "./integration-app.builder";

describe("Club announcements (#646, integration, real DB)", () => {
  const tag = `it${randomUUID().slice(0, 8)}`;
  let moduleRef: TestingModule;
  let prisma: PrismaService;
  let service: ClubAnnouncementsService;
  let clubId: string;
  let otherClubId: string;
  let managerId: string;
  let otherManagerId: string;
  let memberId: string;

  const user = async (
    name: string,
    data: Partial<Prisma.UserUncheckedCreateInput> = {},
  ) =>
    (
      await prisma.user.create({
        data: {
          email: `${tag}-${name}@test.local`,
          password: "x",
          firstName: "Test",
          lastName: name,
          clubId,
          ...data,
        },
        select: { id: true },
      })
    ).id;

  const message = (title: string) => ({
    id: randomUUID(),
    title,
    body: "Samedi à 10 h",
  });

  beforeAll(async () => {
    const built = await buildServiceModule();
    moduleRef = built.module;
    prisma = built.prisma;
    service = moduleRef.get(ClubAnnouncementsService);
    const club = (name: string) =>
      prisma.club.create({ data: { name: `${tag} ${name}` } });
    clubId = (await club("A")).id;
    otherClubId = (await club("B")).id;
    managerId = await user("manager", { role: UserRole.CLUB });
    otherManagerId = await user("other-manager", {
      role: UserRole.CLUB,
      clubId: otherClubId,
    });
    memberId = await user("member");
    await user("elsewhere", { clubId: otherClubId });
    await user("disabled", { disabledAt: new Date() });
    await user("review", { isStoreReview: true });
  });

  afterAll(async () => {
    const mine = { email: { startsWith: tag } };
    await prisma.notification.deleteMany({ where: { user: mine } });
    await prisma.user.deleteMany({ where: mine });
    // Cascades to the announcements the clubs sent.
    await prisma.club.deleteMany({
      where: { id: { in: [clubId, otherClubId] } },
    });
    await moduleRef.close();
  });

  it("reaches the club's active members only, up to the daily limit", async () => {
    const first = message(`${tag} entraînement`);
    await expect(service.send(managerId, first)).resolves.toMatchObject({
      recipientCount: 1,
      sentByName: "Test manager",
    });
    const feed = await prisma.notification.findMany({
      where: { title: { contains: first.title } },
      select: { userId: true, type: true, title: true },
    });
    expect(feed).toEqual([
      {
        userId: memberId,
        type: "CLUB_ANNOUNCEMENT",
        title: `${tag} A : ${first.title}`,
      },
    ]);

    await expect(service.send(managerId, first)).rejects.toThrow(
      ConflictException,
    );
    for (let i = 1; i < CLUB_ANNOUNCEMENTS_PER_DAY; i++) {
      await service.send(managerId, message(`${tag} ${i}`));
    }
    await expect(
      service.send(managerId, message(`${tag} de trop`)),
    ).rejects.toThrow(BadRequestException);

    await expect(service.list(managerId, {})).resolves.toMatchObject({
      meta: { total: CLUB_ANNOUNCEMENTS_PER_DAY },
      memberCount: 1,
      remainingToday: 0,
    });
  });

  it("stays out of the other clubs' list and of the back-office", async () => {
    await expect(service.list(otherManagerId, {})).resolves.toMatchObject({
      data: [],
      remainingToday: CLUB_ANNOUNCEMENTS_PER_DAY,
    });
    const { data } = await moduleRef
      .get(AdminAnnouncementsService)
      .list({ take: 100 });
    expect(data.filter(({ title }) => title.startsWith(tag))).toEqual([]);
  });
});
