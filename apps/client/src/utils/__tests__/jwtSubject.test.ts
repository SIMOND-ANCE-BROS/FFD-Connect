import { subjectOf, supportActorOf } from "../jwtSubject";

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

describe("supportActorOf (#914)", () => {
  it("reads the support access marker of a JWT", () => {
    expect(supportActorOf(jwt({ sub: "u", impersonatedBy: "admin-1" }))).toBe(
      "admin-1",
    );
  });

  it.each([
    ["a regular session", jwt({ sub: "u" })],
    ["an empty marker", jwt({ sub: "u", impersonatedBy: "" })],
    ["a payload that is not an object", `h.${btoa("42")}.s`],
    ["no token", undefined],
  ])("is undefined with %s", (_label, token) => {
    expect(supportActorOf(token)).toBeUndefined();
  });
});
