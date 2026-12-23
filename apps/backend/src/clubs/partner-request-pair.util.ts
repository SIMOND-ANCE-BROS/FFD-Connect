import { Prisma } from "@prisma/client";

/** Requests between two dancers, whichever of them asked (#1134). */
export const partnerRequestPairWhere = (
  userAId: string,
  userBId: string,
): Prisma.PartnerRequestWhereInput => ({
  OR: [
    { requesterId: userAId, partnerId: userBId },
    { requesterId: userBId, partnerId: userAId },
  ],
});

/** Same key for A asking B and B asking A. */
export const partnerRequestPairKey = (
  userAId: string,
  userBId: string,
): string => [userAId, userBId].sort().join(":");
