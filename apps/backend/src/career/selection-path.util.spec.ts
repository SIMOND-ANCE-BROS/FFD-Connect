import { EventKind, EventType } from "@prisma/client";
import {
  buildSelectionPath,
  isRegionalChampionship,
  type SelectionEntry,
} from "./selection-path.util";

const seasonStart = new Date("2026-08-31T22:00:00Z");
const cup = (n: number, date: string) => ({
  id: `cup-${n}`,
  title: `Coupe de France ${n}`,
  date: new Date(date),
});
const cups = [cup(3, "2026-11-14"), cup(2, "2026-05-16"), cup(1, "2026-02-07")];

const entry = (
  over: {
    category?: string;
    ageGroup?: string;
    eventType?: EventType;
    eventKind?: EventKind | null;
    proof?: SelectionEntry["proof"];
    competition?: Partial<SelectionEntry["competition"]>;
  } = {},
): SelectionEntry => ({
  proof: over.proof ?? "PLAYED",
  event: {
    category: over.category ?? "Latin",
    ageGroup: over.ageGroup ?? "Adulte",
    eventType: over.eventType ?? EventType.COUPLE,
    eventKind: over.eventKind ?? null,
  },
  competition: {
    id: "c1",
    title: "Open de Lyon",
    date: new Date("2026-10-10"),
    majorSubType: null,
    ...over.competition,
  },
});

const regional = {
  id: "reg",
  title: "Championnat Régional AURA",
  date: new Date("2027-01-23"),
};

const build = (entries: SelectionEntry[]) =>
  buildSelectionPath({ seasonLabel: "2026-2027", seasonStart, cups, entries });

describe("isRegionalChampionship", () => {
  it.each([
    ["Championnat Régional Île-de-France", null, true],
    ["CHAMPIONNATS REGIONAUX LATINES", null, true],
    ["Championnat interrégional Ouest", null, true],
    ["Championnat de France Latines", null, false],
    ["Trophée régional", null, false],
    // The organiser's choice wins over the title.
    ["Gala de printemps", "CHAMPIONNAT_REGIONAL", true],
    ["Championnat régional", "CRITERIUMS_NATIONAUX", false],
  ])("%s (%s) → %s", (title, majorSubType, expected) => {
    expect(isRegionalChampionship({ title, majorSubType })).toBe(expected);
  });
});

describe("buildSelectionPath (règlement sportif 2025, art. 15 et 16)", () => {
  it("has no track without any couple event this season", () => {
    expect(build([])).toEqual({
      season: "2026-2027",
      rulesYear: 2025,
      tracks: [],
    });
  });

  it("follows the regional championship and the last three cups", () => {
    const { tracks } = build([
      entry({ competition: regional, proof: "REGISTERED" }),
      entry({ competition: cups[0] }),
      entry({ competition: cups[2] }),
    ]);
    expect(tracks).toHaveLength(1);
    expect(tracks[0]).toMatchObject({
      discipline: "Latin",
      ageGroup: "Adulte",
      regional: "REGISTERED",
      cups: { counted: 2 },
    });
    expect(tracks[0].cups?.latest.map((c) => c.step)).toEqual([
      "PLAYED",
      "NONE",
      "PLAYED",
    ]);
  });

  it("a played event wins over its registration", () => {
    const { tracks } = build([
      entry({ competition: regional, proof: "REGISTERED" }),
      entry({ competition: regional, proof: "PLAYED" }),
    ]);
    expect(tracks[0].regional).toBe("PLAYED");
  });

  it.each(["Juvénile I", "Juvénile II", "Junior I"])(
    "%s: the regional championship is enough",
    (ageGroup) => {
      expect(build([entry({ ageGroup })]).tracks[0].cups).toBeNull();
    },
  );

  it("Junior II: a single cup result counts", () => {
    const { tracks } = build([entry({ ageGroup: "Junior II" })]);
    expect(tracks[0].cups?.counted).toBe(1);
  });

  it("Senior V: Standards only", () => {
    const { tracks } = build([
      entry({ ageGroup: "Senior V" }),
      entry({ ageGroup: "Senior V", category: "Standard" }),
    ]);
    expect(tracks.map((t) => t.discipline)).toEqual(["Standard"]);
  });

  it("ignores solos, opens, ten dances and unknown age groups", () => {
    expect(
      build([
        entry({ eventType: EventType.SOLO }),
        entry({ eventKind: EventKind.OPEN }),
        entry({ category: "Ten Dance" }),
        entry({ ageGroup: "Toutes" }),
      ]).tracks,
    ).toEqual([]);
  });

  it("a regional championship of last season does not count", () => {
    const { tracks } = build([
      entry(),
      entry({ competition: { ...regional, date: new Date("2026-01-24") } }),
    ]);
    expect(tracks[0].regional).toBe("NONE");
  });

  it("drops an age group left last season, keeps one track per age group", () => {
    const { tracks } = build([
      entry({ ageGroup: "Youth", competition: cups[1] }),
      entry({ ageGroup: "Espoir" }),
      entry({ ageGroup: "Adulte" }),
    ]);
    expect(tracks.map((t) => t.ageGroup)).toEqual(["Adulte", "Espoir"]);
  });
});
