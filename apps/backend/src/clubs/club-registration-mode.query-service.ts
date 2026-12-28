import { Injectable } from "@nestjs/common";
import { ClubRegistrationMode } from "@prisma/client";
import { PrismaService } from "../prisma/prisma.service";
import {
  clubRegistrationModeSelect,
  userClubIdSelect,
} from "../utils/prisma-selects";

/**
 * The registration mode of the connected user's club (#665), read on its own
 * rather than through the HelloAsso status: it is a club setting, whatever
 * the payment connector. Used by the club settings (club account) and by the
 * « S'inscrire » button (licensee).
 */
@Injectable()
export class ClubRegistrationModeQueryService {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * The mode of the user's club; `null` without a club.
   */
  async getMyClubRegistrationMode(
    userId: string,
  ): Promise<ClubRegistrationMode | null> {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: userClubIdSelect,
    });
    if (!user?.clubId) return null;
    const club = await this.prisma.club.findUnique({
      where: { id: user.clubId },
      select: clubRegistrationModeSelect,
    });
    return club?.registrationMode ?? null;
  }
}
