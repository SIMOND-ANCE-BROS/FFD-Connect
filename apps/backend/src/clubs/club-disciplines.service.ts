import { Injectable } from "@nestjs/common";
import {
  readClubDisciplines,
  replaceClubDisciplines,
  type ClubDisciplines,
} from "../disciplines/club-disciplines";
import { PrismaService } from "../prisma/prisma.service";
import { ClubsService } from "./clubs.service";

/** Choice of the club's disciplines by its club account (#1025). */
@Injectable()
export class ClubDisciplinesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly clubsService: ClubsService,
  ) {}

  async setMyClubDisciplines(
    organizerUserId: string,
    codes: readonly string[],
  ): Promise<ClubDisciplines> {
    const clubId =
      await this.clubsService.getClubIdForOrganizer(organizerUserId);
    return this.prisma.$transaction(async (tx) => {
      await replaceClubDisciplines(tx, clubId, codes);
      return readClubDisciplines(tx, clubId);
    });
  }
}
