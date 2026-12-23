import {
  competitionCountLabel,
  competitionTitle,
  countryLabel,
  formatWdsfDay,
  formatWdsfRange,
  matchesSearch,
  placeLabel,
  wdsfStatusLabel,
} from "../wdsf";

describe("wdsf helpers", () => {
  it.each([
    ["2026-12-05", "2026-12-05", "5 décembre 2026"],
    ["2026-12-04", "2026-12-06", "Du 4 au 6 décembre 2026"],
    ["2026-10-30", "2026-11-01", "Du 30 octobre au 1 novembre 2026"],
    ["2026-12-31", "2027-01-02", "Du 31 décembre 2026 au 2 janvier 2027"],
  ])("formats %s to %s", (start, end, expected) => {
    expect(formatWdsfRange(start, end)).toBe(expected);
  });

  it("keeps the calendar day whatever the phone's time zone", () => {
    expect(formatWdsfDay("2026-12-05")).toBe("samedi 5 décembre 2026");
  });

  it("names countries in French when known", () => {
    expect(countryLabel("Germany")).toBe("Allemagne");
    expect(countryLabel("China, People's Republic of")).toBe("Chine");
    expect(countryLabel("Atlantis")).toBe("Atlantis");
    expect(placeLabel({ city: "Paris", country: "France" })).toBe(
      "Paris, France",
    );
    expect(placeLabel({ city: "Paris", country: "" })).toBe("Paris");
  });

  it("searches without case nor accents", () => {
    expect(matchesSearch(" norvege ", "Oslo, Norvège")).toBe(true);
    expect(matchesSearch("", "x")).toBe(true);
    expect(matchesSearch("riga", "Oslo", "Norway")).toBe(false);
  });

  it("never calls a past competition upcoming", () => {
    const now = new Date("2026-12-23T11:00:00Z");
    const label = (date: string, status: "SCHEDULED" | "RESULTS") =>
      wdsfStatusLabel({ date, status }, now);
    expect(label("2026-12-22", "SCHEDULED")).toBe("Classement non publié");
    expect(label("2026-12-23", "SCHEDULED")).toBe("À venir");
    expect(label("2026-12-22", "RESULTS")).toBe("Classement disponible");
  });

  it.each([
    [
      "WDSF Open Latin Youth in Trencin - Slovakia on 12/12/2026",
      "WDSF Open Latin Youth",
    ],
    ["Juvenile Cha Cha", "Juvenile Cha Cha"],
  ])("shortens %s", (name, expected) => {
    expect(competitionTitle(name)).toBe(expected);
  });

  it("counts competitions", () => {
    expect(competitionCountLabel(1)).toBe("1 épreuve");
    expect(competitionCountLabel(12)).toBe("12 épreuves");
  });
});
