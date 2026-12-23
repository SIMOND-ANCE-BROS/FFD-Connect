import {
  buildEvents,
  HIDDEN_NAME,
  toDay,
  toId,
  toRankingRow,
  toRows,
} from "./wdsf-events.mapper";

const competition = (over: Record<string, unknown> = {}) => ({
  id: 1,
  name: "World Open Latin Adult",
  date: "2026-12-05",
  discipline: "Latin",
  age: "Adult",
  competitionType: "World Open",
  status: "Closed",
  location: "Paris",
  country: "France",
  ...over,
});
const group = (over: Record<string, unknown> = {}) => ({
  id: 8805,
  location: "Paris",
  country: "France",
  startDate: "2026-12-04",
  endDate: "2026-12-06",
  ...over,
});

describe("buildEvents", () => {
  it("puts a competition into the event of its place and dates", () => {
    const events = buildEvents(
      [
        group({ id: "8700", startDate: "2026-10-01", endDate: "2026-10-02" }),
        group(),
      ],
      [competition({ location: "PARIS" })],
    );
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({
      id: "8805",
      city: "Paris",
      officialUrl: "https://www.worlddancesport.org/Events/8805",
      competitions: [{ id: 1, ageGroup: "Adult", status: "RESULTS" }],
    });
  });

  it("gathers competitions without a known event by place and day", () => {
    const events = buildEvents(
      [],
      [
        competition({ id: 1 }),
        competition({ id: 2 }),
        competition({ id: 3, date: "2026-12-06" }),
      ],
    );
    expect(events.map((e) => [e.id, e.competitions.length])).toEqual([
      ["c1", 2],
      ["c3", 1],
    ]);
    expect(events[0].officialUrl).toBeNull();
  });

  it("drops empty events, duplicates and unusable rows, sorts by date", () => {
    const events = buildEvents(
      [group({ id: 1, location: "Nowhere" }), group({ id: null }), group()],
      [
        competition({ id: 9, date: "2026-12-06" }),
        competition({ id: 7, date: "2026-12-04" }),
        competition({ id: 7 }),
        competition({ id: 8, date: null }),
        competition({ id: 5, location: "Oslo", date: "2026-01-02T00:00:00" }),
      ],
    );
    expect(events.map((e) => e.id)).toEqual(["c5", "8805"]);
    expect(events[1].competitions.map((c) => c.id)).toEqual([7, 9]);
  });

  it.each([
    ["Registering", "SCHEDULED"],
    ["InProgress", "LIVE"],
    ["Processing", "PROVISIONAL_RESULTS"],
    ["Canceled", "CANCELLED"],
    ["Postponed", "POSTPONED"],
    ["PostponedTBC", "POSTPONED"],
    [undefined, "SCHEDULED"],
  ])("maps the status %s to %s", (status, expected) => {
    const [event] = buildEvents([], [competition({ status })]);
    expect(event.competitions[0].status).toBe(expected);
  });
});

describe("toRankingRow", () => {
  const participant = {
    id: "44",
    rank: "3",
    name: "Jean Dupont - Anna Martin",
    country: "France",
    basepoints: 100,
    athletes: [
      { min: 10001, name: "Jean", yearOfBirth: 2012, email: "x@example.org" },
      { min: 10002, name: "Anna", yearOfBirth: 2013 },
    ],
  };

  it("keeps rank, name and country, nothing else WDSF returns", () => {
    expect(toRankingRow(participant, new Set())).toEqual({
      id: 44,
      rank: 3,
      name: "Jean Dupont - Anna Martin",
      country: "France",
    });
  });

  it("hides the name when one athlete objected", () => {
    const row = toRankingRow(participant, new Set(["10002"]));
    expect(row?.name).toBe(HIDDEN_NAME);
    expect(JSON.stringify(row)).not.toContain("Dupont");
  });

  it("hides a name it cannot check against the objections", () => {
    const { athletes: _athletes, ...unknown } = participant;
    expect(toRankingRow(unknown, new Set(["1"]))?.name).toBe(HIDDEN_NAME);
    expect(toRankingRow(participant, new Set(["1"]))?.name).toContain("Dupont");
  });

  it("reads the name of a team", () => {
    expect(
      toRankingRow({ id: 1, rank: 1, team: "Team A" }, new Set()),
    ).toMatchObject({ name: "Team A", country: "" });
  });

  it.each([null, "x", { id: 1, rank: "0" }, { id: 1 }, { rank: 2 }])(
    "ignores an unranked or unusable participant (%p)",
    (raw) => {
      expect(toRankingRow(raw, new Set())).toBeNull();
    },
  );
});

describe("value readers", () => {
  it("refuses a body that is not a list", () => {
    expect(() => toRows({ code: 500 })).toThrow("WDSF list expected");
    expect(toRows([null, 1, { id: 1 }])).toEqual([{ id: 1 }]);
  });

  it("reads ids and days", () => {
    expect([toId("12"), toId(0), toId("x"), toId({})]).toEqual([
      12,
      null,
      null,
      null,
    ]);
    expect([toDay("2026-12-05T10:00:00"), toDay("soon")]).toEqual([
      "2026-12-05",
      "",
    ]);
  });
});
