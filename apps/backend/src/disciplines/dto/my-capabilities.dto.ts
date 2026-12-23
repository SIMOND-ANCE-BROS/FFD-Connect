import { DANCE_CAPABILITIES, type DanceCapability } from "@ffd-connect/shared";
import { ApiProperty } from "@nestjs/swagger";

/** What the app shows to the connected user (ADR-0026, #1026). */
export class MyCapabilitiesDto {
  @ApiProperty({
    enum: [...DANCE_CAPABILITIES],
    enumName: "DanceCapability",
    isArray: true,
    // Same text as the catalog: both share the DanceCapability schema.
    description:
      "Fonctionnalités utilisées par le domaine. Une capacité inconnue de cette version du serveur n'est pas servie.",
  })
  capabilities!: DanceCapability[];
}
