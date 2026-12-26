import { ApiProperty } from "@nestjs/swagger";
import { IsNotEmpty, IsString } from "class-validator";

/** Volunteer link asking for the entrance list of its competition. */
export class VolunteerCheckInListDto {
  @ApiProperty({ description: "Jeton d'accès bénévole" })
  @IsString()
  @IsNotEmpty()
  token!: string;

  @ApiProperty({ description: "ID de la compétition" })
  @IsString()
  @IsNotEmpty()
  competitionId!: string;
}

/**
 * Who may enter, for a scanner without network. Licence ids only, already
 * carried by the entry QR: no name, number or event.
 */
export class CheckInListDto {
  @ApiProperty({
    type: [String],
    description: "Licences avec au moins une inscription confirmée et payée",
  })
  paid!: string[];

  @ApiProperty({
    type: [String],
    description: "Licences inscrites dont aucun droit n'est payé",
  })
  unpaid!: string[];

  @ApiProperty({ type: String, format: "date-time" })
  generatedAt!: Date;

  @ApiProperty({
    type: String,
    format: "date-time",
    description:
      "Fin de la compétition (Europe/Paris) : le scanner supprime alors la liste",
  })
  expiresAt!: Date;
}
