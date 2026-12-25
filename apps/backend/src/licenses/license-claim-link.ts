import { ConflictException } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { assessLegalAge } from "../common/birth-date/legal-age.util";
import { extractBirthDateFromLicenseNumber } from "../common/birth-date/license-birth-date.util";
import { normalizeDiscipline } from "../common/competition-level";
import { organizerActorOf } from "../competitions/competition-organizer";
import { syncUserDisciplines } from "../disciplines/user-disciplines.sync";
import {
  idOnlySelect,
  licenseClaimantSelect,
  licenseIdSelect,
} from "../utils/prisma-selects";
import { linkProvenLicence, linkUnclaimedLicence } from "./license-relink";

export const LICENSE_CLAIM_CHANGED_MESSAGE =
  "La situation de cette licence a changé entre-temps. Rechargez la page.";
export const LICENSE_CLAIM_ALREADY_LICENSED_MESSAGE =
  "Une licence est déjà rattachée à ce compte.";

/** The licence to link; `id: null` = to create (BETA_AUTO_LICENSE, staging). */
export interface ClaimedLicence {
  id: string | null;
  number: string;
  validUntil: Date;
  category: string;
  clubName: string;
  userId: string | null;
}

/**
 * Links a licence whose holding is proven (#987) and fills the profile with
 * what the licence says, as the registration does: birth date (derived from
 * the number, authoritative from now on), discipline and club when the account
 * has none.
 *
 * `reviewed`: a person decided. Without it (automatic reading), only a licence
 * no account ever held can be linked.
 *
 * A licence taken over leaves its previous holder. Their birth date came from
 * a number that was not theirs: it goes back to unknown, unless it says they
 * are a minor (kept, the protective direction). Their own request is dropped,
 * so they may prove another licence.
 */
export async function linkClaimedLicence(
  tx: Prisma.TransactionClient,
  licence: ClaimedLicence,
  userId: string,
  { reviewed }: { reviewed: boolean },
): Promise<void> {
  const claimant = await tx.user.findUniqueOrThrow({
    where: { id: userId },
    select: licenseClaimantSelect,
  });
  if (claimant.license) {
    throw new ConflictException(LICENSE_CLAIM_ALREADY_LICENSED_MESSAGE);
  }
  try {
    if (licence.id === null) {
      const { number, validUntil, category, clubName } = licence;
      await tx.license.create({
        data: { number, validUntil, category, clubName, userId },
        select: licenseIdSelect,
      });
    } else {
      const linked = reviewed
        ? await linkProvenLicence(tx, licence.id, licence.userId, userId)
        : await linkUnclaimedLicence(tx, licence.id, userId);
      if (!linked) throw new ConflictException(LICENSE_CLAIM_CHANGED_MESSAGE);
    }
  } catch (error) {
    // The number was created, or the account got a licence, meanwhile.
    if (
      error instanceof Prisma.PrismaClientKnownRequestError &&
      error.code === "P2002"
    ) {
      throw new ConflictException(LICENSE_CLAIM_CHANGED_MESSAGE);
    }
    throw error;
  }

  const birthDate = extractBirthDateFromLicenseNumber(licence.number);
  if (licence.userId) {
    if (assessLegalAge(birthDate).status !== "MINOR") {
      await tx.user.update({
        where: { id: licence.userId },
        data: { birthDate: null },
        select: idOnlySelect,
      });
    }
    await tx.licenseClaim.deleteMany({
      where: { userId: licence.userId, status: "APPROVED" },
    });
  }

  const clubName = claimant.clubName ?? licence.clubName;
  // The club that name designates, so that it sees its member (#625).
  const { clubId } = await organizerActorOf(tx, {
    clubId: claimant.clubId,
    clubName,
  });
  const category = claimant.category ?? normalizeDiscipline(licence.category);
  await tx.user.update({
    where: { id: userId },
    data: {
      clubId,
      clubName,
      category,
      ...(birthDate && { birthDate }),
    },
    select: idOnlySelect,
  });
  if (category) await syncUserDisciplines(tx, userId);
}
