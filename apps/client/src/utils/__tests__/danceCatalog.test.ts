import * as fs from "fs";
import * as path from "path";
import { findDance, mpmFromRawBpm } from "@ffd-connect/shared";
import {
  ROCK_GROUP,
  SPORT_DANCE_GROUPS,
  SPORT_DANCES,
} from "../../__tests__/mocks/danceCatalog";
import type { DanceDomainCatalogItemDto } from "../../api/generated";
import { trackMatchesDance } from "../../features/performance/utils/competitionProgram";
import { MPM_UNIT, tempoUnitOf, toDanceGroups } from "../danceCatalog";

const readFixture = <T>(name: string): T =>
  JSON.parse(
    fs.readFileSync(
      path.resolve(__dirname, "../../../../backend/test/fixtures", name),
      "utf8",
    ),
  ) as T;

describe("toDanceGroups (#1028)", () => {
  const discipline = (code: string, dances: unknown) => ({
    code,
    label: `Label ${code}`,
    aliases: [],
    dances,
  });

  it("keeps the disciplines that have dances, with the unit of their domain", () => {
    const domains = [
      {
        code: "SPORT",
        label: "Sport",
        capabilities: ["TEMPO_PLAYER"],
        disciplines: [
          discipline("LATIN", SPORT_DANCES.slice(5)),
          discipline("TEN_DANCE", []),
          discipline("OLD_SERVER", undefined),
        ],
      },
      {
        code: "ROCK",
        label: "Rock",
        capabilities: [],
        disciplines: [discipline("ROCK", ROCK_GROUP.dances)],
      },
    ] as unknown as DanceDomainCatalogItemDto[];

    expect(
      toDanceGroups(domains).map(({ code, label, inMpm }) => [
        code,
        label,
        inMpm,
      ]),
    ).toEqual([
      ["LATIN", "Label LATIN", true],
      ["ROCK", "Label ROCK", false],
    ]);
  });
});

describe("tempoUnitOf (#1028)", () => {
  const groups = [...SPORT_DANCE_GROUPS, ROCK_GROUP];

  it("shows sport dances in MPM", () => {
    expect(tempoUnitOf("Rumba", groups)).toBe(MPM_UNIT);
  });

  it("shows the dances of a domain without TEMPO_PLAYER in BPM", () => {
    expect(tempoUnitOf("Rock 4 temps", groups)).toEqual({
      label: "BPM",
      name: "battements par minute",
      factor: 4,
    });
  });

  it("keeps MPM for an unknown dance or before the first load", () => {
    expect(tempoUnitOf("Autre", groups)).toBe(MPM_UNIT);
    expect(tempoUnitOf(undefined, groups)).toBe(MPM_UNIT);
    expect(tempoUnitOf("Rock 4 temps", [])).toBe(MPM_UNIT);
  });
});

describe("rules shared with the server", () => {
  it.each(
    readFixture<{ rawBpm: number; style: string | null; mpm: number }[]>(
      "mpm-cases.json",
    ),
  )("$rawBpm BPM, $style → $mpm MPM", ({ rawBpm, style, mpm }) => {
    expect(mpmFromRawBpm(rawBpm, style, SPORT_DANCES)).toBe(mpm);
  });
});

describe("competition mode recognises the same dances as the catalog", () => {
  const programName = (label: string) =>
    label === "Cha-cha" ? "Cha-Cha-Cha" : label;

  it.each(readFixture<{ style: string | null }[]>("dance-style-cases.json"))(
    "$style",
    ({ style }) => {
      const expected = findDance(style, SPORT_DANCES)?.label ?? null;
      const matched = SPORT_DANCES.filter(({ label }) =>
        trackMatchesDance(style ?? undefined, programName(label)),
      ).map(({ label }) => label);
      expect(matched).toEqual(expected ? [expected] : []);
    },
  );
});
