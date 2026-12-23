import {
  BadRequestException,
  ConflictException,
  NotFoundException,
} from "@nestjs/common";
import { NotificationType, Prisma, type PrismaClient } from "@prisma/client";
import { mockDeep, type DeepMockProxy } from "jest-mock-extended";
import {
  ANNOUNCEMENT_MAX_RECIPIENTS,
  AnnouncementDeliveryService,
} from "../announcements/announcement-delivery.service";
import type { NotificationsService } from "../notifications/notifications.service";
import type { PrismaService } from "../prisma/prisma.service";
import type { AdminAuditService } from "./admin-audit.service";
import { AdminAnnouncementsController } from "./admin-announcements.controller";
import { AdminAnnouncementsService } from "./admin-announcements.service";

const ID = "5b0c7d7e-7d5c-4a55-9d9b-2f5f1a0d6c01";
const row = {
  id: ID,
  title: "Stage",
  body: "Dimanche à 10 h",
  disciplineLabel: null,
  clubName: null,
  committeeName: null,
  competitionTitle: null,
  recipientCount: 2,
  pushCount: null,
  createdAt: new Date("2026-12-23T10:00:00Z"),
  sentBy: { id: "admin", firstName: "Ada", lastName: "Min" },
};
const dto = { id: ID, title: "Stage", body: "Dimanche à 10 h" };
const req = { user: { userId: "admin" } } as never;

/** Lets the pushes that the request does not wait for settle. */
const settle = () => new Promise((resolve) => setImmediate(resolve));

describe("Admin announcements (#648)", () => {
  let prisma: DeepMockProxy<PrismaClient>;
  let audit: { record: jest.Mock };
  let notifications: { pushToUsers: jest.Mock };
  let controller: AdminAnnouncementsController;

  const givenRecipients = (count: number) =>
    prisma.user.findMany.mockResolvedValue(
      Array.from({ length: count }, (_, i) => ({ id: `u${i}` })) as never,
    );

  beforeEach(() => {
    prisma = mockDeep<PrismaClient>();
    prisma.$transaction.mockImplementation(((fn: (tx: unknown) => unknown) =>
      fn(prisma)) as never);
    prisma.announcement.create.mockResolvedValue(row as never);
    audit = { record: jest.fn().mockResolvedValue(undefined) };
    notifications = { pushToUsers: jest.fn().mockResolvedValue({ sent: 3 }) };
    controller = new AdminAnnouncementsController(
      new AdminAnnouncementsService(
        prisma as unknown as PrismaService,
        audit as unknown as AdminAuditService,
        new AnnouncementDeliveryService(
          prisma as unknown as PrismaService,
          notifications as unknown as NotificationsService,
        ),
      ),
    );
    givenRecipients(2);
  });

  it("counts the accounts of a discipline and a club", async () => {
    prisma.discipline.findUnique.mockResolvedValue({ label: "L" } as never);
    prisma.club.findUnique.mockResolvedValue({ name: "C" } as never);
    prisma.user.count.mockResolvedValue(12);

    await expect(
      controller.countAudience({ disciplineCode: "LATIN", clubId: "c1" }),
    ).resolves.toEqual({ recipientCount: 12 });
    expect(prisma.user.count).toHaveBeenCalledWith({
      where: expect.objectContaining({
        disabledAt: null,
        isStoreReview: false,
        clubId: "c1",
        disciplines: { some: { discipline: { code: "LATIN" } } },
      }) as unknown,
    });
  });

  it("a committee reaches its clubs and those of its departments", async () => {
    prisma.committee.findUnique.mockResolvedValue({ name: "R" } as never);
    prisma.user.count.mockResolvedValue(7);
    await controller.countAudience({ committeeId: "r1" });
    expect(prisma.user.count).toHaveBeenCalledWith({
      where: expect.objectContaining({
        club: {
          OR: [{ committeeId: "r1" }, { committee: { parentId: "r1" } }],
        },
      }) as unknown,
    });
  });

  it("refuses an unknown discipline, club, committee or competition", async () => {
    prisma.discipline.findUnique.mockResolvedValue(null);
    prisma.club.findUnique.mockResolvedValue(null);
    prisma.committee.findUnique.mockResolvedValue(null);
    prisma.competition.findUnique.mockResolvedValue(null);
    await expect(
      controller.countAudience({ disciplineCode: "NOPE" }),
    ).rejects.toThrow(NotFoundException);
    await expect(controller.countAudience({ clubId: "nope" })).rejects.toThrow(
      NotFoundException,
    );
    await expect(
      controller.countAudience({ committeeId: "nope" }),
    ).rejects.toThrow(NotFoundException);
    await expect(
      controller.send({ ...dto, competitionId: "nope" }, req),
    ).rejects.toThrow(NotFoundException);
    expect(prisma.announcement.create).not.toHaveBeenCalled();
  });

  it("writes the history, the feed and the audit row, then pushes", async () => {
    prisma.discipline.findUnique.mockResolvedValue({
      label: "Danses latines",
    } as never);
    prisma.competition.findUnique.mockResolvedValue({ title: "Open" } as never);

    await expect(
      controller.send(
        { ...dto, disciplineCode: "LATIN", competitionId: "k1" },
        req,
      ),
    ).resolves.toMatchObject({ id: ID, sentByName: "Ada Min" });

    expect(prisma.announcement.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: {
          ...dto,
          disciplineCode: "LATIN",
          disciplineLabel: "Danses latines",
          clubId: null,
          clubName: null,
          committeeId: null,
          committeeName: null,
          competitionId: "k1",
          competitionTitle: "Open",
          recipientCount: 2,
          sentById: "admin",
        },
      }),
    );
    const data = { type: "FEDERATION_ANNOUNCEMENT", competitionId: "k1" };
    expect(prisma.notification.createMany).toHaveBeenCalledWith({
      data: ["u0", "u1"].map((userId) => ({
        userId,
        type: NotificationType.FEDERATION_ANNOUNCEMENT,
        title: dto.title,
        body: dto.body,
        data,
      })),
    });
    expect(audit.record).toHaveBeenCalledWith(
      prisma,
      expect.objectContaining({ action: "ANNOUNCEMENT_SEND", targetId: ID }),
    );
    await settle();
    expect(notifications.pushToUsers).toHaveBeenCalledWith(
      ["u0", "u1"],
      NotificationType.FEDERATION_ANNOUNCEMENT,
      dto.title,
      dto.body,
      data,
    );
    expect(prisma.announcement.update).toHaveBeenCalledWith({
      where: { id: ID },
      data: { pushCount: 3 },
      select: { id: true },
    });
  });

  it("writes a large feed in several statements", async () => {
    givenRecipients(2_500);
    await controller.send(dto, req);
    expect(prisma.notification.createMany).toHaveBeenCalledTimes(3);
  });

  it("refuses an empty or too large audience", async () => {
    givenRecipients(0);
    await expect(controller.send(dto, req)).rejects.toThrow(
      BadRequestException,
    );
    givenRecipients(ANNOUNCEMENT_MAX_RECIPIENTS + 1);
    await expect(controller.send(dto, req)).rejects.toThrow(
      BadRequestException,
    );
    expect(prisma.announcement.create).not.toHaveBeenCalled();
    expect(notifications.pushToUsers).not.toHaveBeenCalled();
  });

  it("refuses the same send twice, without a second push", async () => {
    prisma.announcement.create.mockRejectedValueOnce(
      new Prisma.PrismaClientKnownRequestError("unique", {
        code: "P2002",
        clientVersion: "7",
      }),
    );
    await expect(controller.send(dto, req)).rejects.toThrow(ConflictException);
    prisma.announcement.create.mockRejectedValueOnce(new Error("db down"));
    await expect(controller.send(dto, req)).rejects.toThrow("db down");
    expect(notifications.pushToUsers).not.toHaveBeenCalled();
  });

  it("answers even when the push count cannot be saved", async () => {
    prisma.announcement.update.mockRejectedValue(new Error("db down"));
    await expect(controller.send(dto, req)).resolves.toMatchObject({ id: ID });
    await settle();
  });

  it("lists the history, a deleted sender included", async () => {
    prisma.announcement.findMany.mockResolvedValue([
      { ...row, sentBy: null },
    ] as never);
    prisma.announcement.count.mockResolvedValue(1);
    await expect(controller.list({})).resolves.toEqual({
      data: [expect.objectContaining({ id: ID, sentByName: null })],
      meta: { total: 1, skip: 0, take: 20, hasMore: false },
    });
    // What clubs send to their members stays theirs (#646).
    expect(prisma.announcement.count).toHaveBeenCalledWith({
      where: { sentByClubId: null },
    });
  });
});
