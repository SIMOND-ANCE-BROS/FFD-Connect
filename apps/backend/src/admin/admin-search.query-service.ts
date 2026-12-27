import { Injectable } from "@nestjs/common";
import { PrismaService } from "../prisma/prisma.service";
import {
  adminSearchClubSelect,
  adminSearchCompetitionSelect,
  adminSearchUserSelect,
} from "../utils/prisma-selects";
import {
  byRelevance,
  clubSearchWhere,
  competitionSearchWhere,
  searchWords,
  userSearchWhere,
} from "./admin-search.where";
import type { AdminSearchResultDto } from "./dto/admin-search.dto";

/** Rows returned for each kind of record. */
export const ADMIN_SEARCH_TAKE = 5;
/** People and clubs read to pick the closest ones from. */
export const ADMIN_SEARCH_CANDIDATES = 100;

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
        take: ADMIN_SEARCH_CANDIDATES,
        select: adminSearchUserSelect,
      }),
      this.prisma.club.findMany({
        where: clubSearchWhere(words),
        orderBy: [{ name: "asc" }, { id: "asc" }],
        take: ADMIN_SEARCH_CANDIDATES,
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
    const closestUsers = byRelevance(users, q, (u) => [
      `${u.firstName} ${u.lastName}`,
      `${u.lastName} ${u.firstName}`,
      u.email,
      ...(u.license ? [u.license.number] : []),
    ]).slice(0, ADMIN_SEARCH_TAKE);
    const closestClubs = byRelevance(clubs, q, (c) => [c.name]).slice(
      0,
      ADMIN_SEARCH_TAKE,
    );
    return {
      users: closestUsers.map(({ license, disabledAt, ...user }) => ({
        ...user,
        licenseNumber: license?.number ?? null,
        disabled: disabledAt !== null,
      })),
      clubs: closestClubs.map(({ disabledAt, ...club }) => ({
        ...club,
        disabled: disabledAt !== null,
      })),
      competitions,
    };
  }
}
