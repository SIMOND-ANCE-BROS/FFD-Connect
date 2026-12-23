import { foldSearchText } from "../common/list-filters/search-fold";

/**
 * Lookup key of a discipline name (`Discipline.aliases`): lowercase, no
 * accents, alphanumeric only (« 10 danses » → `10danses`).
 */
export function toAlias(text: string): string {
  return foldSearchText(text).replace(/[^a-z0-9]/g, "");
}

/** Stable code of a new domain or discipline (« Rock'n'roll » → `ROCK_N_ROLL`). */
export function toCode(label: string): string {
  return foldSearchText(label)
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_|_$/g, "")
    .toUpperCase();
}

/** Aliases to store: normalized, without blanks nor duplicates. */
export function normalizeAliases(values: readonly string[]): string[] {
  return [...new Set(values.map(toAlias).filter(Boolean))];
}
