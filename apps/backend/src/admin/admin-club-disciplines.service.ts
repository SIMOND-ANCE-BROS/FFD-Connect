import { Injectable, NotFoundException } from "@nestjs/common";
import {
  readClubDisciplines,
  replaceClubDisciplines,
  type ClubDisciplines,
} from "../disciplines/club-disciplines";
import { PrismaService } from "../prisma/prisma.service";
import { idOnlySelect } from "../utils/prisma-selects";
import { AdminAuditService } from "./admin-audit.service";
import { diffFields } from "./admin-audit.util";

/** Disciplines of a club, seen and set from the back-office (#1025). */
@Injectable()
export class AdminClubDisciplinesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AdminAuditService,
  ) {}

  async get(clubId: string): Promise<ClubDisciplines> {
    const club = await this.prisma.club.findUnique({
      where: { id: clubId },
      select: idOnlySelect,
    });
    if (!club) throw new NotFoundException("Club introuvable");
    return readClubDisciplines(this.prisma, clubId);
  }

  /** Audited in the same transaction, only when the list changes. */
  set(
    actorId: string,
    clubId: string,
    codes: readonly string[],
  ): Promise<ClubDisciplines> {
    return this.prisma.$transaction(async (tx) => {
      const { before, after } = await replaceClubDisciplines(tx, clubId, codes);
      const diff = diffFields({ disciplines: before }, { disciplines: after });
      if (diff) {
        await this.audit.record(tx, {
          actorId,
          action: "CLUB_UPDATE",
          targetType: "CLUB",
          targetId: clubId,
          before: diff.before,
          after: diff.after,
        });
      }
      return readClubDisciplines(tx, clubId);
    });
  }
}
