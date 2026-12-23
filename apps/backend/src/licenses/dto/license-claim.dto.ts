import { ApiProperty, ApiPropertyOptional } from "@nestjs/swagger";
import { LicenseClaimStatus } from "@prisma/client";
import { Transform, Type } from "class-transformer";
import {
  IsBoolean,
  IsEnum,
  IsIn,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
} from "class-validator";
import { AdminPageMetaDto } from "../../admin/dto/admin-audit.dto";
import {
  LICENSE_NUMBER_MAX_LENGTH,
  LICENSE_NUMBER_PATTERN,
} from "../license-number.util";

/** Why a proof was refused (#987): shown to the licensee, never free text. */
export const LICENSE_CLAIM_REJECTION_REASONS = [
  "ILLEGIBLE",
  "NOT_AN_ATTESTATION",
  "NAME_MISMATCH",
  "NUMBER_MISMATCH",
  "OTHER",
] as const;
export type LicenseClaimRejectionReason =
  (typeof LICENSE_CLAIM_REJECTION_REASONS)[number];

/**
 * What the staff sees of the licence a claim is about:
 * - FREE: never held;
 * - RELEASED: held by an account since deleted (#897);
 * - HELD: linked to another account, approving takes it over;
 * - UNKNOWN: no such licence.
 */
export const LICENSE_CLAIM_TARGET_STATES = [
  "FREE",
  "RELEASED",
  "HELD",
  "UNKNOWN",
] as const;
export type LicenseClaimTargetState =
  (typeof LICENSE_CLAIM_TARGET_STATES)[number];

export const LICENSE_CLAIM_PAGE_DEFAULT = 50;
export const LICENSE_CLAIM_PAGE_MAX = 50;

const trim = ({ value }: { value: unknown }): unknown =>
  typeof value === "string" ? value.trim() : value;

/** Multipart body of the proof: the file is read separately. */
export class SubmitLicenseClaimDto {
  @ApiProperty({
    description: "Numéro de licence FFD à rattacher au compte",
    maxLength: LICENSE_NUMBER_MAX_LENGTH,
    example: "FFD-2025-12345",
  })
  @Transform(trim)
  @IsString()
  @IsNotEmpty()
  @MaxLength(LICENSE_NUMBER_MAX_LENGTH)
  @Matches(LICENSE_NUMBER_PATTERN, { message: "Numéro de licence invalide." })
  licenseNumber!: string;
}

export class LicenseClaimDto {
  @ApiProperty({
    description:
      "Vrai si une licence est rattachée au compte : il n'y a rien à prouver",
  })
  hasLicense!: boolean;

  @ApiProperty({
    // `null` in the enum too: generators ignore `nullable` on an enum (#290).
    enum: [...Object.values(LicenseClaimStatus), null],
    nullable: true,
    description: "État de la demande, null si aucune n'a été faite",
  })
  status!: LicenseClaimStatus | null;

  @ApiProperty({ type: String, nullable: true })
  licenseNumber!: string | null;
  @ApiProperty({ type: Date, nullable: true }) submittedAt!: Date | null;
  @ApiProperty({ type: Date, nullable: true }) reviewedAt!: Date | null;
  @ApiProperty({
    enum: [...LICENSE_CLAIM_REJECTION_REASONS, null],
    nullable: true,
  })
  rejectionReason!: LicenseClaimRejectionReason | null;
}

export class ListLicenseClaimsQueryDto {
  @ApiPropertyOptional({
    enum: LicenseClaimStatus,
    enumName: "LicenseClaimStatus",
    default: LicenseClaimStatus.PENDING,
  })
  @IsOptional()
  @IsEnum(LicenseClaimStatus)
  status?: LicenseClaimStatus;

  @ApiPropertyOptional({ minimum: 0, default: 0 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  skip?: number;

  @ApiPropertyOptional({
    minimum: 1,
    maximum: LICENSE_CLAIM_PAGE_MAX,
    default: LICENSE_CLAIM_PAGE_DEFAULT,
  })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(LICENSE_CLAIM_PAGE_MAX)
  take?: number;
}

export class ApproveLicenseClaimDto {
  @ApiPropertyOptional({
    default: false,
    description:
      "Confirme le retrait de la licence au compte qui la détient. Obligatoire quand la licence est déjà rattachée (sinon 409).",
  })
  @IsOptional()
  @IsBoolean()
  takeOver?: boolean;
}

export class RejectLicenseClaimDto {
  @ApiProperty({ enum: LICENSE_CLAIM_REJECTION_REASONS })
  @IsIn(LICENSE_CLAIM_REJECTION_REASONS)
  reason!: LicenseClaimRejectionReason;
}

export class LicenseClaimPersonDto {
  @ApiProperty() id!: string;
  @ApiProperty() firstName!: string;
  @ApiProperty() lastName!: string;
}

export class AdminLicenseClaimListItemDto {
  @ApiProperty() id!: string;
  @ApiProperty({ enum: LicenseClaimStatus, enumName: "LicenseClaimStatus" })
  status!: LicenseClaimStatus;
  @ApiProperty() licenseNumber!: string;
  @ApiProperty({
    type: Boolean,
    nullable: true,
    description: "Numéro retrouvé sur l'attestation (lecture automatique)",
  })
  numberMatches!: boolean | null;
  @ApiProperty({
    type: Boolean,
    nullable: true,
    description: "Nom du compte retrouvé sur l'attestation",
  })
  nameMatches!: boolean | null;
  @ApiProperty({ type: Date, nullable: true }) submittedAt!: Date | null;
  @ApiProperty({ type: Date, nullable: true }) reviewedAt!: Date | null;
  @ApiProperty() decidedAutomatically!: boolean;
  @ApiProperty({
    enum: [...LICENSE_CLAIM_REJECTION_REASONS, null],
    nullable: true,
  })
  rejectionReason!: LicenseClaimRejectionReason | null;
  @ApiProperty({ type: LicenseClaimPersonDto }) user!: LicenseClaimPersonDto;
  @ApiProperty({ type: LicenseClaimPersonDto, nullable: true })
  reviewedBy!: LicenseClaimPersonDto | null;
}

export class AdminLicenseClaimsPageDto {
  @ApiProperty({ type: [AdminLicenseClaimListItemDto] })
  data!: AdminLicenseClaimListItemDto[];
  @ApiProperty({ type: AdminPageMetaDto }) meta!: AdminPageMetaDto;
}

export class LicenseClaimTargetDto {
  @ApiProperty({ enum: LICENSE_CLAIM_TARGET_STATES })
  state!: LicenseClaimTargetState;
  @ApiProperty({ type: Date, nullable: true }) validUntil!: Date | null;
  @ApiProperty({ type: String, nullable: true }) clubName!: string | null;
  @ApiProperty({
    type: LicenseClaimPersonDto,
    nullable: true,
    description: "Compte qui détient la licence (HELD seulement)",
  })
  holder!: LicenseClaimPersonDto | null;
}

export class AdminLicenseClaimDetailDto extends AdminLicenseClaimListItemDto {
  @ApiProperty({
    description:
      "Vrai si l'attestation peut être ouverte (effacée après décision)",
  })
  hasDocument!: boolean;
  @ApiProperty({ type: LicenseClaimTargetDto, nullable: true })
  licence!: LicenseClaimTargetDto | null;
}
