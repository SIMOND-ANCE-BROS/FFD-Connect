import {
  issueRestoreChallenge,
  readRestoreChallenge,
  RESTORE_CHALLENGE_TTL_MS,
} from "./restore-key-challenge";

const SECRET = "test-secret-key-for-ci-min-32-chars!!";
const NOW = Date.UTC(2027, 0, 1);
const encode = (bytes: Uint8Array) => Buffer.from(bytes).toString("base64url");

describe("restore key challenges (#1557)", () => {
  const challenge = encode(issueRestoreChallenge(SECRET, "session", NOW));

  it("gives back the issue date until it expires", () => {
    const last = NOW + RESTORE_CHALLENGE_TTL_MS;
    expect(readRestoreChallenge(SECRET, "session", challenge, last)).toEqual(
      new Date(NOW),
    );
    expect(
      readRestoreChallenge(SECRET, "session", challenge, last + 1),
    ).toBeNull();
  });

  it("is never twice the same", () => {
    expect(encode(issueRestoreChallenge(SECRET, "session", NOW))).not.toBe(
      challenge,
    );
  });

  it("is worth nothing for another purpose, account or server", () => {
    expect(
      readRestoreChallenge(SECRET, "register:u1", challenge, NOW),
    ).toBeNull();
    const mine = encode(issueRestoreChallenge(SECRET, "register:u1", NOW));
    expect(readRestoreChallenge(SECRET, "register:u2", mine, NOW)).toBeNull();
    expect(
      readRestoreChallenge(`${SECRET}x`, "session", challenge, NOW),
    ).toBeNull();
  });

  it("refuses a postponed date and anything malformed", () => {
    const bytes = Buffer.from(challenge, "base64url");
    bytes.writeBigUInt64BE(BigInt(NOW + 1), 0);
    expect(
      readRestoreChallenge(SECRET, "session", encode(bytes), NOW),
    ).toBeNull();
    expect(readRestoreChallenge(SECRET, "session", "", NOW)).toBeNull();
    expect(readRestoreChallenge(SECRET, "session", "AAAA", NOW)).toBeNull();
  });

  it.each([{ length: 1e9 }, [1, 2], 5, null, undefined])(
    "refuses %p without reading it",
    (value) => {
      const from = jest.spyOn(Buffer, "from");
      expect(readRestoreChallenge(SECRET, "session", value, NOW)).toBeNull();
      expect(from).not.toHaveBeenCalled();
      from.mockRestore();
    },
  );
});
