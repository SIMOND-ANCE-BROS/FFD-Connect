import { currentSeason, isEditableSeason } from "./membership-season";

describe("membership season (#647)", () => {
  it.each([
    ["2027-08-31T21:59:59.999Z", 2026], // 23:59 in Paris
    ["2027-08-31T22:00:00.000Z", 2027], // midnight, September 1 in Paris
    ["2027-12-31T23:30:00.000Z", 2027],
    ["2028-01-15T12:00:00.000Z", 2027],
  ])("%s belongs to season %i", (instant, season) => {
    expect(currentSeason(new Date(instant))).toBe(season);
  });

  it("only the season in progress and the next one can be prepared", () => {
    const now = new Date("2027-06-15T12:00:00.000Z"); // season 2026
    expect(
      [2025, 2026, 2027, 2028].filter((s) => isEditableSeason(s, now)),
    ).toEqual([2026, 2027]);
  });
});
