// apps/backend/src/clubs/clubs.service.ts
import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { UserRole } from "@prisma/client";
import { hasRole } from "../auth/roles";
import { userRolesClubSelect } from "../utils/prisma-selects";
import { PrismaService } from "./../prisma/prisma.service";

/** Refusal of a club account that is not linked to a club (#743). */
export const CLUB_ACCOUNT_WITHOUT_CLUB_MESSAGE =
  "Ce compte club n'est rattaché à aucun club. Contactez la fédération pour le rattacher.";

@Injectable()
export class ClubsService {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * Retourne l'ID du club de l'organisateur (CLUB role). Lance si pas de club.
   */
  async getClubIdForOrganizer(
    organizerUserId: string,
    notClubMessage = "Only club role can manage club data",
  ): Promise<string> {
    const user = await this.prisma.user.findUnique({
      where: { id: organizerUserId },
      select: userRolesClubSelect,
    });
    if (!user) throw new NotFoundException("User not found");
    if (!hasRole(user, UserRole.CLUB)) {
      throw new BadRequestException(notClubMessage);
    }
    if (!user.clubId) {
      throw new BadRequestException(CLUB_ACCOUNT_WITHOUT_CLUB_MESSAGE);
    }
    return user.clubId;
  }
}
