import { Injectable } from "@nestjs/common";
import { findClubIdByName } from "../competitions/competition-organizer";
import {
  readClubDisciplines,
  type ClubDisciplines,
} from "../disciplines/club-disciplines";
import { PrismaService } from "../prisma/prisma.service";
import { userClubRefSelect } from "../utils/prisma-selects";

/** Disciplines and capabilities of the connected user's club (#1025). */
@Injectable()
export class ClubDisciplinesQueryService {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * The user's club is found like its registration mode: by `clubId`, else
   * (legacy account) the ONE club its name designates. No such club → empty.
   */
  async getMyClubDisciplines(userId: string): Promise<ClubDisciplines> {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: userClubRefSelect,
    });
    const clubId = user
      ? (user.clubId ?? (await findClubIdByName(this.prisma, user.clubName)))
      : null;
    if (!clubId) return { disciplines: [], capabilities: [], declared: false };
    return readClubDisciplines(this.prisma, clubId);
  }
}
