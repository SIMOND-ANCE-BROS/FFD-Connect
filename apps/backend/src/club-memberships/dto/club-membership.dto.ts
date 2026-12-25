import { ApiProperty, ApiPropertyOptional } from "@nestjs/swagger";
import {
  ClubMembershipPaymentMethod,
  ClubMembershipStatus,
} from "@prisma/client";
import { Transform, Type } from "class-transformer";
import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsEnum,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  MaxLength,
  Min,
  MinLength,
  ValidateNested,
} from "class-validator";
import { AdminPageMetaDto } from "../../admin/dto/admin-audit.dto";
import { PaginationParamsDto } from "../../common/dto/pagination-params.dto";

/** Same bound as `clubMembershipCampaignSelect.plans.take`. */
export const MAX_MEMBERSHIP_PLANS = 20;
/** 10 000 €: far above any yearly fee, catches a price typed in cents twice. */
export const MAX_MEMBERSHIP_PRICE_CENTS = 1_000_000;

/** Methods settled directly with the club: ONLINE is never declared by hand. */
export const OFFLINE_PAYMENT_METHODS = [
  ClubMembershipPaymentMethod.CASH,
  ClubMembershipPaymentMethod.CHECK,
  ClubMembershipPaymentMethod.TRANSFER,
] as const;
export type OfflinePaymentMethod = (typeof OFFLINE_PAYMENT_METHODS)[number];

/** Follow-up of a member: a membership status, or no membership at all. */
export const MEMBERSHIP_FOLLOW_UPS = [
  "PAID",
  "PENDING_PAYMENT",
  "NOT_RENEWED",
] as const;
export type MembershipFollowUp = (typeof MEMBERSHIP_FOLLOW_UPS)[number];

const trim = ({ value }: { value: unknown }) =>
  typeof value === "string" ? value.trim() : value;

export class MembershipPlanInputDto {
  @ApiPropertyOptional({
    description: "Formule existante à modifier ; absent = nouvelle formule",
  })
  @IsOptional()
  @IsUUID()
  id?: string;

  @ApiProperty({ example: "Adulte", maxLength: 80 })
  @Transform(trim)
  @IsString()
  @MinLength(1)
  @MaxLength(80)
  label!: string;

  @ApiPropertyOptional({ maxLength: 300 })
  @Transform(trim)
  @IsOptional()
  @IsString()
  @MaxLength(300)
  description?: string;

  @ApiProperty({
    description: "Prix en centimes (0 = gratuit)",
    minimum: 0,
    maximum: MAX_MEMBERSHIP_PRICE_CENTS,
    example: 25000,
  })
  @IsInt()
  @Min(0)
  @Max(MAX_MEMBERSHIP_PRICE_CENTS)
  priceCents!: number;
}

export class SaveMembershipCampaignDto {
  @ApiProperty({
    description: "true = les membres voient la campagne et peuvent adhérer",
  })
  @IsBoolean()
  isOpen!: boolean;

  @ApiProperty({
    type: [MembershipPlanInputDto],
    description:
      "Toutes les formules, dans l'ordre d'affichage. Une formule existante absente de la liste est retirée.",
  })
  @IsArray()
  @ArrayMaxSize(MAX_MEMBERSHIP_PLANS)
  @ValidateNested({ each: true })
  @Type(() => MembershipPlanInputDto)
  plans!: MembershipPlanInputDto[];
}

export class ChooseMembershipDto {
  @ApiProperty()
  @IsUUID()
  planId!: string;

  @ApiProperty({
    enum: OFFLINE_PAYMENT_METHODS,
    description: "Règlement remis directement au club",
  })
  @IsIn(OFFLINE_PAYMENT_METHODS)
  paymentMethod!: OfflinePaymentMethod;
}

export class RecordMembershipDto extends ChooseMembershipDto {
  @ApiProperty({
    enum: ClubMembershipStatus,
    enumName: "ClubMembershipStatus",
    description: "PAID = règlement reçu par le club",
  })
  @IsEnum(ClubMembershipStatus)
  status!: ClubMembershipStatus;
}

export class RemindMembersDto {
  @ApiProperty({
    format: "uuid",
    description: "Choisi par l'appelant : le même envoi répété est refusé",
  })
  @IsUUID()
  id!: string;
}

export class ListMembershipFollowUpQueryDto extends PaginationParamsDto {
  @ApiPropertyOptional({ enum: MEMBERSHIP_FOLLOW_UPS })
  @IsOptional()
  @IsIn(MEMBERSHIP_FOLLOW_UPS)
  followUp?: MembershipFollowUp;
}

export class MembershipPlanDto {
  @ApiProperty() id!: string;
  @ApiProperty() label!: string;
  @ApiProperty({ type: String, nullable: true }) description!: string | null;
  @ApiProperty({ description: "Prix en centimes" }) priceCents!: number;
}

export class MembershipCampaignDto {
  @ApiProperty({
    description: "Année de début de la saison (2027 = 2027-2028)",
  })
  season!: number;

  @ApiProperty() isOpen!: boolean;
  @ApiProperty({ type: [MembershipPlanDto] }) plans!: MembershipPlanDto[];
}

export class MembershipDto {
  @ApiProperty() id!: string;

  @ApiProperty({
    type: String,
    nullable: true,
    description: "Formule choisie, éventuellement retirée depuis",
  })
  planId!: string | null;

  @ApiProperty() planLabel!: string;

  @ApiProperty({ description: "Montant dû en centimes, figé au choix" })
  amountCents!: number;

  @ApiProperty({
    enum: ClubMembershipStatus,
    enumName: "ClubMembershipStatus",
  })
  status!: ClubMembershipStatus;

  @ApiProperty({
    enum: ClubMembershipPaymentMethod,
    enumName: "ClubMembershipPaymentMethod",
  })
  paymentMethod!: ClubMembershipPaymentMethod;

  @ApiProperty({ type: String, format: "date-time", nullable: true })
  paidAt!: Date | null;

  @ApiProperty({ type: String, format: "date-time" })
  createdAt!: Date;
}

export class MyMembershipCampaignDto extends MembershipCampaignDto {
  @ApiProperty({ type: MembershipDto, nullable: true })
  membership!: MembershipDto | null;
}

export class MembershipCountsDto {
  @ApiProperty({ description: "Membres actuels du club" }) members!: number;
  @ApiProperty() paid!: number;
  @ApiProperty() pendingPayment!: number;
  @ApiProperty() notRenewed!: number;
}

export class MembershipFollowUpRowDto {
  @ApiProperty() id!: string;
  @ApiProperty() firstName!: string;
  @ApiProperty() lastName!: string;
  @ApiProperty({ type: MembershipDto, nullable: true })
  membership!: MembershipDto | null;
}

export class MembershipFollowUpPageDto {
  @ApiProperty({ type: MembershipCountsDto }) counts!: MembershipCountsDto;
  @ApiProperty({ type: [MembershipFollowUpRowDto] })
  data!: MembershipFollowUpRowDto[];
  @ApiProperty({ type: AdminPageMetaDto }) meta!: AdminPageMetaDto;
}
