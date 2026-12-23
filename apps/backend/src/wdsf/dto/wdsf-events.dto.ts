import { ApiProperty, ApiPropertyOptional } from "@nestjs/swagger";
import { IsIn, IsOptional } from "class-validator";

export const WDSF_PERIODS = ["upcoming", "past"] as const;
export type WdsfPeriod = (typeof WDSF_PERIODS)[number];

export const WDSF_STATES = ["READY", "LOADING", "UNAVAILABLE"] as const;
export type WdsfState = (typeof WDSF_STATES)[number];

export const WDSF_COMPETITION_STATUSES = [
  "SCHEDULED",
  "LIVE",
  "PROVISIONAL_RESULTS",
  "RESULTS",
  "CANCELLED",
  "POSTPONED",
] as const;
export type WdsfCompetitionStatus = (typeof WDSF_COMPETITION_STATUSES)[number];

const stateProperty = {
  enum: WDSF_STATES,
  enumName: "WdsfState",
  description:
    "READY : données présentes ; LOADING : lecture en cours auprès de la WDSF, redemander dans quelques secondes ; UNAVAILABLE : WDSF injoignable.",
};

export class WdsfEventsQueryDto {
  @ApiPropertyOptional({ enum: WDSF_PERIODS, default: "upcoming" })
  @IsOptional()
  @IsIn(WDSF_PERIODS)
  period: WdsfPeriod = "upcoming";
}

export class WdsfCompetitionDto {
  @ApiProperty()
  id!: number;

  @ApiProperty({ description: "Nom complet, en anglais (source WDSF)" })
  name!: string;

  @ApiProperty({ format: "date", example: "2026-12-05" })
  date!: string;

  @ApiProperty({ example: "Latin" })
  discipline!: string;

  @ApiProperty({ example: "Adult" })
  ageGroup!: string;

  @ApiProperty({ example: "World Open" })
  type!: string;

  @ApiProperty({
    enum: WDSF_COMPETITION_STATUSES,
    enumName: "WdsfCompetitionStatus",
  })
  status!: WdsfCompetitionStatus;
}

export class WdsfEventSummaryDto {
  @ApiProperty()
  id!: string;

  @ApiProperty({ example: "Paris" })
  city!: string;

  @ApiProperty({ example: "France" })
  country!: string;

  @ApiProperty({ format: "date" })
  startDate!: string;

  @ApiProperty({ format: "date" })
  endDate!: string;

  @ApiProperty({ description: "Nombre d'épreuves" })
  competitionCount!: number;

  @ApiProperty({ description: "Nombre d'épreuves dont le classement existe" })
  resultCount!: number;
}

export class WdsfEventDetailDto extends WdsfEventSummaryDto {
  @ApiProperty({
    type: String,
    nullable: true,
    description: "Page officielle de l'événement sur le site de la WDSF",
  })
  officialUrl!: string | null;

  @ApiProperty({ type: [WdsfCompetitionDto] })
  competitions!: WdsfCompetitionDto[];
}

export class WdsfEventsResponseDto {
  @ApiProperty(stateProperty)
  state!: WdsfState;

  @ApiProperty({ type: [WdsfEventSummaryDto] })
  events!: WdsfEventSummaryDto[];
}

export class WdsfEventResponseDto {
  @ApiProperty(stateProperty)
  state!: WdsfState;

  @ApiProperty({ type: WdsfEventDetailDto, nullable: true })
  event!: WdsfEventDetailDto | null;
}

export class WdsfRankingRowDto {
  @ApiProperty()
  id!: number;

  @ApiProperty({ example: 1 })
  rank!: number;

  @ApiProperty({ description: "Couple, danseur ou équipe" })
  name!: string;

  @ApiProperty({ example: "France" })
  country!: string;
}

export class WdsfResultsResponseDto {
  @ApiProperty(stateProperty)
  state!: WdsfState;

  @ApiProperty({ type: WdsfCompetitionDto, nullable: true })
  competition!: WdsfCompetitionDto | null;

  @ApiProperty({ type: [WdsfRankingRowDto] })
  ranking!: WdsfRankingRowDto[];
}
