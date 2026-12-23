import { DANCE_CAPABILITIES, type DanceCapability } from "@ffd-connect/shared";
import { ApiProperty } from "@nestjs/swagger";

/** A dance of the music player and its tempo rules (#1028). */
export class DanceCatalogItemDto {
  @ApiProperty({ example: "VALSE_LENTE", description: "Code stable" })
  code!: string;

  @ApiProperty({
    example: "Valse Lente",
    description: "Libellé français, aussi enregistré comme style d'un morceau",
  })
  label!: string;

  @ApiProperty({ example: 78, description: "BPM minimum attendu" })
  bpmMin!: number;

  @ApiProperty({ example: 98, description: "BPM maximum attendu" })
  bpmMax!: number;

  @ApiProperty({
    example: 3,
    description: "Temps par mesure : MPM = BPM / temps par mesure",
  })
  beatsPerMeasure!: number;

  @ApiProperty({
    type: [String],
    example: ["valselente", "slowwaltz"],
    description:
      "Mots reconnus n'importe où dans le style d'un morceau, normalisés",
  })
  keywords!: string[];

  @ApiProperty({
    type: [String],
    example: ["valse", "waltz"],
    description: "Styles reconnus seulement en entier, normalisés",
  })
  aliases!: string[];
}

/** A discipline (style) of a dance domain (#1022, ADR-0026). */
export class DisciplineCatalogItemDto {
  @ApiProperty({
    example: "LATIN",
    description:
      "Code stable de la discipline, clé utilisée par le code et les API",
  })
  code!: string;

  @ApiProperty({
    example: "Danses latines",
    description: "Libellé français, pour l'affichage seulement",
  })
  label!: string;

  @ApiProperty({
    type: [String],
    example: ["latin", "latins", "latine", "latines"],
    description:
      "Saisies libres et imports reconnus pour cette discipline, normalisés : minuscules, sans accents ni caractère non alphanumérique (« 10 danses » → « 10danses »)",
  })
  aliases!: string[];

  @ApiProperty({
    type: [DanceCatalogItemDto],
    description: "Danses du lecteur de musique, dans l'ordre d'affichage",
  })
  dances!: DanceCatalogItemDto[];
}

/** A dance domain (= a federation family of dances) and its disciplines. */
export class DanceDomainCatalogItemDto {
  @ApiProperty({
    example: "LATINES_STANDARDS",
    description: "Code stable du domaine (famille de danses)",
  })
  code!: string;

  @ApiProperty({
    example: "Latines & standards",
    description: "Libellé français, pour l'affichage seulement",
  })
  label!: string;

  @ApiProperty({
    enum: [...DANCE_CAPABILITIES],
    enumName: "DanceCapability",
    isArray: true,
    example: ["COUPLE", "PASSPORT"],
    description:
      "Fonctionnalités utilisées par le domaine. Une capacité inconnue de cette version du serveur n'est pas servie.",
  })
  capabilities!: DanceCapability[];

  @ApiProperty({
    type: [DisciplineCatalogItemDto],
    description: "Disciplines actives du domaine, dans l'ordre d'affichage",
  })
  disciplines!: DisciplineCatalogItemDto[];
}

/** Public catalog served by GET /disciplines. */
export class DisciplineCatalogDto {
  @ApiProperty({
    type: [DanceDomainCatalogItemDto],
    description:
      "Domaines de danse dans l'ordre d'affichage, même ceux sans discipline active",
  })
  domains!: DanceDomainCatalogItemDto[];
}
