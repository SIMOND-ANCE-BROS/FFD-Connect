import { UserRole } from "@prisma/client";
import {
  type PartnerSearchAccount,
  partnerSearchRefusal,
} from "./partner-search-eligibility";

const NOW = new Date("2026-12-28T12:00:00Z");

const LICENCE = {
  number: "T-1",
  validUntil: new Date("2027-08-31T00:00:00Z"),
};
/** Fictitious numbers in the federal grammar: the birth date comes first. */
const MINOR_NUMBER = "20120315-tes-ta01";
const ADULT_NUMBER = "19900315-tes-ta01";

const account = (
  over: Partial<PartnerSearchAccount> = {},
): PartnerSearchAccount => ({
  id: "u1",
  role: UserRole.LICENSEE,
  extraRoles: [],
  birthDate: new Date("1990-01-01T00:00:00Z"),
  ageGroup: "Adulte",
  license: LICENCE,
  partnerSearchSuspension: null,
  ...over,
});

describe("partnerSearchRefusal", () => {
  it("accepts an adult with a valid licence", () => {
    expect(partnerSearchRefusal(account(), NOW)).toBeNull();
  });

  it.each([
    ["a minor", { birthDate: new Date("2010-01-01T00:00:00Z") }, "MINOR"],
    [
      "a dancer whose 18th birthday is tomorrow",
      { birthDate: new Date("2008-12-29T00:00:00Z") },
      "MINOR",
    ],
    ["a youth age group", { ageGroup: "Junior II" }, "MINOR"],
    ["an unknown age", { birthDate: null }, "AGE_UNKNOWN"],
    ["no licence", { license: null }, "NO_VALID_LICENCE"],
    [
      "an expired licence",
      {
        license: {
          number: "T-1",
          validUntil: new Date("2026-08-31T00:00:00Z"),
        },
      },
      "NO_VALID_LICENCE",
    ],
    [
      "a suspended account",
      { partnerSearchSuspension: { userId: "u1" } },
      "SUSPENDED",
    ],
    ["a club account", { role: UserRole.CLUB }, "NOT_LICENSEE"],
  ])("refuses %s", (_label, over, refusal) => {
    expect(partnerSearchRefusal(account(over), NOW)).toBe(refusal);
  });

  it("refuses when the licence number says minor, whatever the account says", () => {
    const refusal = partnerSearchRefusal(
      account({ license: { ...LICENCE, number: MINOR_NUMBER } }),
      NOW,
    );
    expect(refusal).toBe("MINOR");
  });

  it("takes the licence number as proof when the account has no birth date", () => {
    const refusal = partnerSearchRefusal(
      account({
        birthDate: null,
        license: { ...LICENCE, number: ADULT_NUMBER },
      }),
      NOW,
    );
    expect(refusal).toBeNull();
  });
});
