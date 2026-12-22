import {
  assessLegalAge,
  LEGAL_MAJORITY_AGE_YEARS,
} from "../common/birth-date/legal-age.util";

/**
 * True when a couple request goes from an adult to a minor: it never reaches
 * the minor, their club declares the couple (#875, owner's decision). Unknown
 * partner age = not a minor; unknown requester age = adult.
 */
export const isAdultToMinorRequest = (
  requesterBirthDate: Date | null | undefined,
  partnerBirthDate: Date | null | undefined,
  at: Date = new Date(),
): boolean =>
  assessLegalAge(partnerBirthDate, at).status === "MINOR" &&
  assessLegalAge(requesterBirthDate, at).status !== "MINOR";

/**
 * True when a request already sent became an adult's to a minor at some point
 * since: the requester came of age while the partner was still a minor. Such
 * a request is over for good, even once the partner is an adult too; judging
 * that day rather than today needs no scheduled job to record it.
 */
export const becameAdultToMinorRequest = (
  request: {
    createdAt: Date;
    requester: { birthDate: Date | null };
    partner: { birthDate: Date | null } | null;
  },
  now: Date = new Date(),
): boolean => {
  const { createdAt, requester, partner } = request;
  const birth = requester.birthDate;
  const majority = birth
    ? new Date(
        Date.UTC(
          birth.getUTCFullYear() + LEGAL_MAJORITY_AGE_YEARS,
          birth.getUTCMonth(),
          birth.getUTCDate(),
        ),
      )
    : createdAt;
  const at = majority > createdAt ? majority : createdAt;
  return (
    at <= now && isAdultToMinorRequest(birth, partner?.birthDate ?? null, at)
  );
};
