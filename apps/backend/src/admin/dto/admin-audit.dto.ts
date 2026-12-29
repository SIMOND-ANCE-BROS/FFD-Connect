import { ApiProperty, ApiPropertyOptional } from "@nestjs/swagger";
import { IsIn, IsOptional, IsUUID } from "class-validator";
import { Prisma } from "@prisma/client";
import { PaginationParamsDto } from "../../common/dto/pagination-params.dto";
import {
  enumColumn,
  type FilterColumns,
  type ListFilter,
} from "../../common/list-filters/list-filters";
import {
  ListFiltersParam,
  listFilterSchema,
} from "../../common/list-filters/list-filters.dto";
import {
  SortByParam,
  SortOrderParam,
  type SortOrder,
} from "../../common/dto/sort-params";

export const AUDIT_ACTIONS = [
  "USER_UPDATE",
  // Lot 1 rows only; accounts created since lot 1b are logged as USER_CREATE.
  "CLUB_ACCOUNT_CREATE",
  "INVITATION_RESEND",
  "USER_CREATE",
  "USER_DISABLE",
  "USER_ENABLE",
  "USER_DELETE",
  // Login email and / or licence number changed by an administrator (#448).
  "USER_IDENTIFIERS_UPDATE",
  "CLUB_CREATE",
  "CLUB_UPDATE",
  "CLUB_DISABLE",
  "CLUB_ENABLE",
  "CLUB_DELETE",
  // Moderation decisions (lot 2), taken from the back-office or the mobile app.
  "TRACK_CORRECTION_APPROVE",
  "TRACK_CORRECTION_REJECT",
  // Track library (lot 3): back-office import, and edits / deletions from the
  // back-office or the mobile app.
  "TRACK_CREATE",
  "TRACK_UPDATE",
  "TRACK_DELETE",
  // Licence renewal moderation (#266). Views are logged too: the request and
  // its documents are health data (#63). Never any health data in before/after.
  "LICENSE_RENEWAL_VIEW",
  "LICENSE_RENEWAL_DOCUMENT_VIEW",
  "LICENSE_RENEWAL_APPROVE",
  "LICENSE_RENEWAL_REJECT",
  // Proof that a licence belongs to an account (#987). Views are logged: the
  // attestation carries identity data. Never the licence number.
  "LICENSE_CLAIM_VIEW",
  "LICENSE_CLAIM_DOCUMENT_VIEW",
  "LICENSE_CLAIM_APPROVE",
  "LICENSE_CLAIM_REJECT",
  // Partner search (#8): photo and report decisions. Views are logged too:
  // photos and copied messages are private data. Never their content.
  "PARTNER_PHOTO_VIEW",
  "PARTNER_PHOTO_APPROVE",
  "PARTNER_PHOTO_REJECT",
  "PARTNER_REPORT_VIEW",
  "PARTNER_REPORT_DISMISS",
  "PARTNER_REPORT_SUSPEND",
  "PARTNER_SUSPENSION_LIFT",
  // Published results imported for a competition (#652): counts only.
  "COMPETITION_RESULTS_IMPORT",
  // Imported results of an event removed (#690): event id and counts only.
  "COMPETITION_RESULTS_DELETE",
  // Catalog of dance domains and disciplines (#1027).
  "DANCE_DOMAIN_CREATE",
  "DANCE_DOMAIN_UPDATE",
  "DANCE_DOMAIN_DELETE",
  "DISCIPLINE_CREATE",
  "DISCIPLINE_UPDATE",
  "DISCIPLINE_DELETE",
  // Announcement sent to an audience (#648): title, target and count only.
  "ANNOUNCEMENT_SEND",
  // Federal committees and the clubs attached to them (#649).
  "COMMITTEE_CREATE",
  "COMMITTEE_UPDATE",
  "COMMITTEE_DELETE",
  "COMMITTEE_CLUBS_UPDATE",
  "COMPETITION_COMMITTEE_UPDATE",
] as const;
export type AuditAction = (typeof AUDIT_ACTIONS)[number];
export const AUDIT_TARGET_TYPES = [
  "USER",
  "CLUB",
  "TRACK_CORRECTION",
  "TRACK",
  "LICENSE_RENEWAL",
  "LICENSE_CLAIM",
  "PARTNER_PHOTO",
  "PARTNER_REPORT",
  "COMPETITION",
  "DANCE_DOMAIN",
  "DISCIPLINE",
  "ANNOUNCEMENT",
  "COMMITTEE",
] as const;
export type AuditTargetType = (typeof AUDIT_TARGET_TYPES)[number];

/** The journal sorts on its date only (#443): action codes have no useful order. */
export const AUDIT_SORT_FIELDS = ["createdAt"] as const;
export type AuditSortField = (typeof AUDIT_SORT_FIELDS)[number];

/** Columns the audit journal can be filtered on, with operators (#557). */
export const AUDIT_FILTER_COLUMNS: FilterColumns<Prisma.AdminAuditLogWhereInput> =
  {
    createdAt: { kind: "date", where: (c) => ({ createdAt: c }) },
    actor: {
      kind: "text",
      where: (c) => ({
        actor: { is: { OR: [{ lastNameSearch: c }, { firstNameSearch: c }] } },
      }),
      // A deleted administrator's rows keep no actor.
      whereNull: { actorId: null },
    },
    action: enumColumn(AUDIT_ACTIONS, (action) => ({ action })),
    targetType: enumColumn(AUDIT_TARGET_TYPES, (targetType) => ({
      targetType,
    })),
  };
export const AuditLogFilterDto = listFilterSchema(
  "AuditLogFilterDto",
  Object.keys(AUDIT_FILTER_COLUMNS),
);

export interface AuditEntry {
  /** Null for a change made without an account (linked extranet, #1346). */
  actorId: string | null;
  action: AuditAction;
  targetType: AuditTargetType;
  targetId: string;
  before?: Record<string, unknown>;
  after?: Record<string, unknown>;
}

export class ListAuditLogQueryDto extends PaginationParamsDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  actorId?: string;

  @ApiPropertyOptional({ enum: AUDIT_TARGET_TYPES })
  @IsOptional()
  @IsIn(AUDIT_TARGET_TYPES)
  targetType?: AuditTargetType;

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  targetId?: string;

  @ApiPropertyOptional({ enum: AUDIT_ACTIONS })
  @IsOptional()
  @IsIn(AUDIT_ACTIONS)
  action?: AuditAction;

  @SortByParam(AUDIT_SORT_FIELDS)
  sortBy?: AuditSortField;

  @SortOrderParam()
  sortOrder?: SortOrder;

  @ListFiltersParam(AUDIT_FILTER_COLUMNS)
  filters?: ListFilter[];
}

export class AuditLogEntryDto {
  @ApiProperty() id!: string;
  @ApiProperty({ enum: AUDIT_ACTIONS }) action!: AuditAction;
  @ApiProperty({ enum: AUDIT_TARGET_TYPES }) targetType!: AuditTargetType;
  @ApiProperty() targetId!: string;
  @ApiPropertyOptional({
    type: "object",
    additionalProperties: true,
    nullable: true,
  })
  before!: Record<string, unknown> | null;
  @ApiPropertyOptional({
    type: "object",
    additionalProperties: true,
    nullable: true,
  })
  after!: Record<string, unknown> | null;
  @ApiProperty({ nullable: true, type: String }) actorId!: string | null;
  @ApiProperty({ nullable: true, type: String }) actorName!: string | null;
  @ApiProperty() createdAt!: Date;
}

export class AdminPageMetaDto {
  @ApiProperty() total!: number;
  @ApiProperty() skip!: number;
  @ApiProperty() take!: number;
  @ApiProperty() hasMore!: boolean;
}

export class AuditLogPageDto {
  @ApiProperty({ type: [AuditLogEntryDto] }) data!: AuditLogEntryDto[];
  @ApiProperty({ type: AdminPageMetaDto }) meta!: AdminPageMetaDto;
}
