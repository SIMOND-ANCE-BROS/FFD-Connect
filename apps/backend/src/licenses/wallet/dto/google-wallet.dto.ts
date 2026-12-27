import { ApiProperty } from "@nestjs/swagger";

/** Response of `POST /licenses/my/wallet/google`. */
export class GoogleWalletPassLinkDto {
  @ApiProperty({
    description:
      "Lien Google à ouvrir sur le téléphone pour ajouter le pass à Google Wallet.",
    example: "https://pay.google.com/gp/v/save/eyJhbGciOiJSUzI1NiJ9…",
  })
  url!: string;
}
