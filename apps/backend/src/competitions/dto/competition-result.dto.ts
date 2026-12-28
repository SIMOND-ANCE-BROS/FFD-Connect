import { ApiProperty } from "@nestjs/swagger";
import { EventKind, EventType } from "@prisma/client";

/** Épreuve d'un résultat publié (sous-ensemble de l'épreuve). */
export class CompetitionResultEventDto {
  @ApiProperty({ example: "550e8400-e29b-41d4-a716-446655440000" })
  id!: string;

  @ApiProperty({ example: "Latines" })
  category!: string;

  @ApiProperty({ example: "Adultes" })
  ageGroup!: string;

  @ApiProperty({
    type: [String],
    description: "Classes d'âge réunies d'un open, vide sinon",
    example: [],
  })
  ageGroups!: string[];

  @ApiProperty({
    type: String,
    nullable: true,
    description: "Niveau d'une classificatrice",
    example: "Avancé",
  })
  level!: string | null;

  @ApiProperty({ enum: EventType, example: "COUPLE" })
  eventType!: EventType;

  @ApiProperty({
    enum: [...Object.values(EventKind), null],
    nullable: true,
    example: "CLASSIFICATRICE",
  })
  eventKind!: EventKind | null;
}

/**
 * Ligne de résultat publiée (forme publique commune à l'endpoint REST et au
 * canal temps réel `result_published`). Ne porte jamais l'identifiant du
 * compte du couple (#413, #429) : le classement officiel se lit avec
 * `details.participant`, publié par l'organisateur.
 */
export class PublicResultDto {
  @ApiProperty({ example: "550e8400-e29b-41d4-a716-446655440000" })
  id!: string;

  @ApiProperty({ example: "550e8400-e29b-41d4-a716-446655440001" })
  eventId!: string;

  @ApiProperty({ example: "Finale" })
  round!: string;

  @ApiProperty({ example: 1 })
  ranking!: number;

  @ApiProperty({
    type: "object",
    additionalProperties: true,
    description:
      "Détails publiés du classement (liste blanche) : participant / name (nom du couple), club, bib (dossard), status (QUALIFIED / ELIMINATED), marks, totalParticipants. Toujours un objet.",
    example: { participant: "Martin / Durand", status: "QUALIFIED", marks: 5 },
  })
  details!: Record<string, unknown>;
}

/** Ligne de `GET /competitions/:id/results` (endpoint public). */
export class CompetitionResultDto extends PublicResultDto {
  @ApiProperty({ type: CompetitionResultEventDto })
  event!: CompetitionResultEventDto;
}
