import { DANCE_CAPABILITIES, type DanceCapability } from "@ffd-connect/shared";
import { ApiProperty } from "@nestjs/swagger";
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsString,
  MaxLength,
} from "class-validator";
import { CLUB_DISCIPLINES_MAX } from "../club-disciplines";

/** A discipline offered by a club (#1025). */
export class ClubDisciplineDto {
  @ApiProperty({ example: "LATIN", description: "Code stable" })
  code!: string;

  @ApiProperty({ example: "Danses latines", description: "Libellé français" })
  label!: string;

  @ApiProperty({
    example: "LATINES_STANDARDS",
    description: "Code du domaine (famille de danses)",
  })
  domainCode!: string;
}

/** Disciplines of a club and the capabilities they bring (ADR-0026, #1025). */
export class ClubDisciplinesDto {
  @ApiProperty({
    type: [ClubDisciplineDto],
    description:
      "Disciplines du club, dans l'ordre du référentiel. Vide seulement quand l'utilisateur n'a pas de club.",
  })
  disciplines!: ClubDisciplineDto[];

  @ApiProperty({
    enum: [...DANCE_CAPABILITIES],
    enumName: "DanceCapability",
    isArray: true,
    // Same text as the catalog: both share the DanceCapability schema.
    description:
      "Fonctionnalités utilisées par le domaine. Une capacité inconnue de cette version du serveur n'est pas servie.",
  })
  capabilities!: DanceCapability[];

  @ApiProperty({
    description:
      "false quand le club n'a rien choisi : les disciplines servies sont alors celles de la danse sportive, par défaut",
  })
  declared!: boolean;
}

export class SetClubDisciplinesDto {
  @ApiProperty({
    type: [String],
    example: ["LATIN", "STANDARD"],
    minItems: 1,
    maxItems: CLUB_DISCIPLINES_MAX,
    description:
      "Codes des disciplines du club (référentiel `GET /disciplines`) ; remplace la liste actuelle",
  })
  @IsArray()
  @ArrayMinSize(1, { message: "Choisissez au moins une discipline." })
  @ArrayMaxSize(CLUB_DISCIPLINES_MAX)
  @IsString({ each: true })
  @MaxLength(64, { each: true })
  disciplineCodes!: string[];
}
