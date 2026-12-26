import { matchesSearch } from "../searchText";

describe("matchesSearch", () => {
  it("ignores case and accents on both sides", () => {
    expect(matchesSearch(" norvege ", "Oslo, Norvège")).toBe(true);
    expect(matchesSearch("trophée", "TROPHEE DES SENIORS")).toBe(true);
  });

  it("matches everything for an empty search", () => {
    expect(matchesSearch("  ", "x")).toBe(true);
  });

  it("looks in every text and skips the missing ones", () => {
    expect(matchesSearch("riga", null, undefined, "Riga")).toBe(true);
    expect(matchesSearch("riga", "Oslo", null)).toBe(false);
  });
});
