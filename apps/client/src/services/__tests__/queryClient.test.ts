import AsyncStorage from "@react-native-async-storage/async-storage";
import {
  QUERY_CACHE_KEY,
  clearQueryCache,
  queryClient,
  shouldPersistQuery,
} from "../queryClient";
import { createAsyncStoragePersister } from "@tanstack/query-async-storage-persister";
import {
  identityBoundPersister,
  purgeAwareWrites,
} from "../identityBoundPersister";
import { runSessionEndCleanups } from "../sessionCleanup";

const seed = async (queryKey: readonly unknown[]) => {
  await queryClient.prefetchQuery({ queryKey, queryFn: () => ({ ok: true }) });
  const query = queryClient.getQueryCache().find({ queryKey, exact: true });
  if (!query) throw new Error("query not seeded");
  return query;
};

describe("queryClient — persistance et déconnexion", () => {
  afterEach(() => queryClient.clear());

  it("ne persiste jamais les propositions de correction", async () => {
    expect(shouldPersistQuery(await seed(["track-corrections", "mine"]))).toBe(
      false,
    );
    expect(
      shouldPersistQuery(await seed(["track-corrections", "admin", "PENDING"])),
    ).toBe(false);
  });

  it("ne persiste jamais l'état du renouvellement de licence (#268)", async () => {
    expect(shouldPersistQuery(await seed(["license-renewal", "status"]))).toBe(
      false,
    );
  });

  it("ne persiste jamais l'état de la preuve de licence (#987)", async () => {
    expect(shouldPersistQuery(await seed(["license-claim", "self"]))).toBe(
      false,
    );
  });

  it("ne persiste jamais l'état de l'accord parental (#61)", async () => {
    expect(shouldPersistQuery(await seed(["parental-consent", "self"]))).toBe(
      false,
    );
  });

  it("persiste les autres requêtes réussies (comportement par défaut)", async () => {
    expect(shouldPersistQuery(await seed(["notifications"]))).toBe(true);
  });

  it.each([
    ["career", "me", "partnerships", "self"],
    ["partner-requests", "me", "self"],
  ])("never writes partners' names to disk: %s (#1551)", async (...key) => {
    expect(shouldPersistQuery(await seed(key))).toBe(false);
  });

  it("keeps the career copy for a day only (#1542)", async () => {
    const query = await seed(["career-saved", "self"]);
    expect(shouldPersistQuery(query)).toBe(true);
    queryClient.setQueryData(
      ["career-saved", "self"],
      { ok: true },
      { updatedAt: Date.now() - 25 * 60 * 60 * 1000 },
    );
    expect(shouldPersistQuery(query)).toBe(false);
  });

  it("never writes WDSF rankings to disk (#1186)", async () => {
    expect(shouldPersistQuery(await seed(["wdsf", "results", 1]))).toBe(false);
  });

  it("vide le cache mémoire et la copie persistée", async () => {
    await seed(["notifications"]);
    await clearQueryCache();

    expect(queryClient.getQueryCache().getAll()).toHaveLength(0);
    expect(AsyncStorage.removeItem).toHaveBeenCalledWith(QUERY_CACHE_KEY);
  });

  it("cancels in-flight queries before clearing (#879)", async () => {
    const order: string[] = [];
    const cancel = jest
      .spyOn(queryClient, "cancelQueries")
      .mockImplementation(async () => {
        order.push("cancel");
      });
    const clear = jest.spyOn(queryClient, "clear").mockImplementation(() => {
      order.push("clear");
    });

    await clearQueryCache();

    expect(order).toEqual(["cancel", "clear"]);
    cancel.mockRestore();
    clear.mockRestore();
  });

  it("est branché sur la fin de session (déconnexion)", async () => {
    await seed(["track-corrections", "mine"]);
    (AsyncStorage.removeItem as jest.Mock).mockClear();

    await runSessionEndCleanups();

    expect(queryClient.getQueryCache().getAll()).toHaveLength(0);
    expect(AsyncStorage.removeItem).toHaveBeenCalledWith(QUERY_CACHE_KEY);
  });

  it("drops a write queued before the purge (#935)", async () => {
    const stored = new Map<string, string>();
    const inner = createAsyncStoragePersister({
      ...purgeAwareWrites({
        getItem: async (key) => stored.get(key) ?? null,
        setItem: async (key, value) => {
          stored.set(key, value);
        },
        removeItem: async (key) => {
          stored.delete(key);
        },
      }),
      key: "cache",
      throttleTime: 50,
    });
    const persister = identityBoundPersister(inner, async () => "user:a");
    const snapshot = (timestamp: number) => ({
      timestamp,
      buster: "",
      clientState: { mutations: [], queries: [] },
    });
    const settled = () => new Promise((resolve) => setTimeout(resolve, 120));

    await persister.persistClient(snapshot(1));
    expect(stored.get("cache")).toContain('"timestamp":1');

    // Still waiting for the throttle when the account's session ends.
    const queued = persister.persistClient(snapshot(2));
    await Promise.resolve();
    await clearQueryCache();
    stored.delete("cache");
    await queued;
    await settled();
    expect(stored.has("cache")).toBe(false);

    // The next session's cache is written as usual.
    await persister.persistClient(snapshot(3));
    await settled();
    expect(stored.get("cache")).toContain('"timestamp":3');
  });
});
