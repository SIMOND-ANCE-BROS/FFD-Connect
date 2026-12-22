import { ApiProperty, ApiPropertyOptional } from "@nestjs/swagger";
import { Transform } from "class-transformer";
import {
  IsBoolean,
  IsString,
  Matches,
  MaxLength,
  MinLength,
} from "class-validator";
import { PartnerRequestStatus, PartnershipStatus } from "@prisma/client";
import {
  LICENSE_NUMBER_MAX_LENGTH,
  LICENSE_NUMBER_PATTERN,
} from "../../licenses/license-number.util";

const trim = ({ value }: { value: unknown }) =>
  typeof value === "string" ? value.trim() : value;

/** Couple request (#875): the partner is designated by their exact licence number. */
export class CreatePartnerRequestDto {
  @ApiProperty({
    description: "Numéro de licence exact du partenaire souhaité",
    maxLength: LICENSE_NUMBER_MAX_LENGTH,
    example: "FFD-123456",
  })
  @Transform(trim)
  @IsString()
  @MinLength(1)
  @MaxLength(LICENSE_NUMBER_MAX_LENGTH)
  @Matches(LICENSE_NUMBER_PATTERN, {
    message: "Le numéro de licence contient des caractères non autorisés",
  })
  licenseNumber!: string;
}

export class RespondPartnerRequestDto {
  @ApiProperty({
    description: "true = accepter la demande, false = la refuser",
  })
  @IsBoolean()
  accepted!: boolean;
}

export class ValidatePartnerRequestDto {
  @ApiProperty({
    description: "true = valider (le couple est créé), false = refuser",
  })
  @IsBoolean()
  accepted!: boolean;
}

/**
 * A couple request as seen by its requester right after creating it: the
 * same shape whether the number designates an account or not (#875).
 */
export class PartnerRequestCreatedDto {
  @ApiProperty() id!: string;

  @ApiProperty({ description: "Numéro de licence tel que saisi" })
  partnerLicenseNumber!: string;

  @ApiProperty({ enum: PartnerRequestStatus, enumName: "PartnerRequestStatus" })
  status!: PartnerRequestStatus;

  @ApiProperty({ type: String, format: "date-time" })
  createdAt!: Date;
}

export class PartnerRequestPersonDto {
  @ApiProperty() firstName!: string;
  @ApiProperty() lastName!: string;
}

export class PartnerRequestSentDto extends PartnerRequestCreatedDto {
  @ApiPropertyOptional({
    type: PartnerRequestPersonDto,
    nullable: true,
    description:
      "Nom du partenaire, seulement une fois qu'il a accepté la demande (null sinon)",
  })
  partner!: PartnerRequestPersonDto | null;
}

export class PartnerRequestReceivedDto {
  @ApiProperty() id!: string;

  @ApiProperty({ enum: PartnerRequestStatus, enumName: "PartnerRequestStatus" })
  status!: PartnerRequestStatus;

  @ApiProperty({ type: String, format: "date-time" })
  createdAt!: Date;

  @ApiProperty({ type: PartnerRequestPersonDto })
  requester!: PartnerRequestPersonDto;

  @ApiProperty({ description: "Club du demandeur" })
  requesterClubName!: string;
}

export class MyPartnerRequestsDto {
  @ApiProperty({ type: [PartnerRequestSentDto] })
  sent!: PartnerRequestSentDto[];

  @ApiProperty({
    type: [PartnerRequestReceivedDto],
    description: "Demandes reçues qui attendent ma réponse",
  })
  received!: PartnerRequestReceivedDto[];
}

/** Result of a dancer's or a club's action on a couple request. */
export class PartnerRequestStatusDto {
  @ApiProperty() id!: string;

  @ApiProperty({ enum: PartnerRequestStatus, enumName: "PartnerRequestStatus" })
  status!: PartnerRequestStatus;
}

export class PartnerRequestValidatedDto extends PartnerRequestStatusDto {
  @ApiProperty({
    type: String,
    nullable: true,
    description: "Couple créé (validation acceptée), sinon null",
  })
  partnershipId!: string | null;

  @ApiProperty({
    enum: PartnershipStatus,
    enumName: "PartnershipStatus",
    nullable: true,
    description:
      "Statut du couple créé : ACTIVE, ou PENDING_SECOND_CLUB si le partenaire est d'un autre club",
  })
  partnershipStatus!: PartnershipStatus | null;
}

export class PartnerRequestDancerDto {
  @ApiProperty() id!: string;
  @ApiProperty() firstName!: string;
  @ApiProperty() lastName!: string;

  @ApiProperty({ type: String, nullable: true })
  clubName!: string | null;
}

export class ClubPartnerRequestDto {
  @ApiProperty() id!: string;

  @ApiProperty({ type: String, format: "date-time" })
  createdAt!: Date;

  @ApiProperty({
    type: String,
    format: "date-time",
    nullable: true,
    description: "Date d'acceptation par le partenaire",
  })
  partnerRespondedAt!: Date | null;

  @ApiProperty({ type: PartnerRequestDancerDto })
  requester!: PartnerRequestDancerDto;

  @ApiProperty({ type: PartnerRequestDancerDto })
  partner!: PartnerRequestDancerDto;

  @ApiProperty({
    description: "true si le partenaire est licencié dans un autre club",
  })
  interClub!: boolean;

  @ApiProperty({ type: String, nullable: true })
  coupleAgeGroup!: string | null;

  @ApiProperty({ type: String, nullable: true })
  suggestedLevelLatin!: string | null;

  @ApiProperty({ type: String, nullable: true })
  suggestedLevelStandard!: string | null;

  @ApiProperty({ type: [String] })
  suggestedCategories!: string[];
}
