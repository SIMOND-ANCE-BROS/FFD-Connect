/**
 * Announcements of the back-office (#648) on a real database: who a target
 * reaches, what recipients find in their feed, and the double send.
 */
import { randomUUID } from "crypto";
import { ConflictException } from "@nestjs/common";
import { TestingModule } from "@nestjs/testing";
import { UserRole, type Prisma } from "@prisma/client";
import { AdminAnnouncementsService } from "../src/admin/admin-announcements.service";
import { NotificationsService } from "../src/notifications/notifications.service";
import { PrismaService } from "../src/prisma/prisma.service";
import { buildServiceModule } from "./integration-app.builder";

describe("Admin announcements (#648, integration, real DB)", () => {
  const tag = `it${randomUUID().slice(0, 8)}`;
  let moduleRef: TestingModule;
  let prisma: PrismaService;
  let service: AdminAnnouncementsService;
  let actorId: string;
  let clubId: string;
  let latinId: string;
  let bothId: string;

  const user = async (
    name: string,
    data: Partial<Prisma.UserUncheckedCreateInput> = {},
    codes: string[] = [],
  ) => {
    const { id } = await prisma.user.create({
      data: {
        email: `${tag}-${name}@test.local`,
        password: "x",
        firstName: "Test",
        lastName: name,
        clubId,
        ...data,
      },
      select: { id: true },
    });
    for (const code of codes) {
      await prisma.userDiscipline.create({
        data: {
          user: { connect: { id } },
          discipline: { connect: { code } },
        },
      });
    }
    return id;
  };

  beforeAll(async () => {
    const built = await buildServiceModule();
    moduleRef = built.module;
    prisma = built.prisma;
    service = moduleRef.get(AdminAnnouncementsService);
    clubId = (await prisma.club.create({ data: { name: `${tag} club` } })).id;
    actorId = await user("admin", { role: UserRole.ADMIN, clubId: null });
    latinId = await user("latin", {}, ["LATIN"]);
    bothId = await user("both", {}, ["LATIN", "STANDARD"]);
    await user("standard", {}, ["STANDARD"]);
    await user("disabled", { disabledAt: new Date() }, ["LATIN"]);
    await user("review", { isStoreReview: true }, ["LATIN"]);
  });

  afterAll(async () => {
    const mine = { email: { startsWith: tag } };
    await prisma.announcement.deleteMany({ where: { sentById: actorId } });
    await prisma.adminAuditLog.deleteMany({ where: { actorId } });
    await prisma.notification.deleteMany({ where: { user: mine } });
    await prisma.user.deleteMany({ where: mine });
    await prisma.club.delete({ where: { id: clubId } });
    await moduleRef.close();
  });

  it("reaches the clubs of a committee, and of its departments when regional", async () => {
    const create = (name: string, parentId?: string) =>
      prisma.committee.create({
        data: { name: `${tag} ${name}`, parentId },
        select: { id: true },
      });
    const region = await create("region");
    const department = await create("department", region.id);
    const other = await create("other");
    const attach = (committeeId: string | null) =>
      prisma.club.update({ where: { id: clubId }, data: { committeeId } });
    try {
      await attach(department.id);
      const counts = await Promise.all(
        [region, department, other].map(({ id }) =>
          service.countAudience({ committeeId: id }),
        ),
      );
      expect(counts.map((c) => c.recipientCount)).toEqual([3, 3, 0]);
    } finally {
      await attach(null);
      await prisma.committee.delete({ where: { id: department.id } });
      await prisma.committee.deleteMany({
        where: { id: { in: [region.id, other.id] } },
      });
    }
  });

  it("reaches the active accounts of the club that practise the discipline", async () => {
    await expect(service.countAudience({ clubId })).resolves.toEqual({
      recipientCount: 3,
    });

    // FCM is mocked by the builder: two phones reached.
    const push = jest
      .spyOn(moduleRef.get(NotificationsService), "pushToUsers")
      .mockResolvedValueOnce({ recipients: 2, sent: 2, failed: 0, pruned: 0 });
    const id = randomUUID();
    const dto = {
      id,
      title: `${tag} stage`,
      body: "Dimanche",
      clubId,
      disciplineCode: "LATIN",
    };
    const sent = await service.send(actorId, dto);
    expect(sent).toMatchObject({
      recipientCount: 2,
      clubName: `${tag} club`,
      sentByName: "Test admin",
    });

    const feed = await prisma.notification.findMany({
      where: { title: dto.title },
      select: { userId: true, type: true },
    });
    expect(feed.map((n) => n.userId).sort()).toEqual([latinId, bothId].sort());
    expect(new Set(feed.map((n) => n.type))).toEqual(
      new Set(["FEDERATION_ANNOUNCEMENT"]),
    );
    expect(
      await prisma.adminAuditLog.count({
        where: { actorId, action: "ANNOUNCEMENT_SEND", targetId: id },
      }),
    ).toBe(1);

    // The push goes out after the answer, then its count is recorded.
    expect(push).toHaveBeenCalledTimes(1);
    let pushCount: number | null = null;
    for (let i = 0; i < 50 && pushCount === null; i++) {
      await new Promise((resolve) => setTimeout(resolve, 20));
      const { data } = await service.list({ take: 100 });
      pushCount = data.find((a) => a.id === id)?.pushCount ?? null;
    }
    expect(pushCount).toBe(2);

    // The same form sent twice writes nothing more.
    await expect(service.send(actorId, dto)).rejects.toThrow(ConflictException);
    expect(
      await prisma.notification.count({ where: { title: dto.title } }),
    ).toBe(2);
  });
});
