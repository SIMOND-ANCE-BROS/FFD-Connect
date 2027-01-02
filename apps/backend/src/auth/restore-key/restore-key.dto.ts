import { ApiProperty } from "@nestjs/swagger";
import { IsNotEmpty, IsString, MaxLength } from "class-validator";

/** Far above a real answer (about 1 KB): only bounds what gets parsed. */
const RESPONSE_MAX_LENGTH = 8192;

export class RestoreKeySessionDto {
  @ApiProperty({
    description:
      "Réponse WebAuthn du téléphone, telle que rendue par Credential Manager (JSON sous forme de texte)",
    type: String,
    maxLength: RESPONSE_MAX_LENGTH,
  })
  @IsString()
  @IsNotEmpty()
  @MaxLength(RESPONSE_MAX_LENGTH)
  response!: string;
}

export class RegisterRestoreKeyDto extends RestoreKeySessionDto {
  @ApiProperty({
    description:
      "Refresh token de la session en cours : la clé ne vit pas plus longtemps que cette session",
    type: String,
  })
  @IsString()
  @IsNotEmpty()
  refresh_token!: string;
}

export class RestoreKeyOptionsDto {
  @ApiProperty({
    description:
      "Options WebAuthn à transmettre telles quelles à Credential Manager (JSON sous forme de texte)",
    type: String,
  })
  options!: string;
}

export class RestoreKeyDoneDto {
  @ApiProperty({ example: true })
  success!: boolean;
}
