import { ApiProperty, ApiPropertyOptional } from "@nestjs/swagger";
import { Transform } from "class-transformer";
import {
  IsNotEmpty,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
  MinLength,
} from "class-validator";

export class ConnectHelloAssoDto {
  @ApiProperty({
    description: "Client ID de l'application HelloAsso du club",
    example: "your-client-id",
  })
  @IsString()
  @IsNotEmpty()
  @MinLength(1)
  clientId!: string;

  @ApiProperty({
    description: "Client Secret de l'application HelloAsso du club",
    maxLength: 255,
    example: "your-client-secret",
  })
  @IsString()
  @IsNotEmpty()
  @MinLength(1)
  @MaxLength(255)
  clientSecret!: string;

  /**
   * Read from HelloAsso since #1582. Still sent by the apps already
   * installed, and by the others when HelloAsso does not tell.
   */
  @ApiPropertyOptional({
    description:
      "Slug de l'organisation HelloAsso (visible dans l'URL du compte). Inutile en général : il est lu auprès de HelloAsso (#1582)",
    example: "mon-club-danse",
    maxLength: 255,
    pattern: "^[a-z0-9-]+$",
  })
  @Transform(({ value }: { value: unknown }) =>
    typeof value === "string" ? value.trim().toLowerCase() : value,
  )
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  @MinLength(1)
  @MaxLength(255)
  // HelloAsso slugs are lower-case letters, digits and dashes (#404): never
  // `.`/`/`, which would alter the API path built from it.
  @Matches(/^[a-z0-9-]+$/, {
    message:
      "Le nom de l'association ne contient que des lettres sans accent, des chiffres et des tirets, comme dans l'adresse de votre page HelloAsso.",
  })
  organizationSlug?: string;
}

/** Answer to `PUT /clubs/me/helloasso`, without any credential. */
export class ConnectHelloAssoResultDto {
  @ApiProperty() clubName!: string;

  @ApiProperty() helloAssoConnected!: true;

  @ApiProperty({ description: "Association HelloAsso reliée" })
  organizationSlug!: string;

  @ApiProperty({
    type: String,
    nullable: true,
    description:
      "Adresse de notification que le club doit inscrire lui-même dans HelloAsso ; null quand c'est déjà fait (#1582)",
  })
  notificationUrlToRegister!: string | null;
}
