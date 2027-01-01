import { CompetitionType, EventKind, EventType } from "@prisma/client";
import {
  buildLevelProgress,
  isNationalCriterium,
  pointsForResult,
  type LevelEntry,
} from "./level-progress.util";

const seasonStart = new Date("2026-08-31T22:00:00Z");

let counter = 0;
const entry = (
  over: Partial<Omit<LevelEntry, "competition">> & {
    competition?: Partial<LevelEntry["competition"]>;
  } = {},
): LevelEntry => {
  counter += 1;
  return {
    eventId: `event-${counter}`,
    category: "Latin",
    ageGroup: "Adulte",
    level: "Avancé",
    eventType: EventType.COUPLE,
    eventKind: EventKind.CLASSIFICATRICE,
    result: { ranking: 1, totalParticipants: 10 },
    ...over,
    competition: {
      id: `comp-${counter}`,
      title: "Trophée de Metz",
      date: new Date("2026-11-14T00:00:00Z"),
      majorSubType: null,
      competitionType: CompetitionType.NATIONALE,
      ...over.competition,
    },
  };
};

const build = (
  level: string,
  entries: LevelEntry[],
  over: { passport?: string | null; coupleSince?: Date | null } = {},
) =>
  buildLevelProgress({
    profile: {
      levels: { Latin: level, Standard: null },
      passports: { Latin: over.passport ?? null, Standard: null },
    },
    entries,
    seasonStart,
    coupleSince: over.coupleSince ?? null,
  }).tracks;

const conditionsOf = (tracks: ReturnType<typeof build>) =>
  Object.fromEntries(
    tracks[0].conditions.map((c) => [c.kind, `${c.current}/${c.target}`]),
  );

describe("pointsForResult (annexe 3)", () => {
  // place, couples, points written in the official table
  it.each([
    [1, 3, 70],
    [2, 3, 67],
    [3, 3, 63],
    [1, 7, 80],
    [4, 7, 68],
    [1, 8, 100],
    [13, 14, 30],
    [3, 28, 108],
    [14, 28, 30],
    [20, 28, 22],
    [25, 28, 16],
    [2, 29, 124],
    [30, 56, 16],
    [40, 56, 14],
    [1, 112, 140],
    [1, 113, 150],
    [60, 113, 15],
    [113, 120, 12],
  ])("place %i of %i couples: %i points", (place, couples, points) => {
    expect(pointsForResult(place, couples)).toBe(points);
  });

  it("gives a couple dancing alone the points of the second place", () => {
    expect(pointsForResult(1, 1)).toBe(67);
  });

  it.each([
    [0, 5],
    [6, 5],
    [1.5, 5],
    [1, 0],
  ])("refuses place %p of %p", (place, couples) => {
    expect(pointsForResult(place, couples)).toBeNull();
  });
});

describe("isNationalCriterium", () => {
  it.each([
    ["Critérium National Latines", null, true],
    ["CRITÉRIUMS NATIONAUX 2027", null, true],
    ["Critérium régional", null, false],
    ["Trophée", "CRITERIUMS_NATIONAUX", true],
    ["Critérium National", "CHAMPIONNAT_REGIONAL", false],
  ])("%s / %s: %s", (title, majorSubType, expected) => {
    expect(isNationalCriterium({ title, majorSubType })).toBe(expected);
  });
});

describe("buildLevelProgress (art. 3)", () => {
  it("beginner: one event this season and the green passport", () => {
    const old = entry({
      level: "Débutant",
      competition: { date: new Date("2026-05-01T00:00:00Z") },
    });
    expect(
      conditionsOf(build("Débutant", [old], { passport: "VERT" })),
    ).toEqual({ EVENTS: "0/1", PASSPORT: "1/1" });
    const tracks = build("Débutant", [old, entry({ level: "Débutant" })], {
      passport: "ORANGE",
    });
    expect(tracks[0].nextLevel).toBe("Intermédiaire");
    expect(conditionsOf(tracks)).toEqual({ EVENTS: "1/1", PASSPORT: "0/1" });
  });

  it("intermediate: ten events, one criterium, the violet passport", () => {
    const level = "Intermédiaire";
    const tracks = build(
      level,
      [
        entry({ level }),
        entry({
          level,
          eventKind: EventKind.MAJEURE,
          competition: { title: "Critérium National Standards" },
        }),
        // Ignored: another major event, an open, a solo, another level.
        entry({ level, eventKind: EventKind.MAJEURE }),
        entry({ level, eventKind: EventKind.OPEN }),
        entry({ level, eventType: EventType.SOLO }),
        entry({ level: "Avancé" }),
        entry({ level, category: "Standard" }),
      ],
      { passport: "ROUGE" },
    );
    expect(conditionsOf(tracks)).toEqual({
      EVENTS: "2/10",
      CRITERIUM: "1/1",
      PASSPORT: "1/1",
    });
  });

  it("counts an event once when it has a check-in and a result", () => {
    const level = "Intermédiaire";
    const played = entry({ level });
    expect(
      conditionsOf(build(level, [{ ...played, result: null }, played])).EVENTS,
    ).toBe("1/10");
  });

  it("advanced: adds the points, national competitions only", () => {
    const tracks = build("Avancé", [
      entry(), // 100
      entry({ result: { ranking: 3, totalParticipants: 20 } }), // 108
      entry({ result: { ranking: 3, totalParticipants: null } }),
      entry({ result: null }),
      entry({ competition: { competitionType: CompetitionType.PROXIMITE } }),
    ]);
    expect(conditionsOf(tracks)).toEqual({
      POINTS: "208/750",
      CRITERIUM: "0/1",
      PASSPORT: "0/1",
    });
    expect(tracks[0].resultsWithoutPoints).toBe(1);
  });

  it("advanced: points start again with a new partner", () => {
    const coupleSince = new Date("2026-12-01T00:00:00Z");
    const tracks = build("Avancé", [entry()], { coupleSince });
    expect(conditionsOf(tracks).POINTS).toBe("0/750");
    expect(tracks[0].pointsSince).toBe(coupleSince.toISOString());
  });

  it("advanced: last season's criterium no longer counts", () => {
    const tracks = build("Avancé", [
      entry({
        competition: {
          title: "Critérium National",
          date: new Date("2026-03-01T00:00:00Z"),
        },
      }),
    ]);
    expect(conditionsOf(tracks).CRITERIUM).toBe("0/1");
  });

  it.each([
    ["the top level", "International", "Adulte"],
    ["the cap of the age group", "Intermédiaire", "Junior I"],
    ["an advanced youth", "Avancé", "Youth"],
  ])("shows nothing above %s", (_name, level, ageGroup) => {
    expect(build(level, [entry({ level, ageGroup })])).toEqual([]);
  });

  it("shows nothing without a level or a recorded event", () => {
    expect(build("inconnu", [entry()])).toEqual([]);
    expect(build("Avancé", [])).toEqual([]);
  });
});
