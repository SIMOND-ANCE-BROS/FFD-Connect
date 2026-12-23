import { DANCE_CAPABILITIES, type DanceCapability } from "@ffd-connect/shared";
import { ApiProperty, ApiPropertyOptional } from "@nestjs/swagger";
import { Transform } from "class-transformer";
import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsIn,
  IsInt,
  IsString,
  IsUUID,
  Length,
  Min,
  ValidateIf,
} from "class-validator";

const LABEL_MAX = 80;
const ALIASES_MAX = 50;

const trim = ({ value }: { value: unknown }) =>
  typeof value === "string" ? value.trim() : value;

/** Absent is allowed; an explicit null is not (`IsOptional` accepts both). */
const IfPresent = () => ValidateIf((_, value) => value !== undefined);

/** A discipline as managed from the back-office, inactive ones included. */
export class AdminDisciplineDto {
  @ApiProperty({ format: "uuid" })
  id!: string;

  @ApiProperty({ example: "LATIN", description: "Code stable, non modifiable" })
  code!: string;

  @ApiProperty({ example: "Danses latines", description: "Libellé français" })
  label!: string;

  @ApiProperty({
    description: "false : la discipline n'est plus proposée, mais reste liée",
  })
  active!: boolean;

  @ApiProperty({
    type: [String],
    example: ["latin", "latines"],
    description: "Saisies reconnues, normalisées",
  })
  aliases!: string[];

  @ApiProperty({ description: "Nombre de clubs qui la proposent" })
  clubCount!: number;

  @ApiProperty({ description: "Nombre de danseurs qui la pratiquent" })
  userCount!: number;
}

/** A dance domain and all its disciplines, in display order. */
export class AdminDanceDomainDto {
  @ApiProperty({ format: "uuid" })
  id!: string;

  @ApiProperty({ example: "LATINES_STANDARDS", description: "Code stable" })
  code!: string;

  @ApiProperty({ example: "Latines & standards" })
  label!: string;

  @ApiProperty({
    enum: [...DANCE_CAPABILITIES],
    enumName: "DanceCapability",
    isArray: true,
    // Same text as the catalog: both share the DanceCapability schema.
    description:
      "Fonctionnalités utilisées par le domaine. Une capacité inconnue de cette version du serveur n'est pas servie.",
  })
  capabilities!: DanceCapability[];

  @ApiProperty({ type: [AdminDisciplineDto] })
  disciplines!: AdminDisciplineDto[];
}

export class AdminDisciplineCatalogDto {
  @ApiProperty({ type: [AdminDanceDomainDto] })
  domains!: AdminDanceDomainDto[];
}

export class CreateDanceDomainDto {
  @ApiProperty({ minLength: 2, maxLength: LABEL_MAX })
  @Transform(trim)
  @IsString()
  @Length(2, LABEL_MAX)
  label!: string;

  @ApiProperty({
    enum: [...DANCE_CAPABILITIES],
    enumName: "DanceCapability",
    isArray: true,
  })
  @IsArray()
  @IsIn(DANCE_CAPABILITIES, { each: true })
  capabilities!: DanceCapability[];
}

export class UpdateDanceDomainDto {
  @ApiPropertyOptional({ minLength: 2, maxLength: LABEL_MAX })
  @Transform(trim)
  @IfPresent()
  @IsString()
  @Length(2, LABEL_MAX)
  label?: string;

  @ApiPropertyOptional({
    enum: [...DANCE_CAPABILITIES],
    enumName: "DanceCapability",
    isArray: true,
  })
  @IfPresent()
  @IsArray()
  @IsIn(DANCE_CAPABILITIES, { each: true })
  capabilities?: DanceCapability[];

  @ApiPropertyOptional({
    minimum: 1,
    description: "Rang d'affichage voulu (1 = premier)",
  })
  @IfPresent()
  @IsInt()
  @Min(1)
  position?: number;
}

export class CreateDisciplineDto {
  @ApiProperty({ format: "uuid", description: "Domaine de la discipline" })
  @IsUUID()
  domainId!: string;

  @ApiProperty({ minLength: 2, maxLength: LABEL_MAX })
  @Transform(trim)
  @IsString()
  @Length(2, LABEL_MAX)
  label!: string;

  @ApiProperty({
    type: [String],
    maxItems: ALIASES_MAX,
    description:
      "Autres saisies reconnues ; normalisées par le serveur, qui ajoute le libellé",
  })
  @IsArray()
  @ArrayMaxSize(ALIASES_MAX)
  @IsString({ each: true })
  @Length(1, LABEL_MAX, { each: true })
  aliases!: string[];
}

export class UpdateDisciplineDto {
  @ApiPropertyOptional({ minLength: 2, maxLength: LABEL_MAX })
  @Transform(trim)
  @IfPresent()
  @IsString()
  @Length(2, LABEL_MAX)
  label?: string;

  @ApiPropertyOptional({
    description: "false retire la discipline des choix proposés",
  })
  @IfPresent()
  @IsBoolean()
  active?: boolean;

  @ApiPropertyOptional({ type: [String], maxItems: ALIASES_MAX })
  @IfPresent()
  @IsArray()
  @ArrayMaxSize(ALIASES_MAX)
  @IsString({ each: true })
  @Length(1, LABEL_MAX, { each: true })
  aliases?: string[];

  @ApiPropertyOptional({
    minimum: 1,
    description: "Rang d'affichage voulu dans son domaine (1 = premier)",
  })
  @IfPresent()
  @IsInt()
  @Min(1)
  position?: number;
}
