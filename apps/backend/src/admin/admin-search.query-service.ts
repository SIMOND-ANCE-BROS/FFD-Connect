import { Injectable } from "@nestjs/common";
import { PrismaService } from "../prisma/prisma.service";
import {
  adminSearchClubSelect,
  adminSearchCompetitionSelect,
  adminSearchUserSelect,
} from "../utils/prisma-selects";
import {
  clubSearchWhere,
  competitionSearchWhere,
  searchWords,
  userSearchWhere,
} from "./admin-search.where";
import type { AdminSearchResultDto } from "./dto/admin-search.dto";

/** Rows returned for each kind of record. */
export const ADMIN_SEARCH_TAKE = 5;

/**
 * Search field of every back-office page (#1423): people, clubs and
 * competitions in one request, since each request may wake the backend.
 */
@Injectable()
export class AdminSearchQueryService {
  constructor(private readonly prisma: PrismaService) {}

  async search(q: string): Promise<AdminSearchResultDto> {
    const words = searchWords(q);
    if (words.length === 0) return { users: [], clubs: [], competitions: [] };
    const [users, clubs, competitions] = await Promise.all([
      this.prisma.user.findMany({
        where: userSearchWhere(words),
        orderBy: [{ lastName: "asc" }, { firstName: "asc" }, { id: "asc" }],
        take: ADMIN_SEARCH_TAKE,
        select: adminSearchUserSelect,
      }),
      this.prisma.club.findMany({
        where: clubSearchWhere(words),
        orderBy: [{ name: "asc" }, { id: "asc" }],
        take: ADMIN_SEARCH_TAKE,
        select: adminSearchClubSelect,
      }),
      this.prisma.competition.findMany({
        where: competitionSearchWhere(words),
        // Latest first: past editions share their title with the current one.
        orderBy: [{ date: "desc" }, { id: "asc" }],
        take: ADMIN_SEARCH_TAKE,
        select: adminSearchCompetitionSelect,
      }),
    ]);
    return {
      users: users.map(({ license, disabledAt, ...user }) => ({
        ...user,
        licenseNumber: license?.number ?? null,
        disabled: disabledAt !== null,
      })),
      clubs: clubs.map(({ disabledAt, ...club }) => ({
        ...club,
        disabled: disabledAt !== null,
      })),
      competitions,
    };
  }
}
