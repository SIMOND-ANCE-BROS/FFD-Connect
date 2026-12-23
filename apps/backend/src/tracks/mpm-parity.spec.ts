import * as fs from "fs";
import * as path from "path";
import { findDance, mpmFromRawBpm } from "@ffd-connect/shared";
import { SPORT_DANCES } from "../../test/fixtures/sport-dances";

interface MpmCase {
  rawBpm: number;
  style: string | null;
  mpm: number;
}

interface DanceStyleCase {
  style: string | null;
  dance: string | null;
}

const readFixture = <T>(name: string): T =>
  JSON.parse(
    fs.readFileSync(path.join(__dirname, "../../test/fixtures", name), "utf8"),
  ) as T;

/** Shared with the tests of the back-office (apps/admin/src/lib/tracks.test.ts). */
const CASES = readFixture<MpmCase[]>("mpm-cases.json");

/** Every known spelling of a dance and the dance it must resolve to (#338). */
const DANCE_CASES = readFixture<DanceStyleCase[]>("dance-style-cases.json");

describe("MPM rule shared with the back-office", () => {
  it.each(CASES)("$rawBpm BPM, $style → $mpm MPM", ({ rawBpm, style, mpm }) => {
    expect(mpmFromRawBpm(rawBpm, style, SPORT_DANCES)).toBe(mpm);
  });

  it.each(SPORT_DANCES)(
    "recognises the canonical dance $label",
    ({ label }) => {
      // An unknown style gets no MPM (0); every known dance converts 120 BPM.
      expect(mpmFromRawBpm(120, label, SPORT_DANCES)).toBeGreaterThan(0);
    },
  );
});

/** Dance keys of the shared fixture → catalog codes. */
const codeOf = (dance: string | null) =>
  dance === "viennoise"
    ? "VALSE_VIENNOISE"
    : (dance?.toUpperCase().replace(/[ -]/g, "_") ?? null);

describe("dance recognition shared with the mobile app and the back-office", () => {
  it.each(DANCE_CASES)("$style → $dance", ({ style, dance }) => {
    expect(findDance(style, SPORT_DANCES)?.code ?? null).toBe(codeOf(dance));
  });
});
