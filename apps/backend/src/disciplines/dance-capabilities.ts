import { isDanceCapability, type DanceCapability } from "@ffd-connect/shared";

/**
 * Known capabilities of a domain, in stored order, without duplicates. A
 * value this version of the code does not know (written by a newer revision,
 * or a typo in the data) is dropped rather than served: clients only act on
 * capabilities they can rely on.
 *
 * The list itself is `DANCE_CAPABILITIES` in `@ffd-connect/shared` (ADR-0026,
 * #1022), imported at runtime since #1035.
 */
export function knownCapabilities(
  stored: readonly string[],
): DanceCapability[] {
  return [...new Set(stored.filter(isDanceCapability))];
}
