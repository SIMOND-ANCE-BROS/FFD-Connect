import {
  Body,
  Controller,
  HttpCode,
  Post,
  Request,
  UseGuards,
} from "@nestjs/common";
import {
  ApiBearerAuth,
  ApiOperation,
  ApiResponse,
  ApiTags,
} from "@nestjs/swagger";
import { Throttle } from "@nestjs/throttler";
import { ApiCommonErrorResponses } from "../../common/decorators/api-error-responses.decorator";
import { ThrottleByIp } from "../../common/decorators/throttle-by-ip.decorator";
import { ThrottlerUserGuard } from "../../common/guards/throttler-user.guard";
import type { LoginResponse } from "../auth.service";
import { RefreshTokenDto } from "../dto/refresh-token.dto";
import type { RequestWithUser } from "../interfaces/jwt-payload.interface";
import { JwtAuthGuard } from "../jwt-auth.guard";
import { NoImpersonationGuard } from "../no-impersonation.guard";
import { StoreReviewPassthrough } from "../store-review/store-review.decorator";
import {
  RegisterRestoreKeyDto,
  RestoreKeyDoneDto,
  RestoreKeyOptionsDto,
  RestoreKeySessionDto,
} from "./restore-key.dto";
import { RestoreKeyService } from "./restore-key.service";

const DISABLED = "Fonction non configurée sur ce serveur";

/** Android "Restore Credentials" (#1557, ADR-0031). */
@ApiTags("auth")
@Controller("auth/restore-key")
@ApiCommonErrorResponses()
export class RestoreKeyController {
  constructor(private readonly restoreKeys: RestoreKeyService) {}

  // The store-review account creates a real key, of its own session only: the
  // store reviewers can see the sign-in being restored.
  @StoreReviewPassthrough()
  @Post("options")
  @HttpCode(200)
  // Never under impersonation: the key would outlive the support access.
  @UseGuards(JwtAuthGuard, NoImpersonationGuard, ThrottlerUserGuard)
  @Throttle({ default: { ttl: 60000, limit: 10 } })
  @ApiBearerAuth("JWT-auth")
  @ApiOperation({
    summary: "Prépare la clé de restauration Android de la session en cours",
    description:
      "Options WebAuthn à donner au téléphone pour créer la clé qui le suivra sur un nouvel appareil (#1557).",
  })
  @ApiResponse({ status: 200, type: RestoreKeyOptionsDto })
  @ApiResponse({ status: 404, description: DISABLED })
  async options(
    @Request() req: RequestWithUser,
  ): Promise<RestoreKeyOptionsDto> {
    return {
      options: await this.restoreKeys.registrationOptions(req.user.userId),
    };
  }

  @StoreReviewPassthrough()
  @Post()
  @UseGuards(JwtAuthGuard, NoImpersonationGuard, ThrottlerUserGuard)
  @Throttle({ default: { ttl: 60000, limit: 10 } })
  @ApiBearerAuth("JWT-auth")
  @ApiOperation({
    summary: "Enregistre la clé de restauration de la session en cours",
    description:
      "Une clé par session : la nouvelle remplace la précédente. Elle cesse de servir dès que cette session prend fin (déconnexion, mot de passe réinitialisé, compte désactivé, expiration).",
  })
  @ApiResponse({ status: 201, type: RestoreKeyDoneDto })
  @ApiResponse({ status: 400, description: "Réponse du téléphone refusée" })
  @ApiResponse({ status: 404, description: DISABLED })
  @ApiResponse({
    status: 409,
    description: "Refresh token remplacé ou terminé entre-temps",
  })
  async register(
    @Request() req: RequestWithUser,
    @Body() body: RegisterRestoreKeyDto,
  ): Promise<RestoreKeyDoneDto> {
    await this.restoreKeys.register(
      req.user.userId,
      body.refresh_token,
      body.response,
    );
    return { success: true };
  }

  @Post("forget")
  @HttpCode(200)
  @Throttle({ default: { ttl: 60000, limit: 20 } })
  @ThrottleByIp()
  @ApiOperation({
    summary: "Oublie la clé de restauration d'une session",
    description:
      "Pour une déconnexion qui garde la session sur le téléphone (déverrouillage biométrique). Même réponse pour un jeton inconnu.",
  })
  @ApiResponse({ status: 200, type: RestoreKeyDoneDto })
  async forget(@Body() body: RefreshTokenDto): Promise<RestoreKeyDoneDto> {
    await this.restoreKeys.forget(body.refresh_token);
    return { success: true };
  }

  @Post("session/options")
  @HttpCode(200)
  @Throttle({ default: { ttl: 60000, limit: 20 } })
  @ThrottleByIp()
  @ApiOperation({
    summary: "Défi à signer par un nouveau téléphone Android",
    description:
      "Public : le téléphone ne sait pas encore à quel compte appartient la clé reçue. Valable 5 minutes.",
  })
  @ApiResponse({ status: 200, type: RestoreKeyOptionsDto })
  @ApiResponse({ status: 404, description: DISABLED })
  async sessionOptions(): Promise<RestoreKeyOptionsDto> {
    return { options: await this.restoreKeys.sessionOptions() };
  }

  @Post("session")
  @HttpCode(200)
  @Throttle({ default: { ttl: 60000, limit: 20 } })
  @ThrottleByIp()
  @ApiOperation({
    summary: "Ouvre la session d'un nouveau téléphone Android",
    description:
      "Même réponse que la connexion. La session de l'ancien téléphone n'est pas touchée.",
  })
  @ApiResponse({ status: 200, description: "Session ouverte" })
  @ApiResponse({
    status: 400,
    description: "Défi expiré ou déjà utilisé : recommencer avec un nouveau",
  })
  @ApiResponse({
    status: 401,
    description: "Clé inconnue, session d'origine terminée ou compte désactivé",
  })
  @ApiResponse({ status: 404, description: DISABLED })
  async session(@Body() body: RestoreKeySessionDto): Promise<LoginResponse> {
    return this.restoreKeys.openSession(body.response);
  }
}
