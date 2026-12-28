import { ConfigService } from "@nestjs/config";
import { PrismaClient } from "@prisma/client";
import { mockDeep, mockReset } from "jest-mock-extended";
import { PrismaService } from "../../prisma/prisma.service";
import type { FFDCompetitionItem } from "../interfaces/ffd-competition.interface";
import { FfdApiClient } from "../services/ffd-api.client";
import { WorkshopSyncService } from "./workshop-sync.service";

const DAY_MS = 24 * 60 * 60 * 1000;
const inDays = (days: number) =>
  new Date(Date.now() + days * DAY_MS).toISOString();

const item = (
  id: string,
  more: Partial<FFDCompetitionItem> = {},
): FFDCompetitionItem => ({
  "@id": `/federal_actions/${id}`,
  title: `Stage ${id}`,
  startAt: inDays(10),
  ...more,
});

describe("WorkshopSyncService (#1344)", () => {
  const prisma = mockDeep<PrismaClient>();
  const api = { list: jest.fn(), details: jest.fn() };
  const service = new WorkshopSyncService(
    prisma as unknown as PrismaService,
    api as unknown as FfdApiClient,
    { get: () => "Compétitions" } as unknown as ConfigService,
  );
  const calendar = (items: FFDCompetitionItem[], complete = true) => {
    const competition = item("competition");
    api.list.mockImplementation((category: string | null) =>
      Promise.resolve(
        category === null
          ? { items: items.length ? [competition, ...items] : [], complete }
          : { items: [competition], complete: true },
      ),
    );
    api.details.mockImplementation((id: string) =>
      Promise.resolve(items.find((i) => i["@id"] === id)),
    );
  };
  const savedIds = () =>
    prisma.workshop.upsert.mock.calls.map(([args]) => args.where.ffdId);

  beforeEach(() => {
    mockReset(prisma);
    jest.resetAllMocks();
  });

  it("copies what the app shows, and nothing else", async () => {
    calendar([
      item("1", {
        title: " Stage de latines ",
        endAt: inDays(11),
        city: "Lyon",
        company: { name: "Comité fictif" },
        communicationLink: "www.exemple.fr/stage",
        description: "Contact : une personne",
        type: { title: " Stage " },
      }),
    ]);
    await service.sync();

    expect(api.list).toHaveBeenCalledWith("Compétitions", 4);
    expect(api.list).toHaveBeenCalledWith(null, 4);
    const [{ create }] = prisma.workshop.upsert.mock.calls[0];
    expect(create).toEqual({
      ffdId: "/federal_actions/1",
      title: "Stage de latines",
      type: "Stage",
      startsAt: expect.any(Date),
      endsAt: expect.any(Date),
      city: "Lyon",
      organizer: "Comité fictif",
      url: "https://www.exemple.fr/stage",
    });
  });

  it("skips workshops that are over, and keeps today's", async () => {
    calendar([
      item("over", { startAt: inDays(-9), endAt: inDays(-8) }),
      item("today", { startAt: inDays(-0.5) }),
      item("running", { startAt: inDays(-3), endAt: inDays(1) }),
    ]);
    await expect(service.sync()).resolves.toEqual({
      listed: 3,
      synced: 2,
      failed: 0,
    });
    expect(savedIds()).toEqual([
      "/federal_actions/today",
      "/federal_actions/running",
    ]);
  });

  it("keeps every type of event, but no competition (#1443)", async () => {
    calendar([
      item("stage", { type: { title: "Stage" } }),
      item("course", { type: { title: "Formation" } }),
      item("untyped"),
    ]);
    await service.sync();
    expect(savedIds()).toEqual([
      "/federal_actions/stage",
      "/federal_actions/course",
      "/federal_actions/untyped",
    ]);
    expect(
      prisma.workshop.upsert.mock.calls.map(([args]) => args.create.type),
    ).toEqual(["Stage", "Formation", null]);
  });

  it("leaves out a competition announced a second time as another event (#1443)", async () => {
    const open = { title: "Open fictif", startAt: inDays(20), city: "Lyon" };
    const others = [
      item("again", { ...open, title: " OPEN FICTIF ", city: "lyon" }),
      item("next-day", { ...open, startAt: inDays(21) }),
      item("elsewhere", { ...open, city: "Lille" }),
    ];
    calendar(others);
    api.list.mockImplementation((category: string | null) =>
      Promise.resolve({
        items: category === null ? others : [item("competition", open)],
        complete: true,
      }),
    );
    await service.sync();
    expect(savedIds()).toEqual([
      "/federal_actions/next-day",
      "/federal_actions/elsewhere",
    ]);
  });

  it("copies nothing when the competitions cannot be told apart", async () => {
    api.list.mockImplementation((category: string | null) =>
      Promise.resolve({
        items: category === null ? [item("1")] : [],
        complete: true,
      }),
    );
    await expect(service.sync()).resolves.toBeNull();
    expect(prisma.workshop.upsert).not.toHaveBeenCalled();
    expect(prisma.workshop.deleteMany).not.toHaveBeenCalled();
  });

  it("copies nothing when the competitions to come are cut short", async () => {
    const answer = (startAt: string) =>
      api.list.mockImplementation((category: string | null) =>
        Promise.resolve(
          category === null
            ? { items: [item("1")], complete: true }
            : { items: [item("competition", { startAt })], complete: false },
        ),
      );
    api.details.mockResolvedValue(item("1"));
    answer(inDays(30));
    await expect(service.sync()).resolves.toBeNull();
    expect(prisma.workshop.upsert).not.toHaveBeenCalled();

    // Cut in the past: every competition to come was read.
    answer(inDays(-30));
    await service.sync();
    expect(savedIds()).toEqual(["/federal_actions/1"]);
  });

  it("removes an event withdrawn from the part of the calendar it read", async () => {
    const removedWhere = () =>
      prisma.workshop.deleteMany.mock.calls.map(([args]) => args?.where);
    calendar([item("1")]);
    await service.sync();
    expect(removedWhere()).toEqual([
      expect.objectContaining({
        ffdId: { notIn: ["/federal_actions/1"] },
        startsAt: { gt: undefined },
      }),
    ]);

    prisma.workshop.deleteMany.mockClear();
    const last = item("2", { startAt: inDays(3) });
    calendar([item("1"), last], false);
    await service.sync();
    expect(removedWhere()).toEqual([
      expect.objectContaining({ startsAt: { gt: new Date(last.startAt) } }),
    ]);

    prisma.workshop.deleteMany.mockClear();
    calendar([]);
    await service.sync();
    expect(prisma.workshop.deleteMany).not.toHaveBeenCalled();
  });

  it("goes on after one failure, and never fails the competition sync", async () => {
    calendar([item("1"), item("2")]);
    api.details.mockRejectedValueOnce(new Error("timeout"));
    await expect(service.sync()).resolves.toEqual({
      listed: 2,
      synced: 1,
      failed: 1,
    });
    expect(savedIds()).toEqual(["/federal_actions/2"]);

    api.list.mockRejectedValue(new Error("calendar down"));
    await expect(service.sync()).resolves.toBeNull();
  });
});
