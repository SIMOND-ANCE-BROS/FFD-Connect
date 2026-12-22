import { Injectable, NotFoundException } from "@nestjs/common";
import { Prisma, UserRole } from "@prisma/client";
import { withRole } from "../auth/roles";
import { listOrderBy, type SortOrder } from "../common/dto/sort-params";
import { createPaginatedResponse } from "../common/utils/pagination.util";
import { effectivePaymentProvider } from "../payment/connectors/payment-providers";
import { PrismaService } from "../prisma/prisma.service";
import {
  adminClubListSelect,
  adminClubMemberSelect,
  adminClubOptionSelect,
} from "../utils/prisma-selects";
import { clubUsage } from "./admin-club-usage";
import { listFiltersWhere } from "../common/list-filters/list-filters";
import {
  ADMIN_CLUBS_FILTER_COLUMNS,
  AdminClubDetailDto,
  AdminClubsPageDto,
  type AdminClubsSortField,
  ListAdminClubsQueryDto,
} from "./dto/admin-clubs.dto";
import { AdminClubOptionDto } from "./dto/admin-reference.dto";
import { foldSearchText } from "../common/list-filters/search-fold";

const DEFAULT_TAKE = 50;
/** Clubs are a small, federation-wide list; 1000 is a safety bound. */
const MAX_CLUBS = 1000;
const MAX_MEMBERS = 200;

type ClubOrder = Prisma.ClubOrderByWithRelationInput;

const CLUB_ORDERS: Record<AdminClubsSortField, (o: SortOrder) => ClubOrder[]> =
  {
    name: (o) => [{ name: o }, { id: o }],
    registrationMode: (o) => [
      { registrationMode: o },
      { name: "asc" },
      { id: o },
    ],
    createdAt: (o) => [{ createdAt: o }, { id: o }],
  };
const DEFAULT_CLUB_ORDER: ClubOrder[] = [{ name: "asc" }, { id: "asc" }];

interface MemberCounts {
  memberCount: number;
  clubAccountCount: number;
}

/** Back-office reads of clubs (list, select options, detail). */
@Injectable()
export class AdminClubsQueryService {
  constructor(private readonly prisma: PrismaService) {}

  async list(q: ListAdminClubsQueryDto): Promise<AdminClubsPageDto> {
    const skip = q.skip ?? 0;
    const take = q.take ?? DEFAULT_TAKE;
    const search = q.search?.trim();
    const where: Prisma.ClubWhereInput = {
      // Accent-insensitive too (#566).
      ...(search && {
        nameSearch: { contains: foldSearchText(search), mode: "insensitive" },
      }),
      ...(q.status && {
        disabledAt: q.status === "active" ? null : { not: null },
      }),
      ...(q.filters?.length && {
        AND: listFiltersWhere(ADMIN_CLUBS_FILTER_COLUMNS, q.filters),
      }),
    };
    const [total, rows] = await Promise.all([
      this.prisma.club.count({ where }),
      this.prisma.club.findMany({
        where,
        orderBy: listOrderBy(
          q.sortBy,
          q.sortOrder,
          CLUB_ORDERS,
          DEFAULT_CLUB_ORDER,
        ),
        skip,
        take,
        select: adminClubListSelect,
      }),
    ]);
    const ids = rows.map((r) => r.id);
    const [counts, configured] = await Promise.all([
      this.memberCounts(ids),
      this.helloAssoConfigured(ids),
    ]);
    return createPaginatedResponse(
      rows.map((r) => ({
        ...r,
        ...(counts.get(r.id) ?? { memberCount: 0, clubAccountCount: 0 }),
        helloAssoConfigured: configured.has(r.id),
        paymentProvider: effectivePaymentProvider(r.paymentProvider),
      })),
      total,
      skip,
      take,
    );
  }

  /** Active clubs for selects, plus `includeId` (the current value). */
  options(includeId?: string): Promise<AdminClubOptionDto[]> {
    return this.prisma.club.findMany({
      where: includeId
        ? { OR: [{ disabledAt: null }, { id: includeId }] }
        : { disabledAt: null },
      orderBy: { name: "asc" },
      take: MAX_CLUBS,
      select: adminClubOptionSelect,
    });
  }

  async detail(id: string): Promise<AdminClubDetailDto> {
    const club = await this.prisma.club.findUnique({
      where: { id },
      select: adminClubListSelect,
    });
    if (!club) throw new NotFoundException("Club introuvable");
    const usage = await clubUsage(this.prisma, club);
    const configured = await this.helloAssoConfigured([id]);
    const members = await this.prisma.user.findMany({
      where: { clubId: id },
      orderBy: [{ lastName: "asc" }, { firstName: "asc" }, { id: "asc" }],
      take: MAX_MEMBERS,
      select: adminClubMemberSelect,
    });
    return {
      ...club,
      ...usage,
      helloAssoConfigured: configured.has(id),
      paymentProvider: effectivePaymentProvider(club.paymentProvider),
      members,
    };
  }

  /** One grouped query for a page of clubs (members vs CLUB accounts). */
  private async memberCounts(
    ids: string[],
  ): Promise<Map<string, MemberCounts>> {
    const counts = new Map<string, MemberCounts>();
    if (!ids.length) return counts;
    // groupBy cannot group on an array membership: one query per side.
    const [accounts, members] = await Promise.all([
      this.prisma.user.groupBy({
        by: ["clubId"],
        where: { clubId: { in: ids }, ...withRole(UserRole.CLUB) },
        _count: { _all: true },
      }),
      this.prisma.user.groupBy({
        by: ["clubId"],
        where: { clubId: { in: ids }, NOT: withRole(UserRole.CLUB) },
        _count: { _all: true },
      }),
    ]);
    const entry = (clubId: string): MemberCounts => {
      const c = counts.get(clubId) ?? { memberCount: 0, clubAccountCount: 0 };
      counts.set(clubId, c);
      return c;
    };
    for (const g of accounts) {
      if (g.clubId) entry(g.clubId).clubAccountCount += g._count._all;
    }
    for (const g of members) {
      if (g.clubId) entry(g.clubId).memberCount += g._count._all;
    }
    return counts;
  }

  /**
   * Filtered in the database so the HelloAsso secret is never read. `not: ""`
   * also excludes NULL (SQL `<> ''` is not true for NULL).
   */
  private async helloAssoConfigured(ids: string[]): Promise<Set<string>> {
    if (!ids.length) return new Set();
    const rows = await this.prisma.club.findMany({
      where: {
        id: { in: ids },
        helloAssoClientId: { not: "" },
        helloAssoClientSecret: { not: "" },
        helloAssoOrgSlug: { not: "" },
      },
      select: { id: true },
      take: ids.length,
    });
    return new Set(rows.map((r) => r.id));
  }
}
