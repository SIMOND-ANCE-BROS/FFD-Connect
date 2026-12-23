import { ClubDisciplinesApi } from "../../services/api/club-disciplines-api";
import { runSessionEndCleanups } from "../../services/sessionCleanup";
import { isSameSession } from "../../utils/sessionGeneration";
import { useAuthStore } from "../auth.store";
import {
  hasCapability,
  useCapabilityStore,
  watchCapabilities,
} from "../capability.store";

jest.mock("../../services/api/club-disciplines-api", () => ({
  ClubDisciplinesApi: { getMyCapabilities: jest.fn() },
}));
jest.mock("../../utils/sessionGeneration", () => ({
  currentSessionGeneration: () => 0,
  isSameSession: jest.fn(() => true),
}));
jest.mock("../../utils/logger", () => ({
  createLogger: () => ({ warn: jest.fn() }),
}));

const getMine = ClubDisciplinesApi.getMyCapabilities as jest.Mock;
const sameSession = isSameSession as jest.Mock;
const current = () => useCapabilityStore.getState().capabilities;
const flush = () => new Promise((resolve) => setImmediate(resolve));

describe("capability store (#1026)", () => {
  beforeEach(() => {
    getMine.mockReset().mockResolvedValue(["COUPLE"]);
    sameSession.mockReturnValue(true);
    useCapabilityStore.setState({ capabilities: null });
    useAuthStore.setState({
      isLoggedIn: true,
      isGuest: false,
      impersonating: false,
      impersonatedName: null,
    });
  });

  it("hides nothing while unknown, then only what is missing", () => {
    expect(hasCapability(null, "PASSPORT")).toBe(true);
    expect(hasCapability(["COUPLE"], "COUPLE")).toBe(true);
    expect(hasCapability(["COUPLE"], "PASSPORT")).toBe(false);
    expect(hasCapability([], "COUPLE")).toBe(false);
  });

  it("loads the account's capabilities and keeps them on a failure", async () => {
    await useCapabilityStore.getState().load();
    expect(current()).toEqual(["COUPLE"]);
    getMine.mockRejectedValue(new Error("offline"));
    await useCapabilityStore.getState().load();
    expect(current()).toEqual(["COUPLE"]);
  });

  it.each([{ isLoggedIn: false }, { isGuest: true }])(
    "asks nothing for %p",
    async (auth) => {
      useAuthStore.setState(auth);
      await useCapabilityStore.getState().load();
      expect(getMine).not.toHaveBeenCalled();
    },
  );

  it("drops an answer that arrives after an identity change", async () => {
    sameSession.mockReturnValue(false);
    await useCapabilityStore.getState().load();
    expect(current()).toBeNull();
  });

  it("reloads at each identity switch and forgets at a session end", async () => {
    const stop = watchCapabilities();
    await flush();
    expect(getMine).toHaveBeenCalledTimes(1);

    await runSessionEndCleanups();
    expect(current()).toBeNull();
    useAuthStore.setState({ impersonating: true, impersonatedName: "X" });
    await flush();
    expect(getMine).toHaveBeenCalledTimes(2);
    expect(current()).toEqual(["COUPLE"]);

    stop();
    useAuthStore.setState({ impersonating: false });
    expect(getMine).toHaveBeenCalledTimes(2);
  });
});
