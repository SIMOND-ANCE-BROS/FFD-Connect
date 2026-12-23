import * as fs from "fs";
import * as path from "path";
import type { DanceTempo } from "@ffd-connect/shared";
import { useDanceCatalogStore } from "../../stores/danceCatalog.store";
import type { DanceGroup } from "../../utils/danceCatalog";

/** The ten sport dances, as the backend migration inserts them. */
export const SPORT_DANCES = JSON.parse(
  fs.readFileSync(
    path.resolve(__dirname, "../../../../backend/test/fixtures/dances.json"),
    "utf8",
  ),
) as DanceTempo[];

export const SPORT_DANCE_GROUPS: DanceGroup[] = [
  {
    code: "LATIN",
    label: "Danses latines",
    inMpm: true,
    dances: SPORT_DANCES.slice(5),
  },
  {
    code: "STANDARD",
    label: "Danses standards",
    inMpm: true,
    dances: SPORT_DANCES.slice(0, 5),
  },
];

/** A dance of a domain without the `TEMPO_PLAYER` capability: shown in BPM. */
export const ROCK_GROUP: DanceGroup = {
  code: "ROCK",
  label: "Rock",
  inMpm: false,
  dances: [
    {
      code: "ROCK_4_TEMPS",
      label: "Rock 4 temps",
      bpmMin: 120,
      bpmMax: 180,
      beatsPerMeasure: 4,
      keywords: ["rock"],
      aliases: [],
    },
  ],
};

/** Fills the local copy, without any request. */
export const seedDances = (
  groups: DanceGroup[] = [...SPORT_DANCE_GROUPS, ROCK_GROUP],
): void => useDanceCatalogStore.setState({ groups, load: jest.fn() });
