import { ApiProperty, ApiPropertyOptional } from "@nestjs/swagger";
import {
  PartnerSearchGoal,
  PartnerSearchPhotoStatus,
  PartnerSearchReportReason,
  PartnerSearchRole,
  PartnerSearchStyle,
  PassportLevel,
} from "@prisma/client";
import { Transform } from "class-transformer";
import {
  ArrayNotEmpty,
  ArrayUnique,
  IsArray,
  IsBoolean,
  IsEnum,
  IsIn,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  MaxLength,
  Min,
} from "class-validator";
import {
  PARTNER_SEARCH_ABOUT_MAX,
  PARTNER_SEARCH_COMMENT_MAX,
  PARTNER_SEARCH_MAX_HEIGHT_CM,
  PARTNER_SEARCH_MESSAGE_MAX,
  PARTNER_SEARCH_MIN_HEIGHT_CM,
  PARTNER_SEARCH_REGIONS,
} from "../partner-search.constants";
import {
  PARTNER_SEARCH_REFUSALS,
  type PartnerSearchRefusal,
} from "../partner-search-eligibility";

const Trimmed = () =>
  Transform(({ value }: { value: unknown }) =>
    typeof value === "string" ? value.trim() : value,
  );

export class SavePartnerSearchProfileDto {
  @ApiProperty({ description: "Visible par les autres danseurs inscrits." })
  @IsBoolean()
  visible!: boolean;

  @ApiProperty({
    enum: PartnerSearchStyle,
    enumName: "PartnerSearchStyle",
    isArray: true,
  })
  @IsArray()
  @ArrayNotEmpty()
  @ArrayUnique()
  @IsEnum(PartnerSearchStyle, { each: true })
  styles!: PartnerSearchStyle[];

  @ApiProperty({ enum: PartnerSearchRole, enumName: "PartnerSearchRole" })
  @IsEnum(PartnerSearchRole)
  danceRole!: PartnerSearchRole;

  @ApiProperty({ enum: PartnerSearchRole, enumName: "PartnerSearchRole" })
  @IsEnum(PartnerSearchRole)
  seekingRole!: PartnerSearchRole;

  @ApiProperty({ enum: PartnerSearchGoal, enumName: "PartnerSearchGoal" })
  @IsEnum(PartnerSearchGoal)
  goal!: PartnerSearchGoal;

  @ApiProperty({
    minimum: PARTNER_SEARCH_MIN_HEIGHT_CM,
    maximum: PARTNER_SEARCH_MAX_HEIGHT_CM,
  })
  @IsInt()
  @Min(PARTNER_SEARCH_MIN_HEIGHT_CM)
  @Max(PARTNER_SEARCH_MAX_HEIGHT_CM)
  heightCm!: number;

  @ApiPropertyOptional({ type: Number, nullable: true })
  @IsOptional()
  @IsInt()
  @Min(PARTNER_SEARCH_MIN_HEIGHT_CM)
  @Max(PARTNER_SEARCH_MAX_HEIGHT_CM)
  minHeightCm?: number | null;

  @ApiPropertyOptional({ type: Number, nullable: true })
  @IsOptional()
  @IsInt()
  @Min(PARTNER_SEARCH_MIN_HEIGHT_CM)
  @Max(PARTNER_SEARCH_MAX_HEIGHT_CM)
  maxHeightCm?: number | null;

  @ApiProperty({ enum: PARTNER_SEARCH_REGIONS })
  @IsIn(PARTNER_SEARCH_REGIONS)
  region!: string;

  @ApiPropertyOptional({
    type: String,
    nullable: true,
    maxLength: PARTNER_SEARCH_ABOUT_MAX,
  })
  @IsOptional()
  @Trimmed()
  @IsString()
  @MaxLength(PARTNER_SEARCH_ABOUT_MAX)
  about?: string | null;
}

export class PartnerSearchOwnPhotoDto {
  @ApiProperty() id!: string;
  @ApiProperty({
    enum: PartnerSearchPhotoStatus,
    enumName: "PartnerSearchPhotoStatus",
  })
  status!: PartnerSearchPhotoStatus;
}

export class PartnerSearchOwnProfileDto {
  @ApiProperty() id!: string;
  @ApiProperty() visible!: boolean;
  @ApiProperty({
    enum: PartnerSearchStyle,
    enumName: "PartnerSearchStyle",
    isArray: true,
  })
  styles!: PartnerSearchStyle[];
  @ApiProperty({ enum: PartnerSearchRole, enumName: "PartnerSearchRole" })
  danceRole!: PartnerSearchRole;
  @ApiProperty({ enum: PartnerSearchRole, enumName: "PartnerSearchRole" })
  seekingRole!: PartnerSearchRole;
  @ApiProperty({ enum: PartnerSearchGoal, enumName: "PartnerSearchGoal" })
  goal!: PartnerSearchGoal;
  @ApiProperty() heightCm!: number;
  @ApiProperty({ type: Number, nullable: true }) minHeightCm!: number | null;
  @ApiProperty({ type: Number, nullable: true }) maxHeightCm!: number | null;
  @ApiProperty() region!: string;
  @ApiProperty({ type: String, nullable: true }) about!: string | null;
  @ApiProperty({ type: [PartnerSearchOwnPhotoDto] })
  photos!: PartnerSearchOwnPhotoDto[];
}

export class PartnerSearchMeDto {
  @ApiProperty({
    // `null` in the enum too: generators ignore `nullable` on an enum (#290).
    enum: [...PARTNER_SEARCH_REFUSALS, null],
    nullable: true,
    description: "Pourquoi le compte n'a pas accès ; null quand il y a accès.",
  })
  refusal!: PartnerSearchRefusal | null;

  @ApiProperty({ type: PartnerSearchOwnProfileDto, nullable: true })
  profile!: PartnerSearchOwnProfileDto | null;
}

export class PartnerSearchLevelDto {
  @ApiProperty({ enum: PartnerSearchStyle, enumName: "PartnerSearchStyle" })
  style!: PartnerSearchStyle;
  @ApiProperty({ type: String, nullable: true })
  competitionLevel!: string | null;
  @ApiProperty({
    enum: [...Object.values(PassportLevel), null],
    nullable: true,
  })
  passportLevel!: PassportLevel | null;
}

/** Another dancer: first name and initial only, never the account id. */
export class PartnerSearchCardDto {
  @ApiProperty({ description: "Identifiant du profil, jamais du compte." })
  profileId!: string;
  @ApiProperty({ example: "Camille M." }) displayName!: string;
  @ApiProperty({ type: [PartnerSearchLevelDto] })
  levels!: PartnerSearchLevelDto[];
  @ApiProperty({ enum: PartnerSearchRole, enumName: "PartnerSearchRole" })
  danceRole!: PartnerSearchRole;
  @ApiProperty({ enum: PartnerSearchRole, enumName: "PartnerSearchRole" })
  seekingRole!: PartnerSearchRole;
  @ApiProperty({ enum: PartnerSearchGoal, enumName: "PartnerSearchGoal" })
  goal!: PartnerSearchGoal;
  @ApiProperty() heightCm!: number;
  @ApiProperty({ type: Number, nullable: true }) minHeightCm!: number | null;
  @ApiProperty({ type: Number, nullable: true }) maxHeightCm!: number | null;
  @ApiProperty() region!: string;
  @ApiProperty({ type: String, nullable: true }) about!: string | null;
  @ApiProperty({ type: [String] }) photoIds!: string[];
}

export class ListPartnerCandidatesQueryDto {
  @ApiPropertyOptional({ enum: PARTNER_SEARCH_REGIONS })
  @IsOptional()
  @IsIn(PARTNER_SEARCH_REGIONS)
  region?: string;

  @ApiPropertyOptional({
    enum: PartnerSearchStyle,
    enumName: "PartnerSearchStyle",
  })
  @IsOptional()
  @IsEnum(PartnerSearchStyle)
  style?: PartnerSearchStyle;
}

export class ChoosePartnerDto {
  @ApiProperty({ format: "uuid" })
  @IsUUID()
  profileId!: string;

  @ApiProperty({ description: "true : danser ensemble ; false : passer." })
  @IsBoolean()
  liked!: boolean;
}

export class PartnerChoiceResultDto {
  @ApiProperty({
    type: String,
    nullable: true,
    description: "Discussion ouverte quand le choix est réciproque.",
  })
  matchId!: string | null;
}

export class PartnerSearchMessageDto {
  @ApiProperty() id!: string;
  @ApiProperty() mine!: boolean;
  @ApiProperty() body!: string;
  @ApiProperty() createdAt!: Date;
  @ApiProperty() read!: boolean;
}

export class PartnerSearchMatchDto {
  @ApiProperty() id!: string;
  @ApiProperty({ example: "Camille M." }) displayName!: string;
  @ApiProperty({
    description: "La discussion ne peut plus que se lire ou se signaler.",
  })
  closed!: boolean;
  @ApiProperty({ type: PartnerSearchCardDto, nullable: true })
  profile!: PartnerSearchCardDto | null;
  @ApiProperty() lastActivityAt!: Date;
  @ApiProperty({ type: PartnerSearchMessageDto, nullable: true })
  lastMessage!: PartnerSearchMessageDto | null;
  @ApiProperty() unread!: boolean;
}

export class PartnerSearchMessagesQueryDto {
  @ApiPropertyOptional({
    format: "uuid",
    description: "Messages plus anciens que celui-ci.",
  })
  @IsOptional()
  @IsUUID()
  before?: string;
}

export class PartnerSearchMessagesDto {
  @ApiProperty({
    type: [PartnerSearchMessageDto],
    description: "Du plus récent au plus ancien.",
  })
  items!: PartnerSearchMessageDto[];
  @ApiProperty() hasMore!: boolean;
  @ApiProperty({ type: PartnerSearchMatchDto })
  match!: PartnerSearchMatchDto;
}

export class SendPartnerMessageDto {
  @ApiProperty({ maxLength: PARTNER_SEARCH_MESSAGE_MAX })
  @Trimmed()
  @IsString()
  @IsNotEmpty()
  @MaxLength(PARTNER_SEARCH_MESSAGE_MAX)
  body!: string;
}

/** Somebody met in the partner search: by profile or by conversation. */
export class PartnerSearchTargetDto {
  @ApiPropertyOptional({ format: "uuid" })
  @IsOptional()
  @IsUUID()
  profileId?: string;

  @ApiPropertyOptional({
    format: "uuid",
    description: "À la place du profil : la personne de cette discussion.",
  })
  @IsOptional()
  @IsUUID()
  matchId?: string;
}

export class ReportPartnerDto extends PartnerSearchTargetDto {
  @ApiProperty({
    enum: PartnerSearchReportReason,
    enumName: "PartnerSearchReportReason",
  })
  @IsEnum(PartnerSearchReportReason)
  reason!: PartnerSearchReportReason;

  @ApiPropertyOptional({ maxLength: PARTNER_SEARCH_COMMENT_MAX })
  @IsOptional()
  @Trimmed()
  @IsString()
  @MaxLength(PARTNER_SEARCH_COMMENT_MAX)
  comment?: string;
}

export class PartnerSearchBlockDto {
  @ApiProperty() id!: string;
  @ApiProperty({ example: "Camille M." }) displayName!: string;
  @ApiProperty() createdAt!: Date;
}
