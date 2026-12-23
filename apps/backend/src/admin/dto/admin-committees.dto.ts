import { ApiProperty, ApiPropertyOptional } from "@nestjs/swagger";
import { Transform } from "class-transformer";
import {
  ArrayMaxSize,
  ArrayUnique,
  IsArray,
  IsOptional,
  IsString,
  IsUUID,
  Length,
  ValidateIf,
} from "class-validator";

const NAME_MAX = 120;
/** Clubs of one read or one write; the federation has a few hundred. */
export const COMMITTEE_CLUBS_MAX = 1000;

const trim = ({ value }: { value: unknown }) =>
  typeof value === "string" ? value.trim() : value;

export class AdminCommitteeDto {
  @ApiProperty({ format: "uuid" })
  id!: string;

  @ApiProperty({ example: "Comité régional Bretagne" })
  name!: string;

  @ApiProperty({
    type: String,
    format: "uuid",
    nullable: true,
    description:
      "Comité régional de rattachement ; null : c'est un comité régional",
  })
  parentId!: string | null;

  @ApiProperty({ description: "Clubs rattachés directement à ce comité" })
  clubCount!: number;

  @ApiProperty({ description: "Compétitions que ce comité organise" })
  competitionCount!: number;
}

export class AdminCommitteesDto {
  @ApiProperty({ type: [AdminCommitteeDto], description: "Triés par nom" })
  committees!: AdminCommitteeDto[];

  @ApiProperty({ description: "Clubs rattachés à aucun comité" })
  unattachedClubCount!: number;
}

export class AdminCommitteeClubDto {
  @ApiProperty({ format: "uuid" })
  id!: string;

  @ApiProperty()
  name!: string;

  @ApiProperty({ type: String, format: "uuid", nullable: true })
  committeeId!: string | null;
}

/** Organising committee of a competition; the answer and the body of the PUT. */
export class CompetitionCommitteeDto {
  @ApiProperty({
    type: String,
    format: "uuid",
    nullable: true,
    description: "Comité organisateur ; null : aucun",
  })
  @ValidateIf((_, value) => value !== null)
  @IsUUID()
  committeeId!: string | null;
}

export class CreateCommitteeDto {
  @ApiProperty({ minLength: 2, maxLength: NAME_MAX })
  @Transform(trim)
  @IsString()
  @Length(2, NAME_MAX)
  name!: string;

  @ApiPropertyOptional({
    type: String,
    format: "uuid",
    nullable: true,
    description: "Comité régional ; absent ou null : crée un comité régional",
  })
  @IsOptional()
  @IsUUID()
  parentId?: string | null;
}

export class UpdateCommitteeDto {
  @ApiPropertyOptional({ minLength: 2, maxLength: NAME_MAX })
  // An explicit null is refused, an absent key is unchanged.
  @ValidateIf((_, value) => value !== undefined)
  @Transform(trim)
  @IsString()
  @Length(2, NAME_MAX)
  name?: string;

  @ApiPropertyOptional({
    type: String,
    format: "uuid",
    nullable: true,
    description: "null en fait un comité régional ; absent : inchangé",
  })
  @IsOptional()
  @IsUUID()
  parentId?: string | null;
}

export class SetCommitteeClubsDto {
  @ApiProperty({
    type: [String],
    format: "uuid",
    maxItems: COMMITTEE_CLUBS_MAX,
    description:
      "Tous les clubs du comité : un club absent est détaché, un club d'un autre comité est déplacé",
  })
  @IsArray()
  @ArrayMaxSize(COMMITTEE_CLUBS_MAX)
  @ArrayUnique()
  @IsUUID(undefined, { each: true })
  clubIds!: string[];
}
