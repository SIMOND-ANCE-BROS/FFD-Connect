import { Injectable, NotFoundException } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { rolesOf, withRole } from "../auth/roles";
import { listOrderBy, type SortOrder } from "../common/dto/sort-params";
import { createPaginatedResponse } from "../common/utils/pagination.util";
import { withDerivedCompetitionLevel } from "../common/competition-level";
import { PrismaService } from "../prisma/prisma.service";
import { isLicenseExpired } from "../licenses/license-expiry";
import { isCreatedByAdmin } from "./admin-audit.util";
import {
  adminUserDetailSelect,
  adminUserListSelect,
} from "../utils/prisma-selects";
import { listFiltersWhere } from "../common/list-filters/list-filters";
import {
  ADMIN_USERS_FILTER_COLUMNS,
  AdminUserDetailDto,
  AdminUserListItemDto,
  AdminUsersPageDto,
  type AdminUsersSortField,
  LicenseStatus,
  ListAdminUsersQueryDto,
} from "./dto/admin-users.dto";
import { foldSearchText } from "../common/list-filters/search-fold";

const DEFAULT_TAKE = 50;
const DAY_MS = 86_400_000;

type ListRow = Prisma.UserGetPayload<{ select: typeof adminUserListSelect }>;
type UserOrder = Prisma.UserOrderByWithRelationInput;

/** Empty values last whatever the direction; id breaks ties (#443). */
const USER_ORDERS: Record<AdminUsersSortField, (o: SortOrder) => UserOrder[]> =
  {
    name: (o) => [{ lastName: o }, { firstName: o }, { id: o }],
    email: (o) => [{ email: o }, { id: o }],
    role: (o) => [{ role: o }, { id: o }],
    club: (o) => [{ clubName: { sort: o, nulls: "last" } }, { id: o }],
    category: (o) => [{ category: { sort: o, nulls: "last" } }, { id: o }],
    ageGroup: (o) => [{ ageGroup: { sort: o, nulls: "last" } }, { id: o }],
    createdAt: (o) => [{ createdAt: o }, { id: o }],
    lastLoginAt: (o) => [
      { lastLoginAt: { sort: o, nulls: "last" } },
      { id: o },
    ],
  };
// id breaks createdAt ties so offset pages never overlap or skip rows.
const DEFAULT_USER_ORDER: UserOrder[] = [{ createdAt: "desc" }, { id: "desc" }];

export function licenseStatus(
  license: { validUntil: Date } | null,
  now: Date,
): LicenseStatus | null {
  if (!license) return null;
  // Valid through the whole Paris day of validUntil, like the app (#384).
  return isLicenseExpired(license.validUntil, now) ? "EXPIRED" : "ACTIVE";
}

function toListItem(row: ListRow, now: Date): AdminUserListItemDto {
  const { license, ...rest } = row;
  return {
    ...rest,
    roles: rolesOf(rest),
    licenseStatus: licenseStatus(license, now),
    licenseNumber: license?.number ?? null,
  };
}

/** Back-office reads of users (list + detail). */
@Injectable()
export class AdminUsersQueryService {
  constructor(private readonly prisma: PrismaService) {}

  async list(q: ListAdminUsersQueryDto): Promise<AdminUsersPageDto> {
    const skip = q.skip ?? 0;
    const take = q.take ?? DEFAULT_TAKE;
    const search = q.search?.trim();
    const and: Prisma.UserWhereInput[] = [
      ...(q.role ? [withRole(q.role)] : []),
      ...listFiltersWhere(ADMIN_USERS_FILTER_COLUMNS, q.filters),
    ];
    const where: Prisma.UserWhereInput = {
      ...(search && {
        OR: [
          { email: { contains: search, mode: "insensitive" } },
          // Names ignore accents too (#566).
          {
            firstNameSearch: {
              contains: foldSearchText(search),
              mode: "insensitive",
            },
          },
          {
            lastNameSearch: {
              contains: foldSearchText(search),
              mode: "insensitive",
            },
          },
        ],
      }),
      // AND, never next to the search OR: withRole is itself an OR.
      ...(and.length > 0 && { AND: and }),
      ...(q.clubId && { clubId: q.clubId }),
      ...(q.category && { category: q.category }),
      ...(q.status && {
        disabledAt: q.status === "active" ? null : { not: null },
      }),
      ...((q.createdFrom || q.createdTo) && {
        createdAt: {
          ...(q.createdFrom && { gte: new Date(q.createdFrom) }),
          // createdTo is inclusive: strictly before the next day.
          ...(q.createdTo && {
            lt: new Date(new Date(q.createdTo).getTime() + DAY_MS),
          }),
        },
      }),
    };

    const [total, rows] = await Promise.all([
      this.prisma.user.count({ where }),
      this.prisma.user.findMany({
        where,
        orderBy: listOrderBy(
          q.sortBy,
          q.sortOrder,
          USER_ORDERS,
          DEFAULT_USER_ORDER,
        ),
        skip,
        take,
        select: adminUserListSelect,
      }),
    ]);
    const now = new Date();
    return createPaginatedResponse(
      rows.map((r) => toListItem(r, now)),
      total,
      skip,
      take,
    );
  }

  async detail(id: string): Promise<AdminUserDetailDto> {
    const row = await this.prisma.user.findUnique({
      where: { id },
      select: adminUserDetailSelect,
    });
    if (!row) throw new NotFoundException("Utilisateur introuvable");
    const { license, club, ...rest } = row;
    return {
      // Deprecated single level derived from the per-discipline ones (#239).
      ...withDerivedCompetitionLevel(rest),
      // Stored roles (no club status): a disabled club still shows its extra CLUB.
      roles: rolesOf(rest),
      createdByAdmin: await isCreatedByAdmin(this.prisma, id),
      clubDisabledAt: club?.disabledAt ?? null,
      licenseStatus: licenseStatus(license, new Date()),
      licenseNumber: license?.number ?? null,
      licenseValidUntil: license?.validUntil ?? null,
    };
  }
}
