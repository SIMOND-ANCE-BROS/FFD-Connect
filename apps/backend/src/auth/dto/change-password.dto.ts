import { ApiProperty, ApiPropertyOptional } from "@nestjs/swagger";
import { IsNotEmpty, IsOptional, IsString, MinLength } from "class-validator";

/**
 * DTO pour le changement de mot de passe (utilisateur authentifié)
 */
export class ChangePasswordDto {
  @ApiProperty({
    description: "Mot de passe actuel",
    example: "CurrentPassword123!",
  })
  @IsString()
  @IsNotEmpty()
  currentPassword!: string;

  @ApiProperty({
    description: "Nouveau mot de passe",
    example: "NewSecurePassword123!",
    minLength: 8,
  })
  @IsString()
  @IsNotEmpty()
  @MinLength(8)
  newPassword!: string;

  @ApiPropertyOptional({
    description:
      "Refresh token de la session qui fait le changement : elle seule reste ouverte. Absent (ancienne app) : toutes les sessions se ferment.",
  })
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  refresh_token?: string;
}
