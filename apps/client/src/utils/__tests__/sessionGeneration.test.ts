import { clearTokens, setTokens } from "../../api/tokenStore";
import {
  currentSessionGeneration,
  isSameSession,
  sessionConfig,
} from "../sessionGeneration";

describe("sessionGeneration (#892)", () => {
  it("is the same session until the identity changes", async () => {
    const startedIn = currentSessionGeneration();
    expect(isSameSession(startedIn)).toBe(true);

    await clearTokens();

    expect(isSameSession(startedIn)).toBe(false);
    expect(isSameSession(currentSessionGeneration())).toBe(true);
  });

  it("an unknown start (no mutation context) counts as another session", () => {
    expect(isSameSession(undefined)).toBe(false);
  });

  it("refuses a generation recorded while an identity change was under way (#902)", async () => {
    let during: number | undefined;
    await setTokens({ authToken: "a", refreshToken: "r" }, async () => {
      during = currentSessionGeneration();
      expect(isSameSession(during)).toBe(false);
    });
    expect(during! % 2).toBe(1);
    expect(isSameSession(during)).toBe(false);
    expect(isSameSession(currentSessionGeneration())).toBe(true);
  });

  it("builds the request config binding a request to a generation (#902)", () => {
    expect(sessionConfig(4)).toEqual({ _sessionGeneration: 4 });
    expect(sessionConfig(undefined)).toEqual({});
  });
});
