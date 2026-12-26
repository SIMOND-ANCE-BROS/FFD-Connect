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
  );
  const calendar = (items: FFDCompetitionItem[], complete = true) => {
    api.list.mockResolvedValue({ items, complete });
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
      }),
    ]);
    await service.sync();

    expect(api.list).toHaveBeenCalledWith("Formations & stages", 2);
    const [{ create }] = prisma.workshop.upsert.mock.calls[0];
    expect(create).toEqual({
      ffdId: "/federal_actions/1",
      title: "Stage de latines",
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

  it("leaves out the training courses of the same category", async () => {
    calendar([
      item("stage", { type: { title: "Stage" } }),
      item("course", { type: { title: "Formation" } }),
    ]);
    await service.sync();
    expect(savedIds()).toEqual(["/federal_actions/stage"]);
  });

  it("removes a workshop withdrawn from a complete calendar only", async () => {
    calendar([item("1")]);
    await service.sync();
    expect(prisma.workshop.deleteMany).toHaveBeenCalledWith({
      where: expect.objectContaining({
        ffdId: { notIn: ["/federal_actions/1"] },
      }) as object,
    });

    prisma.workshop.deleteMany.mockClear();
    calendar([item("1")], false);
    await service.sync();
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
