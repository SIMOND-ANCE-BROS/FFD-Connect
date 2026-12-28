import { ApiPropertyOptional } from "@nestjs/swagger";
import { Transform } from "class-transformer";
import {
  IsBoolean,
  IsEnum,
  IsOptional,
  IsString,
  MaxLength,
} from "class-validator";
import { PaginationParamsDto } from "../../common/dto/pagination-params.dto";

/** Part of the calendar `GET /competitions` returns (#1205). */
export enum CompetitionListPeriod {
  UPCOMING = "UPCOMING",
  LIVE = "LIVE",
  PAST = "PAST",
}

/**
 * Query of `GET /competitions`. Every filter is optional: the app versions
 * that send none keep the whole calendar, oldest first.
 */
export class CompetitionListQueryDto extends PaginationParamsDto {
  @ApiPropertyOptional({
    enum: CompetitionListPeriod,
    description:
      "À venir (date croissante), en cours, ou passées (date décroissante). Absent = tout le calendrier, date croissante.",
  })
  @IsOptional()
  @IsEnum(CompetitionListPeriod)
  period?: CompetitionListPeriod;

  @ApiPropertyOptional({
    type: Boolean,
    description:
      "`true` = seulement les compétitions où l'utilisateur a une inscription en attente ou confirmée. Ignoré sans authentification.",
  })
  @IsOptional()
  @Transform(({ value }: { value: unknown }) =>
    value === "true" ? true : value === "false" ? false : value,
  )
  @IsBoolean()
  registered?: boolean;

  @ApiPropertyOptional({
    type: Boolean,
    description:
      "`true` = retire des périodes `UPCOMING` et `PAST` les compétitions en cours, qui y restent sinon pour les anciennes versions de l'application.",
  })
  @IsOptional()
  @Transform(({ value }: { value: unknown }) =>
    value === "true" ? true : value === "false" ? false : value,
  )
  @IsBoolean()
  excludeLive?: boolean;

  @ApiPropertyOptional({
    description: "Titre ou ville : chaque mot doit s'y trouver.",
  })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  @Transform(({ value }: { value: unknown }) =>
    // PostgreSQL refuses a NUL in text.
    typeof value === "string" ? value.replaceAll("\0", "").trim() : value,
  )
  search?: string;
}
