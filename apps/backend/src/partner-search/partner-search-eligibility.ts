import { Prisma, UserRole } from "@prisma/client";
import { hasRole } from "../auth/roles";
import {
  assessLegalAge,
  LEGAL_MAJORITY_AGE_YEARS,
} from "../common/birth-date/legal-age.util";
import { extractBirthDateFromLicenseNumber } from "../common/birth-date/license-birth-date.util";
import { isLicenseExpired } from "../licenses/license-expiry";
import type { partnerSearchEligibilitySelect } from "../utils/prisma-selects";

/** Why an account may not use the partner search (#8). */
export const PARTNER_SEARCH_REFUSALS = [
  "NOT_LICENSEE",
  "NO_VALID_LICENCE",
  "AGE_UNKNOWN",
  "MINOR",
  "SUSPENDED",
] as const;
export type PartnerSearchRefusal = (typeof PARTNER_SEARCH_REFUSALS)[number];

export type PartnerSearchAccount = Prisma.UserGetPayload<{
  select: typeof partnerSearchEligibilitySelect;
}>;

/** Age groups of minors, couples and solos, whatever the wording. */
const YOUTH_AGE_GROUP = /juv|junior|youth/i;

/**
 * Adults only, owner's decision. Every source we hold must agree: the birth
 * date of the federal licence number, the one of the account and the age
 * group. One saying « minor » is enough to refuse, and at least one birth date
 * must prove the majority: unknown is never read as adult.
 */
export function partnerSearchRefusal(
  account: PartnerSearchAccount,
  now: Date = new Date(),
): PartnerSearchRefusal | null {
  if (!hasRole(account, UserRole.LICENSEE)) return "NOT_LICENSEE";
  const statuses = [
    account.birthDate,
    extractBirthDateFromLicenseNumber(account.license?.number, now),
  ].map((birthDate) => assessLegalAge(birthDate, now).status);
  if (
    statuses.includes("MINOR") ||
    YOUTH_AGE_GROUP.test(account.ageGroup ?? "")
  ) {
    return "MINOR";
  }
  if (!account.license || isLicenseExpired(account.license.validUntil, now)) {
    return "NO_VALID_LICENCE";
  }
  if (!statuses.includes("ADULT")) return "AGE_UNKNOWN";
  if (account.partnerSearchSuspension) return "SUSPENDED";
  return null;
}

/**
 * Database side of the same rule, to read few rows. Never enough alone: the
 * caller still applies {@link partnerSearchRefusal} to each account.
 */
export function eligibleAccountWhere(now: Date): Prisma.UserWhereInput {
  const adultSince = new Date(now);
  adultSince.setUTCFullYear(
    adultSince.getUTCFullYear() - LEGAL_MAJORITY_AGE_YEARS,
  );
  return {
    disabledAt: null,
    isStoreReview: false,
    partnerSearchSuspension: null,
    license: { isNot: null },
    OR: [{ birthDate: null }, { birthDate: { lte: adultSince } }],
  };
}
