import { BadRequestException, ConflictException } from "@nestjs/common";
import { NotificationType, type PrismaClient } from "@prisma/client";
import { mockDeep, type DeepMockProxy } from "jest-mock-extended";
import type { ClubsService } from "../clubs/clubs.service";
import type { PrismaService } from "../prisma/prisma.service";
import type { AnnouncementDeliveryService } from "./announcement-delivery.service";
import { ClubAnnouncementsController } from "./club-announcements.controller";
import {
  CLUB_ANNOUNCEMENTS_PER_DAY,
  ClubAnnouncementsService,
} from "./club-announcements.service";

const dto = { id: "a1", title: "Entraînement", body: "Samedi à 10 h" };
const row = {
  ...dto,
  disciplineLabel: null,
  clubName: "Club A",
  competitionTitle: null,
  recipientCount: 2,
  pushCount: null,
  createdAt: new Date("2026-12-23T10:00:00Z"),
  sentBy: { id: "boss", firstName: "Ada", lastName: "Min" },
};
const req = { user: { userId: "boss" } } as never;

describe("Club announcements (#646)", () => {
  let prisma: DeepMockProxy<PrismaClient>;
  let deliver: jest.Mock;
  let controller: ClubAnnouncementsController;

  beforeEach(() => {
    prisma = mockDeep<PrismaClient>();
    deliver = jest.fn().mockResolvedValue(row);
    prisma.user.findUniqueOrThrow.mockResolvedValue({
      clubId: "c1",
      clubName: "Club A",
    } as never);
    prisma.club.findUniqueOrThrow.mockResolvedValue({
      name: "Club A",
    } as never);
    prisma.announcement.findUnique.mockResolvedValue(null);
    prisma.announcement.count.mockResolvedValue(0);
    prisma.user.findMany.mockResolvedValue([
      { id: "u1" },
      { id: "u2" },
    ] as never);
    controller = new ClubAnnouncementsController(
      new ClubAnnouncementsService(
        prisma as unknown as PrismaService,
        {
          getClubIdForOrganizer: jest.fn().mockResolvedValue("c1"),
        } as unknown as ClubsService,
        { deliver } as unknown as AnnouncementDeliveryService,
      ),
    );
  });

  it("sends to the members, naming the club, and says only how many", async () => {
    const sent = await controller.send(req, dto);
    expect(sent).toEqual({
      ...dto,
      recipientCount: 2,
      sentByName: "Ada Min",
      createdAt: row.createdAt,
    });
    expect(deliver).toHaveBeenCalledWith({
      announcement: {
        ...dto,
        clubId: "c1",
        clubName: "Club A",
        sentByClubId: "c1",
        sentById: "boss",
      },
      notificationTitle: "Club A : Entraînement",
      userIds: ["u1", "u2"],
      type: NotificationType.CLUB_ANNOUNCEMENT,
    });
  });

  it("stops at the daily limit", async () => {
    prisma.announcement.count.mockResolvedValue(CLUB_ANNOUNCEMENTS_PER_DAY);
    await expect(controller.send(req, dto)).rejects.toThrow(
      BadRequestException,
    );
    expect(deliver).not.toHaveBeenCalled();
  });

  it("tells a retry that the first try went through, limit or not", async () => {
    prisma.announcement.count.mockResolvedValue(CLUB_ANNOUNCEMENTS_PER_DAY);
    prisma.announcement.findUnique.mockResolvedValue({ id: "a1" } as never);
    await expect(controller.send(req, dto)).rejects.toThrow(ConflictException);
  });

  it("refuses when no member would receive it", async () => {
    prisma.user.findMany.mockResolvedValue([]);
    await expect(controller.send(req, dto)).rejects.toThrow("Aucun membre");
    expect(deliver).not.toHaveBeenCalled();
  });

  it("lists the club's own announcements, a deleted sender included", async () => {
    prisma.announcement.findMany.mockResolvedValue([
      { ...row, sentBy: null },
    ] as never);
    prisma.announcement.count.mockResolvedValue(1);
    prisma.user.count.mockResolvedValue(12);
    await expect(controller.list(req, {})).resolves.toEqual({
      data: [
        {
          ...dto,
          recipientCount: 2,
          sentByName: null,
          createdAt: row.createdAt,
        },
      ],
      meta: { total: 1, skip: 0, take: 20, hasMore: false },
      memberCount: 12,
      remainingToday: CLUB_ANNOUNCEMENTS_PER_DAY - 1,
    });
    expect(prisma.announcement.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { sentByClubId: "c1" } }),
    );
  });
});
