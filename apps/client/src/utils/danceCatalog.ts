import { findDance, type DanceTempo } from "@ffd-connect/shared";
import type { DanceDomainCatalogItemDto } from "../api/generated";

/** Dances of one discipline of the catalog. */
export interface DanceGroup {
  /** Discipline code. */
  code: string;
  /** Discipline name, as shown to the user. */
  label: string;
  /** Whether the domain reads its tempos in MPM (`TEMPO_PLAYER`), else in BPM. */
  inMpm: boolean;
  dances: DanceTempo[];
}

/** Disciplines that have dances, in the catalog's order. */
export const toDanceGroups = (
  domains: readonly DanceDomainCatalogItemDto[],
): DanceGroup[] =>
  domains.flatMap((domain) =>
    domain.disciplines
      // Absent on a server older than #1028.
      .filter(({ dances }) => Array.isArray(dances) && dances.length > 0)
      .map(({ code, label, dances }) => ({
        code,
        label,
        inMpm: domain.capabilities.includes("TEMPO_PLAYER"),
        dances,
      })),
  );

export const dancesOf = (groups: readonly DanceGroup[]): DanceTempo[] =>
  groups.flatMap((group) => group.dances);

/** How a tempo stored in MPM is shown: `mpm × factor`, followed by `label`. */
export interface TempoUnit {
  label: "MPM" | "BPM";
  name: string;
  factor: number;
}

export const MPM_UNIT: TempoUnit = {
  label: "MPM",
  name: "mesures par minute",
  factor: 1,
};

/**
 * MPM for the domains with the `TEMPO_PLAYER` capability, BPM for the others
 * (ADR-0026). A track of an unknown dance keeps the stored MPM.
 */
export function tempoUnitOf(
  style: string | null | undefined,
  groups: readonly DanceGroup[],
): TempoUnit {
  const dance = findDance(style, dancesOf(groups));
  const group = groups.find((g) => dance !== null && g.dances.includes(dance));
  if (!dance || !group || group.inMpm) return MPM_UNIT;
  return {
    label: "BPM",
    name: "battements par minute",
    factor: dance.beatsPerMeasure,
  };
}
