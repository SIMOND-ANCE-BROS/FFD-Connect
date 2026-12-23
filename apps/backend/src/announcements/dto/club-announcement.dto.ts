import { ApiProperty } from "@nestjs/swagger";
import { Transform } from "class-transformer";
import { IsString, IsUUID, Length } from "class-validator";
import { AdminPageMetaDto } from "../../admin/dto/admin-audit.dto";

export const CLUB_ANNOUNCEMENT_TITLE_MAX = 65;
export const CLUB_ANNOUNCEMENT_BODY_MAX = 500;

const trim = ({ value }: { value: unknown }) =>
  typeof value === "string" ? value.trim() : value;

export class SendClubAnnouncementDto {
  @ApiProperty({
    format: "uuid",
    description: "Choisi par l'appelant : le même envoi répété est refusé",
  })
  @IsUUID()
  id!: string;

  @ApiProperty({ minLength: 1, maxLength: CLUB_ANNOUNCEMENT_TITLE_MAX })
  @Transform(trim)
  @IsString()
  @Length(1, CLUB_ANNOUNCEMENT_TITLE_MAX)
  title!: string;

  @ApiProperty({ minLength: 1, maxLength: CLUB_ANNOUNCEMENT_BODY_MAX })
  @Transform(trim)
  @IsString()
  @Length(1, CLUB_ANNOUNCEMENT_BODY_MAX)
  body!: string;
}

export class ClubAnnouncementDto {
  @ApiProperty({ format: "uuid" }) id!: string;
  @ApiProperty() title!: string;
  @ApiProperty() body!: string;
  @ApiProperty({ description: "Membres destinataires" })
  recipientCount!: number;
  @ApiProperty({
    type: String,
    nullable: true,
    description: "Compte club à l'origine de l'envoi ; null s'il est supprimé",
  })
  sentByName!: string | null;
  @ApiProperty({ type: Date }) createdAt!: Date;
}

export class ClubAnnouncementsPageDto {
  @ApiProperty({ type: [ClubAnnouncementDto] }) data!: ClubAnnouncementDto[];
  @ApiProperty({ type: AdminPageMetaDto }) meta!: AdminPageMetaDto;
  @ApiProperty({ description: "Membres qui recevraient une annonce" })
  memberCount!: number;
  @ApiProperty({ description: "Annonces encore possibles sur 24 heures" })
  remainingToday!: number;
}
