import { Controller, Post, Request as Req, UseGuards } from "@nestjs/common";
import {
  ApiBearerAuth,
  ApiOperation,
  ApiResponse,
  ApiTags,
} from "@nestjs/swagger";
import { Throttle } from "@nestjs/throttler";
import type { Request as ExpressRequest } from "express";
import { JwtAuthGuard } from "../../auth/jwt-auth.guard";
import { NoImpersonationGuard } from "../../auth/no-impersonation.guard";
import { StoreReviewPassthrough } from "../../auth/store-review/store-review.decorator";
import { ThrottlerUserGuard } from "../../common/guards/throttler-user.guard";
import { GoogleWalletPassLinkDto } from "./dto/google-wallet.dto";
import { GoogleWalletPassService } from "./google-wallet-pass.service";

interface RequestWithUser extends ExpressRequest {
  user: { userId: string };
}

/** Google Wallet license pass (#165). */
@ApiTags("licenses")
@Controller("licenses")
export class GoogleWalletController {
  constructor(private readonly walletPassService: GoogleWalletPassService) {}

  @StoreReviewPassthrough()
  @Post("my/wallet/google")
  // The pass carries the static signed QR, valid until the licence expires:
  // never handed out during a support access (#759).
  @UseGuards(JwtAuthGuard, NoImpersonationGuard, ThrottlerUserGuard)
  @Throttle({ default: { ttl: 60_000, limit: 5 } })
  @ApiBearerAuth("JWT-auth")
  @ApiOperation({
    summary: "Lien d'ajout de ma licence à Google Wallet",
    description:
      "Enregistre chez Google le pass de la licence de l'utilisateur connecté (ou le met à jour s'il existe déjà), puis renvoie le lien à ouvrir pour l'ajouter à Google Wallet. Réservé aux licenciés majeurs.",
  })
  @ApiResponse({
    status: 201,
    description: "Lien émis",
    type: GoogleWalletPassLinkDto,
  })
  @ApiResponse({ status: 401, description: "Non authentifié" })
  @ApiResponse({
    status: 403,
    description:
      "Titulaire mineur ou date de naissance inconnue, ou accès support (« se connecter en tant que »)",
  })
  @ApiResponse({ status: 404, description: "Aucune licence pour ce compte" })
  @ApiResponse({ status: 422, description: "Licence expirée" })
  @ApiResponse({ status: 429, description: "Trop de demandes" })
  @ApiResponse({
    status: 503,
    description:
      "Fonctionnalité non configurée, signature des QR désactivée, ou Google indisponible",
  })
  async createSaveLink(
    @Req() req: RequestWithUser,
  ): Promise<GoogleWalletPassLinkDto> {
    return { url: await this.walletPassService.createSaveUrl(req.user.userId) };
  }
}
