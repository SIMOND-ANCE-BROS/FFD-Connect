import * as SecureStore from "expo-secure-store";
import type {
  PersistedClient,
  Persister,
} from "@tanstack/react-query-persist-client";

import {
  clearTokens,
  setTokens,
  switchToImpersonation,
} from "../../api/tokenStore";
import {
  cacheIdentityOf,
  identityBoundPersister,
  markQueryCachePurged,
} from "../identityBoundPersister";

/** Unsigned JWT with the given payload: only its claims are read. */
const jwt = (payload: object) =>
  `h.${btoa(JSON.stringify(payload)).replace(/=+$/, "")}.s`;

const tokenOf = (sub: string) => jwt({ sub });

/** Login, purging the cache inside the identity change like AuthService. */
const signIn = (sub: string) =>
  setTokens(
    { authToken: tokenOf(sub), refreshToken: `refresh-${sub}` },
    async () => markQueryCachePurged(),
  );

/** In-memory stand-in for the AsyncStorage persister: one stored copy. */
function memoryPersister() {
  const box: { stored: PersistedClient | undefined } = { stored: undefined };
  const persister: Persister = {
    persistClient: jest.fn(async (client: PersistedClient) => {
      box.stored = client;
    }),
    restoreClient: jest.fn(async () => box.stored),
    removeClient: jest.fn(async () => {
      box.stored = undefined;
    }),
  };
  return { box, persister };
}

const copy = (marker: string): PersistedClient => ({
  timestamp: Date.now(),
  buster: "",
  clientState: {
    mutations: [],
    queries: [
      {
        queryKey: ["profile"],
        queryHash: '["profile"]',
        state: {
          data: marker,
          dataUpdateCount: 1,
          dataUpdatedAt: Date.now(),
          error: null,
          errorUpdateCount: 0,
          errorUpdatedAt: 0,
          fetchFailureCount: 0,
          fetchFailureReason: null,
          fetchMeta: null,
          isInvalidated: false,
          status: "success",
          fetchStatus: "idle",
        },
      },
    ],
  },
});

describe("cacheIdentityOf (#914)", () => {
  it("names the account of the access token", () => {
    expect(cacheIdentityOf(tokenOf("user-a"))).toBe("user:user-a");
  });

  it("tells a support access apart from the account's own session", () => {
    expect(
      cacheIdentityOf(jwt({ sub: "user-a", impersonatedBy: "admin-1" })),
    ).toBe("user:user-a|support:admin-1");
  });

  it("has a tag of its own without a session", () => {
    expect(cacheIdentityOf(undefined)).toBe("none");
    expect(cacheIdentityOf("not-a-jwt")).toBe("none");
  });
});

describe("identityBoundPersister (#914)", () => {
  beforeEach(() => {
    // Fake keychain: the real token store reads the identity from it.
    const keychain = new Map<string, string>();
    (SecureStore.getItemAsync as jest.Mock).mockImplementation(
      async (k: string) => keychain.get(k) ?? null,
    );
    (SecureStore.setItemAsync as jest.Mock).mockImplementation(
      async (k: string, v: string) => {
        keychain.set(k, v);
      },
    );
    (SecureStore.deleteItemAsync as jest.Mock).mockImplementation(
      async (k: string) => {
        keychain.delete(k);
      },
    );
  });

  afterEach(() => clearTokens());

  it("restores the copy written by the same account", async () => {
    await signIn("user-a");
    const { persister: inner } = memoryPersister();
    await identityBoundPersister(inner).persistClient(copy("A"));

    // Restart: a fresh persister reads the same storage.
    const restored = await identityBoundPersister(inner).restoreClient();

    expect(restored?.clientState.queries[0].state.data).toBe("A");
    // Handed back with the buster React Query expects (none configured).
    expect(restored?.buster).toBe("");
  });

  it("never restores a copy persisted by another account (app killed mid-switch)", async () => {
    await signIn("user-a");
    const { box, persister: inner } = memoryPersister();
    await identityBoundPersister(inner).persistClient(copy("A"));

    // Tokens switched to B, app killed before the cache purge ran.
    await signIn("user-b");
    const restored = await identityBoundPersister(inner).restoreClient();

    expect(restored).toBeUndefined();
    expect(inner.removeClient).toHaveBeenCalled();
    expect(box.stored).toBeUndefined();
  });

  it("never restores a support access copy into the target's own session", async () => {
    await signIn("admin-1");
    const { persister: inner } = memoryPersister();
    await switchToImpersonation(
      jwt({ sub: "user-a", impersonatedBy: "admin-1" }),
    );
    markQueryCachePurged();
    await identityBoundPersister(inner).persistClient(copy("support"));

    await signIn("user-a");

    expect(await identityBoundPersister(inner).restoreClient()).toBeUndefined();
  });

  it("never writes the admin's cache under a support access tag before the purge", async () => {
    await signIn("admin-1");
    const { box, persister: inner } = memoryPersister();
    const persister = identityBoundPersister(inner);

    // Tokens switched, cache not purged yet: a cache event fires with the
    // admin's data still in memory.
    await switchToImpersonation(
      jwt({ sub: "user-a", impersonatedBy: "admin-1" }),
    );
    await persister.persistClient(copy("admin"));

    expect(box.stored).toBeUndefined();
    // App killed here: nothing of the admin's is restorable for the target.
    expect(await identityBoundPersister(inner).restoreClient()).toBeUndefined();

    // Once purged, the support access's own cache is written again.
    markQueryCachePurged();
    await persister.persistClient(copy("support"));
    expect(box.stored?.buster).toBe("user:user-a|support:admin-1");
  });

  it("never writes an account's cache under the next identity before the purge", async () => {
    await signIn("user-a");
    const { box, persister: inner } = memoryPersister();
    const persister = identityBoundPersister(inner);
    await persister.persistClient(copy("A"));

    // Logout: tokens cleared, then a cache event before the purge.
    await clearTokens();
    await persister.persistClient(copy("A, later"));

    // The last copy is still A's own, tagged A: not restorable signed out.
    expect(box.stored?.buster).toBe("user:user-a");
    expect(await identityBoundPersister(inner).restoreClient()).toBeUndefined();
  });

  it("counts a purge run inside a login for the identity being set", async () => {
    await clearTokens();
    markQueryCachePurged();
    const { box, persister: inner } = memoryPersister();

    await signIn("user-b");
    await identityBoundPersister(inner).persistClient(copy("B"));

    expect(box.stored?.buster).toBe("user:user-b");
  });

  it("never restores an account's copy once signed out", async () => {
    await signIn("user-a");
    const { persister: inner } = memoryPersister();
    await identityBoundPersister(inner).persistClient(copy("A"));

    await clearTokens();

    expect(await identityBoundPersister(inner).restoreClient()).toBeUndefined();
  });

  it("drops a copy written before the identity tag existed", async () => {
    await signIn("user-a");
    const { box, persister: inner } = memoryPersister();
    box.stored = copy("legacy");

    expect(await identityBoundPersister(inner).restoreClient()).toBeUndefined();
    expect(box.stored).toBeUndefined();
  });

  it("tags writes with the identity current at write time, not at mount", async () => {
    await signIn("user-a");
    const { box, persister: inner } = memoryPersister();
    const persister = identityBoundPersister(inner);
    await persister.persistClient(copy("A"));

    await signIn("user-b");
    await persister.persistClient(copy("B"));

    expect(box.stored?.buster).toBe("user:user-b");
  });

  it("reads the identity once per identity generation", async () => {
    await signIn("user-a");
    const readIdentity = jest.fn(async () => "user:user-a");
    const { persister: inner } = memoryPersister();
    const persister = identityBoundPersister(inner, readIdentity);

    await persister.persistClient(copy("1"));
    await persister.persistClient(copy("2"));
    expect(readIdentity).toHaveBeenCalledTimes(1);

    await signIn("user-a");
    await persister.persistClient(copy("3"));
    expect(readIdentity).toHaveBeenCalledTimes(2);
  });

  it("skips a write whose identity changed while it was read", async () => {
    await signIn("user-a");
    let release!: (identity: string) => void;
    const readIdentity = jest.fn(
      () => new Promise<string>((resolve) => (release = resolve)),
    );
    const { box, persister: inner } = memoryPersister();
    const write = identityBoundPersister(inner, readIdentity).persistClient(
      copy("A"),
    );

    await signIn("user-b");
    release("user:user-a");
    await write;

    expect(box.stored).toBeUndefined();
  });

  it("skips a write when the token store is unreadable, then retries the read", async () => {
    await signIn("user-a");
    const readIdentity = jest
      .fn<Promise<string>, []>()
      .mockRejectedValueOnce(new Error("locked"))
      .mockResolvedValue("user:user-a");
    const { box, persister: inner } = memoryPersister();
    const persister = identityBoundPersister(inner, readIdentity);

    await persister.persistClient(copy("1"));
    expect(box.stored).toBeUndefined();

    await persister.persistClient(copy("2"));
    expect(box.stored?.buster).toBe("user:user-a");
  });

  it("restores nothing but keeps the copy when the identity is unreadable", async () => {
    await signIn("user-a");
    const { box, persister: inner } = memoryPersister();
    box.stored = { ...copy("A"), buster: "user:user-a" };
    const persister = identityBoundPersister(inner, () =>
      Promise.reject(new Error("locked")),
    );

    expect(await persister.restoreClient()).toBeUndefined();
    expect(inner.removeClient).not.toHaveBeenCalled();
  });
});
