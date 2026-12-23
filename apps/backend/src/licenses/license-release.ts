import type { ConfigService } from "@nestjs/config";
import type { PrismaClient } from "@prisma/client";
import { erasedResultIdentitySelect } from "../utils/prisma-selects";
import {
  erasedLicenceFingerprint,
  resultsPseudonymisationKey,
} from "../utils/results-pseudonym";
import { normalizeLicenseNumber } from "./license-number.util";

/**
 * A licence was held by an account since deleted (#897): marked at the
 * deletion (`releasedAt`, since #897), or — for deletions before it — its
 * number's keyed fingerprint is in `ErasedResultIdentity` (#652, written
 * only when the pseudonymisation key is configured). Never true for a
 * licence no account ever held (federation import, staging seeds).
 */
export async function isReleasedLicence(
  prisma: Pick<PrismaClient, "erasedResultIdentity">,
  config: ConfigService,
  licence: { number: string; releasedAt: Date | null },
): Promise<boolean> {
  if (licence.releasedAt) return true;
  const key = resultsPseudonymisationKey(config);
  const number = normalizeLicenseNumber(licence.number);
  if (!key || !number) return false;
  const erased = await prisma.erasedResultIdentity.findUnique({
    where: { fingerprint: erasedLicenceFingerprint(key, number) },
    select: erasedResultIdentitySelect,
  });
  return erased !== null;
}
