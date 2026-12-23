import { NotFoundException } from "@nestjs/common";
import type { ConfigService } from "@nestjs/config";
import type { RedisService } from "../../redis/redis.service";
import type { WdsfApiClient } from "./wdsf-api.client";
import { WdsfEventsController } from "./wdsf-events.controller";
import { WdsfEventsQueryService } from "./wdsf-events.query-service";
import { WdsfSnapshotCache } from "./wdsf-snapshot.cache";

const NOW = new Date("2026-12-23T11:00:00Z");

const competition = (
  id: number,
  location: string,
  date: string,
  status = "Closed",
) => ({ id, location, date, status, country: "X", name: `C${id}` });

describe("WdsfEventsQueryService", () => {
  let hidden: string | undefined;
  let pages: unknown[][];
  let participants: { id: number; rank?: string; name?: string }[];
  const get = jest.fn();
  let service: WdsfEventsQueryService;

  beforeEach(() => {
    jest.useFakeTimers({ now: NOW });
    hidden = undefined;
    pages = [
      [
        competition(1, "Oslo", "2026-12-05"),
        competition(2, "Riga", "2026-12-12", "Processing"),
        competition(3, "Pisa", "2026-12-23", "InProgress"),
        competition(4, "Bonn", "2027-02-01", "Registering"),
      ],
    ];
    participants = [];
    get
      .mockReset()
      .mockImplementation(
        (
          _kind: string,
          path: string,
          _types: string[],
          params?: { Page?: number },
        ) => {
          if (path === "/group") return Promise.resolve([]);
          if (path === "/competition") {
            return Promise.resolve(pages[params?.Page ?? 0] ?? []);
          }
          if (path === "/participant") return Promise.resolve(participants);
          const id = Number(path.split("/").pop());
          return Promise.resolve(participants.find((p) => p.id === id));
        },
      );
    service = new WdsfEventsQueryService(
      { get } as unknown as WdsfApiClient,
      new WdsfSnapshotCache({
        get: () => Promise.resolve(null),
        set: () => Promise.resolve(),
      } as unknown as RedisService),
      {
        get: (key: string) => (key === "WDSF_HIDDEN_MINS" ? hidden : "token"),
      } as unknown as ConfigService,
    );
  });
  afterEach(() => jest.useRealTimers());

  it("splits the calendar around today, most recent past first", async () => {
    const upcoming = await service.getEvents("upcoming");
    const past = await service.getEvents("past");
    expect(upcoming.events.map((e) => e.city)).toEqual(["Pisa", "Bonn"]);
    expect(past.events.map((e) => e.city)).toEqual(["Riga", "Oslo"]);
    expect(past.events[0]).toMatchObject({
      competitionCount: 1,
      resultCount: 1,
    });
    expect(get).toHaveBeenCalledWith(
      "list",
      "/competition",
      ["competitions"],
      expect.objectContaining({ From: "2026-09-24", To: "2027-09-19" }),
    );
  });

  it("reads every page, whether the first one is 0 or 1", async () => {
    pages = [
      [competition(1, "Oslo", "2027-01-05")],
      [competition(1, "Oslo", "2027-01-05")],
      [competition(2, "Riga", "2027-01-06")],
    ];
    expect((await service.getEvents("upcoming")).events).toHaveLength(2);
  });

  it("stops when the server repeats its last page", async () => {
    const same = [competition(1, "Oslo", "2027-01-05")];
    pages = Array.from({ length: 80 }, () => same);
    await service.getEvents("upcoming");
    expect(get).toHaveBeenCalledTimes(1 + 3);
  });

  it("returns an event with its competitions, 404 when unknown", async () => {
    const { event } = await service.getEvent("c1");
    expect(event).toMatchObject({ city: "Oslo", competitions: [{ id: 1 }] });
    await expect(service.getEvent("nope")).rejects.toThrow(NotFoundException);
  });

  it("ranks the participants", async () => {
    participants = [
      { id: 10, rank: "2", name: "B" },
      { id: 11, rank: "1", name: "A" },
      { id: 12, rank: "", name: "Absent" },
    ];
    const results = await service.getResults(1);
    expect(results.state).toBe("READY");
    expect(results.competition?.id).toBe(1);
    expect(results.ranking.map((r) => [r.rank, r.name])).toEqual([
      [1, "A"],
      [2, "B"],
    ]);
    get.mockClear();
    await service.getResults(1);
    expect(get).not.toHaveBeenCalled();
  });

  it("asks again soon for an empty or provisional ranking", async () => {
    await service.getResults(1);
    await service.getResults(2);
    get.mockClear();
    jest.advanceTimersByTime(11 * 60_000);
    await service.getResults(1);
    await service.getResults(2);
    expect(get).toHaveBeenCalledTimes(2);
  });

  it("drops the copy naming a dancer who objected", async () => {
    const athletes = [{ min: 777 }];
    participants = [{ id: 10, rank: "1", name: "A", ...{ athletes } }];
    expect((await service.getResults(1)).ranking[0].name).toBe("A");
    hidden = " 777, ";
    expect((await service.getResults(1)).ranking[0].name).toBe("Nom masqué");
  });

  it("reads three rankings at a time, the next one is asked again", async () => {
    pages = [[1, 2, 3, 4].map((id) => competition(id, "Oslo", "2026-12-05"))];
    await service.getEvents("past");
    const release: (() => void)[] = [];
    get.mockImplementation(
      () => new Promise((resolve) => release.push(() => resolve([]))),
    );
    const running = [1, 2, 3].map((id) => service.getResults(id));
    await jest.advanceTimersByTimeAsync(1);
    expect((await service.getResults(4)).state).toBe("LOADING");
    expect(release).toHaveLength(3);
    release.forEach((done) => done());
    await Promise.all(running);
    get.mockResolvedValue([]);
    expect((await service.getResults(4)).state).toBe("READY");
  });

  it("never asks WDSF for a competition without results or unknown", async () => {
    await expect(service.getResults(4)).rejects.toThrow(NotFoundException);
    await expect(service.getResults(999)).rejects.toThrow(NotFoundException);
    expect(get).not.toHaveBeenCalledWith(
      "list",
      "/participant",
      expect.anything(),
      expect.anything(),
    );
  });

  it("fails the ranking, not the request, on an oversized field", async () => {
    participants = Array.from({ length: 701 }, (_, i) => ({ id: i + 1 }));
    expect(await service.getResults(1)).toMatchObject({
      state: "UNAVAILABLE",
      ranking: [],
    });
  });

  it("says so when the calendar cannot be read", async () => {
    get.mockRejectedValue(new Error("down"));
    const controller = new WdsfEventsController(service);
    expect(await controller.getEvents({ period: "past" })).toEqual({
      state: "UNAVAILABLE",
      events: [],
    });
    expect(await controller.getEvent("1")).toEqual({
      state: "UNAVAILABLE",
      event: null,
    });
    expect(await controller.getResults(1)).toEqual({
      state: "UNAVAILABLE",
      competition: null,
      ranking: [],
    });
  });
});
