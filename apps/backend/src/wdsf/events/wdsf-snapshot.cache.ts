import { Injectable, Logger } from "@nestjs/common";
import { RedisService } from "../../redis/redis.service";
import { getErrorMessage } from "../../utils/error.utils";

export type WdsfSnapshotState = "READY" | "LOADING" | "UNAVAILABLE";

export type WdsfSnapshot<T> =
  | { state: "READY"; value: T }
  | { state: "LOADING" | "UNAVAILABLE"; value: null };

export interface SnapshotOptions<T> {
  /** Age from which a copy is refreshed (the old one is still served). */
  freshMs: number | ((value: T) => number);
  /**
   * Age from which a copy is too old to be served at once: the refresh is
   * awaited, the copy only serves if it is late or fails.
   */
  staleMs?: number;
  /** Age from which a copy is deleted. */
  keepMs: number;
  /** Refuses to start a new read for now (answer: LOADING). */
  canStart?: () => boolean;
}

interface Entry {
  at: number;
  value: unknown;
}

const KEY_PREFIX = "wdsf:snapshot:";
/** Longest wait of a request; the read goes on and the client asks again. */
export const SNAPSHOT_WAIT_MS = 15_000;
/** After a failure, WDSF is left alone this long for the same data. */
export const SNAPSHOT_FAILURE_PAUSE_MS = 60_000;
/** Copies kept in memory, for when Redis is asleep or down. */
export const SNAPSHOT_MEMORY_ENTRIES = 20;

/**
 * Read-through copies of WDSF data (#1185). Read on demand only, never by a
 * cron: the backend scales to zero. A slow or failing WDSF never fails the
 * request: the answer says LOADING or UNAVAILABLE instead.
 */
@Injectable()
export class WdsfSnapshotCache {
  private readonly logger = new Logger(WdsfSnapshotCache.name);
  private readonly memory = new Map<string, Entry>();
  private readonly inFlight = new Map<string, Promise<unknown>>();
  private readonly failedAt = new Map<string, number>();

  constructor(private readonly redisService: RedisService) {}

  async read<T>(
    key: string,
    options: SnapshotOptions<T>,
    load: () => Promise<T>,
  ): Promise<WdsfSnapshot<T>> {
    const entry = await this.stored(key, options.keepMs);
    const value = entry ? (entry.value as T) : null;
    if (entry && value !== null) {
      const freshMs =
        typeof options.freshMs === "function"
          ? options.freshMs(value)
          : options.freshMs;
      if (Date.now() - entry.at < freshMs) return { state: "READY", value };
    }

    const failedAt = this.failedAt.get(key);
    const paused =
      failedAt !== undefined &&
      Date.now() - failedAt < SNAPSHOT_FAILURE_PAUSE_MS;
    const busy =
      !paused && !this.inFlight.has(key) && options.canStart?.() === false;
    const refresh =
      paused || busy ? null : this.refresh(key, options.keepMs, load);

    if (entry && value !== null) {
      const tooOld =
        options.staleMs !== undefined &&
        Date.now() - entry.at >= options.staleMs;
      if (!refresh || !tooOld) return { state: "READY", value };
      const latest = await this.waitFor(refresh);
      return latest.state === "READY" ? latest : { state: "READY", value };
    }
    if (busy) return { state: "LOADING", value: null };
    if (!refresh) return { state: "UNAVAILABLE", value: null };
    return this.waitFor(refresh);
  }

  private async waitFor<T>(
    refresh: Promise<T | null>,
  ): Promise<WdsfSnapshot<T>> {
    let timer: NodeJS.Timeout | undefined;
    const late = new Promise<"late">((resolve) => {
      timer = setTimeout(() => resolve("late"), SNAPSHOT_WAIT_MS);
    });
    const outcome = await Promise.race([refresh, late]);
    clearTimeout(timer);
    if (outcome === "late") return { state: "LOADING", value: null };
    if (outcome === null) return { state: "UNAVAILABLE", value: null };
    return { state: "READY", value: outcome };
  }

  /** One read at a time per key. Never rejects: null when it failed. */
  private refresh<T>(
    key: string,
    keepMs: number,
    load: () => Promise<T>,
  ): Promise<T | null> {
    const running = this.inFlight.get(key);
    if (running) return running as Promise<T | null>;
    const run = (async () => {
      try {
        const value = await load();
        await this.store(key, { at: Date.now(), value }, keepMs);
        this.failedAt.delete(key);
        return value;
      } catch (error: unknown) {
        this.logger.warn(
          `WDSF read "${key.split("#")[0]}" failed: ${getErrorMessage(error)}`,
        );
        this.rememberFailure(key);
        return null;
      } finally {
        this.inFlight.delete(key);
      }
    })();
    this.inFlight.set(key, run);
    return run;
  }

  private rememberFailure(key: string): void {
    const now = Date.now();
    for (const [other, at] of this.failedAt) {
      if (now - at >= SNAPSHOT_FAILURE_PAUSE_MS) this.failedAt.delete(other);
    }
    this.failedAt.set(key, now);
  }

  private async stored(key: string, keepMs: number): Promise<Entry | null> {
    const inMemory = this.memory.get(key);
    if (inMemory) {
      if (Date.now() - inMemory.at < keepMs) return inMemory;
      this.memory.delete(key);
    }
    const raw = await this.redisService.get(KEY_PREFIX + key);
    if (!raw) return null;
    try {
      const entry = JSON.parse(raw) as Entry;
      this.remember(key, entry);
      return entry;
    } catch {
      await this.redisService.delete(KEY_PREFIX + key);
      return null;
    }
  }

  private async store(
    key: string,
    entry: Entry,
    keepMs: number,
  ): Promise<void> {
    this.remember(key, entry);
    await this.redisService.set(
      KEY_PREFIX + key,
      JSON.stringify(entry),
      Math.ceil(keepMs / 1000),
    );
  }

  private remember(key: string, entry: Entry): void {
    this.memory.delete(key);
    this.memory.set(key, entry);
    if (this.memory.size > SNAPSHOT_MEMORY_ENTRIES) {
      const oldest = this.memory.keys().next().value;
      if (oldest !== undefined) this.memory.delete(oldest);
    }
  }
}
