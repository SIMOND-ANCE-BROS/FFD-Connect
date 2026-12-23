/** What an attestation must carry to prove who holds a licence (#987). */
export interface LicenseProofExpectation {
  licenseNumber: string;
  firstName: string;
  lastName: string;
}

export interface LicenseProofMatch {
  numberMatches: boolean;
  nameMatches: boolean;
}

export const NO_LICENSE_PROOF_MATCH: LicenseProofMatch = {
  numberMatches: false,
  nameMatches: false,
};

/** A shorter number would be found by chance in any document. */
const MIN_NUMBER_LENGTH = 5;

/** Uppercase words without accents: « Jean-Éric » → JEAN, ERIC. */
function words(value: string): string[] {
  return value
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toUpperCase()
    .split(/[^A-Z0-9]+/)
    .filter(Boolean);
}

/**
 * Compares the text read on a licence attestation with the number and the name
 * of the account. Strict on purpose, a doubt goes to a person:
 * - the number is found as a whole, whatever its separators (« FFD-12 345 »),
 *   never as a part of a longer one;
 * - every word of the first name AND of the last name is on the document;
 * - the document mentions a licence.
 */
export function matchLicenseProofText(
  text: string,
  expected: LicenseProofExpectation,
): LicenseProofMatch {
  const lines = text.split(/\r?\n/).map(words);
  const read = new Set(lines.flat());
  if (!read.has("LICENCE")) return NO_LICENSE_PROOF_MATCH;

  const number = words(expected.licenseNumber).join("");
  const firstName = words(expected.firstName);
  const lastName = words(expected.lastName);
  return {
    numberMatches:
      number.length >= MIN_NUMBER_LENGTH &&
      lines.some((line) => lineCarries(line, number)),
    nameMatches:
      firstName.length > 0 &&
      lastName.length > 0 &&
      [...firstName, ...lastName].every((word) => read.has(word)),
  };
}

/** `number` is exactly some consecutive words of the line. */
function lineCarries(line: readonly string[], number: string): boolean {
  return line.some((_, start) => {
    let joined = "";
    for (const word of line.slice(start)) {
      joined += word;
      if (joined === number) return true;
      if (!number.startsWith(joined)) return false;
    }
    return false;
  });
}
