import { Injectable } from "@nestjs/common";
import {
  readClubDisciplines,
  type ClubDisciplines,
} from "../disciplines/club-disciplines";
import { PrismaService } from "../prisma/prisma.service";
import { userClubIdSelect } from "../utils/prisma-selects";

/** Disciplines and capabilities of the connected user's club (#1025). */
@Injectable()
export class ClubDisciplinesQueryService {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * The disciplines of the user's club; empty without a club.
   */
  async getMyClubDisciplines(userId: string): Promise<ClubDisciplines> {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: userClubIdSelect,
    });
    if (!user?.clubId) {
      return { disciplines: [], capabilities: [], declared: false };
    }
    return readClubDisciplines(this.prisma, user.clubId);
  }
}
