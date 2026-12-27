import {
  NotFoundException,
  UnprocessableEntityException,
} from "@nestjs/common";
import { practisedDiscipline } from "../../common/competition-level/competition-level.util";
import { PrismaService } from "../../prisma/prisma.service";
import { licenseWalletPassSelect } from "../../utils/prisma-selects";
import { isLicenseExpired } from "../license-expiry";

/** What a license pass shows, whatever the wallet (#162, #165). */
export interface WalletPassLicense {
  /** License id: stable across renewals, used to identify the pass. */
  id: string;
  number: string;
  /**
   * Discipline(s) the holder practises (`practisedDiscipline`, #552), falling
   * back to the stored licence category; shown in French on the pass.
   */
  category: string;
  validUntil: Date;
  firstName: string;
  lastName: string;
}

export const LICENSE_NOT_FOUND_MESSAGE = "Aucune licence pour ce compte";

/**
 * The user's OWN license, if still valid (end of its day in Paris, same rule
 * as the signed QR). 404 without a license, 422 once expired.
 */
export async function loadWalletPassLicense(
  prisma: PrismaService,
  userId: string,
  now: Date,
  expiredMessage: string,
): Promise<{ license: WalletPassLicense; birthDate: Date | null }> {
  const license = await prisma.license.findUnique({
    where: { userId },
    select: licenseWalletPassSelect,
  });
  if (!license?.user) throw new NotFoundException(LICENSE_NOT_FOUND_MESSAGE);
  if (isLicenseExpired(license.validUntil, now)) {
    throw new UnprocessableEntityException(expiredMessage);
  }
  return {
    birthDate: license.user.birthDate,
    license: {
      id: license.id,
      number: license.number,
      // The stored licence category may be a placeholder never updated (#552).
      category:
        practisedDiscipline(license.user, license.category) ?? license.category,
      validUntil: license.validUntil,
      firstName: license.user.firstName,
      lastName: license.user.lastName,
    },
  };
}
