import { ApiProperty } from "@nestjs/swagger";

export class WorkshopDto {
  @ApiProperty()
  id!: string;

  @ApiProperty({ example: "Stage de danses latines" })
  title!: string;

  @ApiProperty({ type: String, format: "date-time" })
  startsAt!: Date;

  @ApiProperty({
    type: String,
    format: "date-time",
    nullable: true,
    description: "Null : stage d'un seul jour",
  })
  endsAt!: Date | null;

  @ApiProperty({ type: String, nullable: true, example: "Lyon" })
  city!: string | null;

  @ApiProperty({ type: String, nullable: true })
  organizer!: string | null;

  @ApiProperty({
    type: String,
    nullable: true,
    description: "Page de l'organisateur",
  })
  url!: string | null;
}
