import type { RedisService } from "../../redis/redis.service";
import {
  SNAPSHOT_FAILURE_PAUSE_MS,
  SNAPSHOT_MEMORY_ENTRIES,
  SNAPSHOT_WAIT_MS,
  WdsfSnapshotCache,
} from "./wdsf-snapshot.cache";

const options = { freshMs: 1_000, keepMs: 1_000_000 };

describe("WdsfSnapshotCache", () => {
  const store = new Map<string, string>();
  const redis = {
    get: jest.fn((key: string) => Promise.resolve(store.get(key) ?? null)),
    set: jest.fn((key: string, value: string) => {
      store.set(key, value);
      return Promise.resolve();
    }),
    delete: jest.fn((key: string) => {
      store.delete(key);
      return Promise.resolve();
    }),
  };
  const create = () => new WdsfSnapshotCache(redis as unknown as RedisService);
  let cache: WdsfSnapshotCache;

  beforeEach(() => {
    jest.useFakeTimers();
    jest.clearAllMocks();
    store.clear();
    cache = create();
  });
  afterEach(() => jest.useRealTimers());

  it("loads once, then serves the copy, also after a restart", async () => {
    const load = jest.fn().mockResolvedValue([1]);
    const ready = { state: "READY", value: [1] };
    expect(await cache.read("k", options, load)).toEqual(ready);
    expect(await cache.read("k", options, load)).toEqual(ready);
    expect(await create().read("k", options, load)).toEqual(ready);
    expect(load).toHaveBeenCalledTimes(1);
    expect(redis.set).toHaveBeenCalledWith(
      "wdsf:snapshot:k",
      expect.any(String),
      1_000,
    );
  });

  it("serves the old copy while refreshing it", async () => {
    const load = jest
      .fn()
      .mockResolvedValueOnce("old")
      .mockResolvedValue("new");
    await cache.read("k", options, load);
    jest.advanceTimersByTime(1_001);
    expect((await cache.read("k", options, load)).value).toBe("old");
    await jest.advanceTimersByTimeAsync(1);
    expect((await cache.read("k", options, load)).value).toBe("new");
  });

  it("keeps the old copy when the refresh fails", async () => {
    const load = jest
      .fn()
      .mockResolvedValueOnce("old")
      .mockRejectedValue(new Error("down"));
    await cache.read("k", options, load);
    jest.advanceTimersByTime(1_001);
    await cache.read("k", options, load);
    await jest.advanceTimersByTimeAsync(1);
    expect(await cache.read("k", options, load)).toEqual({
      state: "READY",
      value: "old",
    });
    expect(load).toHaveBeenCalledTimes(2);
  });

  it("waits for the refresh of a copy that is too old", async () => {
    const old = { ...options, staleMs: 5_000 };
    const load = jest
      .fn()
      .mockResolvedValueOnce("old")
      .mockResolvedValueOnce("new")
      .mockRejectedValue(new Error("down"));
    await cache.read("k", old, load);
    jest.advanceTimersByTime(5_000);
    expect((await cache.read("k", old, load)).value).toBe("new");
    jest.advanceTimersByTime(5_000);
    expect(await cache.read("k", old, load)).toEqual({
      state: "READY",
      value: "new",
    });
  });

  it("answers LOADING without reading when no read may start", async () => {
    const load = jest.fn().mockResolvedValue("v");
    const full = { ...options, canStart: () => false };
    expect((await cache.read("k", full, load)).state).toBe("LOADING");
    expect(load).not.toHaveBeenCalled();
  });

  it("answers UNAVAILABLE on failure and pauses before asking again", async () => {
    const load = jest.fn().mockRejectedValue(new Error("down"));
    const unavailable = { state: "UNAVAILABLE", value: null };
    expect(await cache.read("k", options, load)).toEqual(unavailable);
    expect(await cache.read("k", options, load)).toEqual(unavailable);
    expect(load).toHaveBeenCalledTimes(1);
    jest.advanceTimersByTime(SNAPSHOT_FAILURE_PAUSE_MS);
    await cache.read("k", options, load);
    expect(load).toHaveBeenCalledTimes(2);
  });

  it("answers LOADING when slow, sharing a single read", async () => {
    let finish: (value: string) => void = () => {};
    const load = jest.fn(
      () => new Promise<string>((resolve) => (finish = resolve)),
    );
    const first = cache.read("k", options, load);
    const second = cache.read("k", options, load);
    await jest.advanceTimersByTimeAsync(SNAPSHOT_WAIT_MS);
    expect((await first).state).toBe("LOADING");
    expect((await second).state).toBe("LOADING");
    expect(load).toHaveBeenCalledTimes(1);
    finish("done");
    await jest.advanceTimersByTimeAsync(1);
    expect((await cache.read("k", options, load)).value).toBe("done");
  });

  it("deletes expired and corrupted copies", async () => {
    const load = jest.fn().mockResolvedValue("v");
    store.set("wdsf:snapshot:k", "{broken");
    expect((await cache.read("k", options, load)).value).toBe("v");
    expect(redis.delete).toHaveBeenCalledWith("wdsf:snapshot:k");
    store.clear();
    jest.advanceTimersByTime(options.keepMs);
    load.mockResolvedValue("w");
    expect((await cache.read("k", options, load)).value).toBe("w");
  });

  it("bounds the copies kept in memory", async () => {
    const load = jest.fn().mockResolvedValue("v");
    for (let i = 0; i <= SNAPSHOT_MEMORY_ENTRIES; i++) {
      await cache.read(`k${i}`, options, load);
    }
    store.clear();
    load.mockClear();
    await cache.read(`k${SNAPSHOT_MEMORY_ENTRIES}`, options, load);
    expect(load).not.toHaveBeenCalled();
    await cache.read("k0", options, load);
    expect(load).toHaveBeenCalledTimes(1);
  });

  it("derives freshness from the value", async () => {
    const load = jest.fn().mockResolvedValue([]);
    const byValue = { freshMs: (v: number[]) => v.length, keepMs: 1_000_000 };
    await cache.read("k", byValue, load);
    await cache.read("k", byValue, load);
    expect(load).toHaveBeenCalledTimes(2);
  });
});
