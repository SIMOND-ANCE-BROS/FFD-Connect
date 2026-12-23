import { ApiProperty, ApiPropertyOptional } from "@nestjs/swagger";
import { Transform } from "class-transformer";
import { IsOptional, IsString, IsUUID, Length } from "class-validator";

/** Beyond this, iOS and Android cut the title of a push. */
export const ANNOUNCEMENT_TITLE_MAX = 65;
export const ANNOUNCEMENT_BODY_MAX = 500;

const trim = ({ value }: { value: unknown }) =>
  typeof value === "string" ? value.trim() : value;

/** Who receives an announcement. Nothing set: every account; several: AND. */
export class AnnouncementAudienceDto {
  @ApiPropertyOptional({
    example: "LATIN",
    description: "Danseurs qui pratiquent cette discipline (code du catalogue)",
  })
  @IsOptional()
  @IsString()
  @Length(1, 80)
  disciplineCode?: string;

  @ApiPropertyOptional({ format: "uuid", description: "Comptes de ce club" })
  @IsOptional()
  @IsUUID()
  clubId?: string;

  @ApiPropertyOptional({
    format: "uuid",
    description:
      "Comptes des clubs de ce comité ; un comité régional comprend ses comités départementaux",
  })
  @IsOptional()
  @IsUUID()
  committeeId?: string;
}

export class AnnouncementAudienceCountDto {
  @ApiProperty({ description: "Nombre de comptes qui recevront l'annonce" })
  recipientCount!: number;
}

export class SendAnnouncementDto extends AnnouncementAudienceDto {
  @ApiProperty({
    format: "uuid",
    description: "Choisi par l'appelant : le même envoi répété est refusé",
  })
  @IsUUID()
  id!: string;

  @ApiProperty({ minLength: 1, maxLength: ANNOUNCEMENT_TITLE_MAX })
  @Transform(trim)
  @IsString()
  @Length(1, ANNOUNCEMENT_TITLE_MAX)
  title!: string;

  @ApiProperty({ minLength: 1, maxLength: ANNOUNCEMENT_BODY_MAX })
  @Transform(trim)
  @IsString()
  @Length(1, ANNOUNCEMENT_BODY_MAX)
  body!: string;

  @ApiPropertyOptional({
    format: "uuid",
    description: "Compétition ouverte au toucher de la notification",
  })
  @IsOptional()
  @IsUUID()
  competitionId?: string;
}

/** An announcement of the history. */
export class AnnouncementDto {
  @ApiProperty({ format: "uuid" }) id!: string;
  @ApiProperty() title!: string;
  @ApiProperty() body!: string;
  @ApiProperty({ type: String, nullable: true })
  disciplineLabel!: string | null;
  @ApiProperty({ type: String, nullable: true }) clubName!: string | null;
  @ApiProperty({ type: String, nullable: true }) committeeName!: string | null;
  @ApiProperty({ type: String, nullable: true })
  competitionTitle!: string | null;
  @ApiProperty({ description: "Comptes destinataires" })
  recipientCount!: number;
  @ApiProperty({
    type: Number,
    nullable: true,
    description: "Appareils atteints par la push ; null : envoi non terminé",
  })
  pushCount!: number | null;
  @ApiProperty({
    type: String,
    nullable: true,
    description: "Administrateur ; null si son compte a été supprimé",
  })
  sentByName!: string | null;
  @ApiProperty({ type: Date }) createdAt!: Date;
}

export class AnnouncementsMetaDto {
  @ApiProperty() total!: number;
  @ApiProperty() skip!: number;
  @ApiProperty() take!: number;
  @ApiProperty() hasMore!: boolean;
}

export class AnnouncementsPageDto {
  @ApiProperty({ type: [AnnouncementDto] }) data!: AnnouncementDto[];
  @ApiProperty({ type: AnnouncementsMetaDto }) meta!: AnnouncementsMetaDto;
}
