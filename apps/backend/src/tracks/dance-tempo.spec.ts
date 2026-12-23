import {
  findDance,
  mpmFromRawBpm,
  mpmFromTypedTempo,
} from "@ffd-connect/shared";
import { SPORT_DANCES } from "../../test/fixtures/sport-dances";

/** Tempo rules of the shared package, with the dances of the catalog (#1028). */
const calculateMpm = (bpm: number, style?: string | null) =>
  mpmFromRawBpm(bpm, style, SPORT_DANCES);
const toMpm = (tempo: number, style?: string | null) =>
  mpmFromTypedTempo(tempo, style, SPORT_DANCES);

describe("dance tempo rules", () => {
  describe("calculateMpm", () => {
    it("should return 0 for 0 BPM", () => {
      expect(calculateMpm(0)).toBe(0);
    });

    it("converts in-range BPM for Standard dances (÷ beats/measure)", () => {
      // Slow Waltz: ~84-90 BPM, 3/4 → ~28-30 MPM
      expect(calculateMpm(90, "Valse Lente")).toBe(30);
      expect(calculateMpm(90, "Waltz")).toBe(30);
      // Viennoise/Vienne: ~174-180 BPM, 3/4 → ~58-60 MPM
      expect(calculateMpm(180, "Viennoise")).toBe(60);
      expect(calculateMpm(180, "Vienne")).toBe(60);
      // Tango: ~124-132 BPM, 4/4 → ~31-33 MPM
      expect(calculateMpm(128, "Tango")).toBe(32);
      // Slow Fox: ~112-120 BPM, 4/4 → ~28-30 MPM
      expect(calculateMpm(120, "Slow Fox")).toBe(30);
      // Quickstep: ~200-208 BPM, 4/4 → ~50-52 MPM
      expect(calculateMpm(200, "Quickstep")).toBe(50);
    });

    it("converts in-range BPM for Latin dances (÷ beats/measure)", () => {
      // Samba: ~100-104 BPM, 2/4 → ~50-52 MPM
      expect(calculateMpm(100, "Samba")).toBe(50);
      // Paso Doble: ~120-124 BPM, 2/4 → ~60-62 MPM
      expect(calculateMpm(120, "Paso Doble")).toBe(60);
      // Cha-Cha-Cha: ~120-128 BPM, 4/4 → ~30-32 MPM
      expect(calculateMpm(128, "Cha-Cha-Cha")).toBe(32);
      expect(calculateMpm(128, "Cha-cha")).toBe(32);
      // Rumba: ~100-108 BPM, 4/4 → ~25-27 MPM
      expect(calculateMpm(100, "Rumba")).toBe(25);
      // Jive: ~168-176 BPM, 4/4 → ~42-44 MPM
      expect(calculateMpm(168, "Jive")).toBe(42);
    });

    it("corrects octave-doubled detections (×2 too high)", () => {
      // Real-world: Samba detected at 184 BPM by music-tempo → halve → 92 → MPM 46
      expect(calculateMpm(184, "Samba")).toBe(46);
      // Rumba detected at 200 → 100 → 25 MPM
      expect(calculateMpm(200, "Rumba")).toBe(25);
    });

    it("corrects octave-halved detections (÷2 too low)", () => {
      // Quickstep detected at 100 (half tempo) → ×2 → 200 → 50 MPM
      expect(calculateMpm(100, "Quickstep")).toBe(50);
      // Samba detected at 50 → ×2 → 100 → 50 MPM
      expect(calculateMpm(50, "Samba")).toBe(50);
    });

    it("returns 0 (unknown MPM), never the raw BPM, when the style is unknown, missing, or ambiguous (#338)", () => {
      // Federation umbrella categories aren't specific dances → can't normalize.
      expect(calculateMpm(120, "LATIN")).toBe(0);
      expect(calculateMpm(120, "STANDARD")).toBe(0);
      expect(calculateMpm(120, "Unknown")).toBe(0);
      expect(calculateMpm(120)).toBe(0);
      expect(calculateMpm(120, null)).toBe(0);
    });

    it("recognises « valse anglaise » as a valse lente (#338)", () => {
      expect(calculateMpm(87, "Valse anglaise")).toBe(29);
      expect(calculateMpm(87, "VALSE ANGLAISE")).toBe(29);
    });

    it("returns 0 for a negative tempo", () => {
      expect(calculateMpm(-5, "Rumba")).toBe(0);
    });
  });

  describe("toMpm (hand-entered tempo)", () => {
    it("converts a BPM typed as an MPM (inside the dance's BPM range)", () => {
      expect(toMpm(87, "Valse Lente")).toBe(29);
      expect(toMpm(87, "Valse anglaise")).toBe(29);
      expect(toMpm(78, "Valse Lente")).toBe(26);
      expect(toMpm(98, "Valse Lente")).toBe(33);
      expect(toMpm(176, "Jive")).toBe(44);
      expect(toMpm(124, "Paso Doble")).toBe(62);
    });

    it("keeps a real MPM or any value outside the BPM range", () => {
      expect(toMpm(29, "Valse Lente")).toBe(29);
      expect(toMpm(77, "Valse Lente")).toBe(77);
      expect(toMpm(99, "Valse Lente")).toBe(99);
      expect(toMpm(62, "Paso Doble")).toBe(62);
      expect(toMpm(0, "Rumba")).toBe(0);
    });

    it("keeps the value when the dance is unknown or missing", () => {
      expect(toMpm(120, "LATIN")).toBe(120);
      expect(toMpm(120)).toBe(120);
      expect(toMpm(120, null)).toBe(120);
    });
  });

  describe("a dance added to the catalog (#1028)", () => {
    const argentine = {
      code: "TANGO_ARGENTIN",
      label: "Tango argentin",
      bpmMin: 110,
      bpmMax: 134,
      beatsPerMeasure: 2,
      keywords: ["tangoargentin"],
      aliases: ["milonga"],
    };
    const dances = [...SPORT_DANCES, argentine];

    it("is recognised and converted without any code", () => {
      expect(mpmFromRawBpm(61, "Milonga", dances)).toBe(61);
      expect(mpmFromTypedTempo(120, "Tango argentin", dances)).toBe(60);
    });

    it("wins over a more general dance, whatever the order", () => {
      for (const list of [dances, [...dances].reverse()]) {
        expect(findDance("Tango Argentin (live)", list)).toBe(argentine);
        expect(findDance("Tango live", list)?.code).toBe("TANGO");
      }
    });

    it("recognises an alias only as the whole style", () => {
      expect(findDance("Milonga triste", dances)).toBeNull();
      expect(findDance("Dança", [{ ...argentine, label: "Danca" }])).not.toBe(
        null,
      );
    });
  });
});
