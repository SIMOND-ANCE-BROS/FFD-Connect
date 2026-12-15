import { subjectOf } from "../jwtSubject";

/** Unsigned JWT with the given payload: only `sub` is read. */
const jwt = (payload: object) =>
  `h.${btoa(JSON.stringify(payload)).replace(/=+$/, "")}.s`;

describe("subjectOf", () => {
  it("reads the subject of a JWT", () => {
    expect(subjectOf(jwt({ sub: "user-a" }))).toBe("user-a");
  });

  it.each([
    ["no token", undefined],
    ["no payload", "not-a-jwt"],
    ["a payload that is not JSON", "h.@@@.s"],
    ["no subject", jwt({ iat: 1 })],
    ["an empty subject", jwt({ sub: "" })],
    ["a non-string subject", jwt({ sub: 42 })],
  ])("is undefined with %s", (_label, token) => {
    expect(subjectOf(token)).toBeUndefined();
  });
});
