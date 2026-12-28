import { ApiProperty } from "@nestjs/swagger";
import { Transform } from "class-transformer";
import { IsString, MaxLength, MinLength } from "class-validator";

/** Shortest search accepted by GET /admin/search. */
export const ADMIN_SEARCH_MIN_LENGTH = 2;

export class AdminSearchQueryDto {
  @ApiProperty({
    description:
      "Nom, prénom, email ou numéro de licence d'une personne, nom d'un club, titre ou ville d'une compétition",
    minLength: ADMIN_SEARCH_MIN_LENGTH,
    maxLength: 100,
  })
  @Transform(({ value }: { value: unknown }) =>
    typeof value === "string" ? value.trim() : value,
  )
  @IsString()
  @MinLength(ADMIN_SEARCH_MIN_LENGTH)
  @MaxLength(100)
  q!: string;
}

export class AdminSearchUserDto {
  @ApiProperty() id!: string;
  @ApiProperty() firstName!: string;
  @ApiProperty() lastName!: string;
  @ApiProperty() email!: string;
  @ApiProperty({ type: String, nullable: true }) clubName!: string | null;
  @ApiProperty({ type: String, nullable: true }) licenseNumber!: string | null;
  @ApiProperty() disabled!: boolean;
}

export class AdminSearchClubDto {
  @ApiProperty() id!: string;
  @ApiProperty() name!: string;
  @ApiProperty() disabled!: boolean;
}

export class AdminSearchCompetitionDto {
  @ApiProperty() id!: string;
  @ApiProperty() title!: string;
  @ApiProperty({ type: Date }) date!: Date;
  @ApiProperty({ type: Date, nullable: true }) endDate!: Date | null;
  @ApiProperty({ type: String, nullable: true }) city!: string | null;
}

/** First matches of each kind, never the whole list. */
export class AdminSearchResultDto {
  @ApiProperty({ type: [AdminSearchUserDto] }) users!: AdminSearchUserDto[];
  @ApiProperty({ type: [AdminSearchClubDto] }) clubs!: AdminSearchClubDto[];
  @ApiProperty({ type: [AdminSearchCompetitionDto] })
  competitions!: AdminSearchCompetitionDto[];
}
