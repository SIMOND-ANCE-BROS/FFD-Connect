import { normalizeAliases, toAlias, toCode } from "./discipline-naming";

describe("discipline naming (#1027)", () => {
  it.each([
    ["10 danses", "10danses", "10_DANSES"],
    ["Rock'n'roll", "rocknroll", "ROCK_N_ROLL"],
    ["Théâtre & comédie !", "theatrecomedie", "THEATRE_COMEDIE"],
    ["★", "", ""],
  ])("%s", (label, alias, code) => {
    expect(toAlias(label)).toBe(alias);
    expect(toCode(label)).toBe(code);
  });

  it("drops blanks and duplicates", () => {
    expect(normalizeAliases(["Été", "ete", " - "])).toEqual(["ete"]);
  });
});
