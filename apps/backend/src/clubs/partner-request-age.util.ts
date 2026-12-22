import { assessLegalAge } from "../common/birth-date/legal-age.util";

/**
 * True when a couple request goes from an adult to a minor: it never reaches
 * the minor, their club declares the couple (#875, owner's decision). Unknown
 * partner age = not a minor; unknown requester age = adult.
 */
export const isAdultToMinorRequest = (
  requesterBirthDate: Date | null | undefined,
  partnerBirthDate: Date | null | undefined,
): boolean =>
  assessLegalAge(partnerBirthDate).status === "MINOR" &&
  assessLegalAge(requesterBirthDate).status !== "MINOR";
