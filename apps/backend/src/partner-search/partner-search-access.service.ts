import { ForbiddenException, Injectable } from "@nestjs/common";
import { PrismaService } from "../prisma/prisma.service";
import { partnerSearchEligibilitySelect } from "../utils/prisma-selects";
import {
  partnerSearchRefusal,
  type PartnerSearchRefusal,
} from "./partner-search-eligibility";

const REFUSAL_MESSAGES: Readonly<Record<PartnerSearchRefusal, string>> = {
  NOT_LICENSEE: "La recherche de partenaire est réservée aux licenciés.",
  NO_VALID_LICENCE:
    "La recherche de partenaire demande une licence en cours de validité.",
  AGE_UNKNOWN:
    "La recherche de partenaire est réservée aux adultes, et votre âge n'est pas connu.",
  MINOR: "La recherche de partenaire est réservée aux adultes.",
  SUSPENDED: "Votre accès à la recherche de partenaire a été suspendu.",
};

/** Who may use the partner search, read again at every call (#8). */
@Injectable()
export class PartnerSearchAccessService {
  constructor(private readonly prisma: PrismaService) {}

  async refusalOf(userId: string): Promise<PartnerSearchRefusal | null> {
    return partnerSearchRefusal(
      await this.prisma.user.findUniqueOrThrow({
        where: { id: userId },
        select: partnerSearchEligibilitySelect,
      }),
    );
  }

  async assertAllowed(userId: string): Promise<void> {
    const refusal = await this.refusalOf(userId);
    if (refusal) throw new ForbiddenException(REFUSAL_MESSAGES[refusal]);
  }

  /** Blocked one way or the other: neither sees the other. */
  async isBlocked(userId: string, otherId: string): Promise<boolean> {
    const count = await this.prisma.partnerSearchBlock.count({
      where: {
        OR: [
          { blockerId: userId, blockedId: otherId },
          { blockerId: otherId, blockedId: userId },
        ],
      },
    });
    return count > 0;
  }
}
