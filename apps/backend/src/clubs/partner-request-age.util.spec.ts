import { becameAdultToMinorRequest } from "./partner-request-age.util";

const day = (iso: string) => new Date(`${iso}T00:00:00Z`);

describe("becameAdultToMinorRequest (#875)", () => {
  // Requester 18 on 2026-06-10, partner 18 on 2027-03-01.
  const request = {
    createdAt: day("2026-05-01"),
    requester: { birthDate: day("2008-06-10") },
    partner: { birthDate: day("2009-03-01") },
  };

  it.each([
    ["the day before the requester's majority", "2026-06-09", false],
    ["on that day", "2026-06-10", true],
    ["once the partner is an adult too (it does not come back)", "2028", true],
  ])("%s", (_label, now, expected) => {
    const at = now.length === 4 ? day(`${now}-01-01`) : day(now);
    expect(becameAdultToMinorRequest(request, at)).toBe(expected);
  });

  it.each([
    ["the partner came of age first", "2008-06-10", "2008-01-01"],
    ["the partner's age is unknown", "2008-06-10", null],
    ["both were adults when it was sent", "1990-01-01", "1991-01-01"],
  ])("stays open: %s", (_label, requester, partner) => {
    expect(
      becameAdultToMinorRequest(
        {
          ...request,
          requester: { birthDate: day(requester) },
          partner: { birthDate: partner ? day(partner) : null },
        },
        day("2028-01-01"),
      ),
    ).toBe(false);
  });

  it("sent when the partner was a minor by an adult who had no birth date then", () => {
    expect(
      becameAdultToMinorRequest(
        { ...request, requester: { birthDate: null } },
        day("2028-01-01"),
      ),
    ).toBe(true);
  });
});
