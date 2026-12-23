import * as fs from "fs";
import * as path from "path";
import { findDance, mpmFromRawBpm } from "@ffd-connect/shared";
import { SPORT_DANCES } from "../../test/fixtures/sport-dances";
import { TRACK_DANCE_LABELS } from "./dance-labels";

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

/** Shared with apps/admin/src/lib/mpm.test.ts: the back-office mirrors this rule. */
const CASES = readFixture<MpmCase[]>("mpm-cases.json");

/**
 * Shared with the mobile app (features/player/utils/danceTempo.test.ts) and
 * the back-office (apps/admin/src/lib/mpm.test.ts): every label one of them
 * recognises maps to the same dance here (#338).
 */
const DANCE_CASES = readFixture<DanceStyleCase[]>("dance-style-cases.json");

describe("MPM rule shared with the back-office", () => {
  it.each(CASES)("$rawBpm BPM, $style → $mpm MPM", ({ rawBpm, style, mpm }) => {
    expect(mpmFromRawBpm(rawBpm, style, SPORT_DANCES)).toBe(mpm);
  });

  it.each(TRACK_DANCE_LABELS)("recognises the canonical dance %s", (label) => {
    // An unknown style gets no MPM (0); every known dance converts 120 BPM.
    expect(mpmFromRawBpm(120, label, SPORT_DANCES)).toBeGreaterThan(0);
  });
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
