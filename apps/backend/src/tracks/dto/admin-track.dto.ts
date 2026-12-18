import { ApiProperty, ApiPropertyOptional } from "@nestjs/swagger";
import { Prisma, TrackStatus } from "@prisma/client";
import { Transform } from "class-transformer";
import {
  IsBoolean,
  IsEnum,
  IsOptional,
  IsString,
  MaxLength,
  MinLength,
} from "class-validator";
import { AdminPageMetaDto } from "../../admin/dto/admin-audit.dto";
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

/** Bounds of the catalogue search (track title or artist). */
export const ADMIN_TRACK_SEARCH_MIN_LENGTH = 2;
export const ADMIN_TRACK_SEARCH_MAX_LENGTH = 100;

/** Columns the back-office catalogue can be filtered on, with operators (#557). */
export const ADMIN_TRACKS_FILTER_COLUMNS: FilterColumns<Prisma.TrackWhereInput> =
  {
    title: { kind: "text", where: (c) => ({ titleSearch: c }) },
    artist: { kind: "text", where: (c) => ({ artistSearch: c }) },
    style: {
      kind: "text",
      where: (c) => ({ styleSearch: c }),
      whereNull: { style: null },
    },
    bpm: { kind: "number", where: (c) => ({ bpm: c }) },
    status: enumColumn(Object.values(TrackStatus), (status) => ({ status })),
    createdAt: { kind: "date", where: (c) => ({ createdAt: c }) },
  };
export const AdminTracksFilterDto = listFilterSchema(
  "AdminTracksFilterDto",
  Object.keys(ADMIN_TRACKS_FILTER_COLUMNS),
);

/** Columns the back-office catalogue can be sorted on (#443). */
export const ADMIN_TRACKS_SORT_FIELDS = [
  "title",
  "artist",
  "style",
  "bpm",
  "status",
  "createdAt",
] as const;
export type AdminTracksSortField = (typeof ADMIN_TRACKS_SORT_FIELDS)[number];

const trim = ({ value }: { value: unknown }): unknown =>
  typeof value === "string" ? value.trim() : value;

/**
 * Query-string flag: only the strings "true" and "false" (what the generated
 * clients send for a boolean). `@Type(() => Boolean)` would read "false" as
 * true; any other value stays a string and fails @IsBoolean.
 */
const toFlag = ({ value }: { value: unknown }): unknown =>
  value === "true" ? true : value === "false" ? false : value;

/**
 * Admin catalogue filters. Unlike GET /tracks, no library filter: blacklisted,
 * pending, failed and ambiance tracks are listed too.
 */
export class ListAdminTracksQueryDto extends PaginationParamsDto {
  @ApiPropertyOptional({
    description:
      "Recherche dans le titre ou l'artiste, sans tenir compte de la casse",
    minLength: ADMIN_TRACK_SEARCH_MIN_LENGTH,
    maxLength: ADMIN_TRACK_SEARCH_MAX_LENGTH,
  })
  @IsOptional()
  @Transform(trim)
  @IsString()
  @MinLength(ADMIN_TRACK_SEARCH_MIN_LENGTH)
  @MaxLength(ADMIN_TRACK_SEARCH_MAX_LENGTH)
  q?: string;

  @ApiPropertyOptional({ enum: TrackStatus, enumName: "TrackStatus" })
  @IsOptional()
  @IsEnum(TrackStatus)
  status?: TrackStatus;

  @ApiPropertyOptional({
    type: Boolean,
    description:
      "true : seulement les musiques blacklistées ; false : seulement les autres",
  })
  @IsOptional()
  @Transform(toFlag)
  @IsBoolean()
  blacklisted?: boolean;

  @ApiPropertyOptional({
    description: "Danse (libellé exact, sans tenir compte de la casse)",
    maxLength: 64,
  })
  @IsOptional()
  @Transform(trim)
  @IsString()
  @MinLength(1)
  @MaxLength(64)
  style?: string;

  @ApiPropertyOptional({
    type: Boolean,
    description:
      "true : seulement l'ambiance (style ou artiste « Ambiance ») ; false : tout sauf l'ambiance",
  })
  @IsOptional()
  @Transform(toFlag)
  @IsBoolean()
  ambiance?: boolean;

  @SortByParam(ADMIN_TRACKS_SORT_FIELDS)
  sortBy?: AdminTracksSortField;

  @SortOrderParam()
  sortOrder?: SortOrder;

  @ListFiltersParam(ADMIN_TRACKS_FILTER_COLUMNS)
  filters?: ListFilter[];
}

/** One track as the back-office sees it (real title, moderation flags, status). */
export class AdminTrackDto {
  @ApiProperty() id!: string;
  @ApiProperty() title!: string;
  @ApiProperty() artist!: string;
  @ApiProperty({
    type: String,
    nullable: true,
    description: "Danse (texte libre ; « Ambiance » pour la musique de pause)",
  })
  style!: string | null;
  @ApiProperty({ description: "Tempo en MPM (mesures par minute)" })
  bpm!: number;
  @ApiProperty({ description: "Tempo brut détecté (BPM), 0 si inconnu" })
  rawBpm!: number;
  @ApiProperty({
    type: [Number],
    description: "Paso doble : timecodes (secondes) des clashs",
  })
  clashTimecodes!: number[];
  @ApiProperty() blacklisted!: boolean;
  @ApiProperty({ enum: TrackStatus, enumName: "TrackStatus" })
  status!: TrackStatus;
  @ApiProperty({
    type: String,
    nullable: true,
    description: "Source track-prep (ex. apple:1091542189)",
  })
  sourceKey!: string | null;
  @ApiProperty({
    description:
      "Fichier audio, servi par GET /uploads/{filename} (hors préfixe /api/v1)",
  })
  filename!: string;
  @ApiProperty({
    type: String,
    nullable: true,
    description: "Pochette, servie par GET /uploads/{artwork}",
  })
  artwork!: string | null;
  @ApiProperty({ type: String, format: "date-time" }) createdAt!: Date;
  @ApiProperty({ description: "Propositions de correction en attente" })
  pendingCorrections!: number;
}

export class AdminTracksPageDto {
  @ApiProperty({ type: [AdminTrackDto] }) data!: AdminTrackDto[];
  @ApiProperty({ type: AdminPageMetaDto }) meta!: AdminPageMetaDto;
}
