import {
  Body,
  Controller,
  ForbiddenException,
  Headers,
  Post,
  Request,
  UnauthorizedException,
  UseGuards,
} from "@nestjs/common";
import { Throttle } from "@nestjs/throttler";
import { ThrottleByIp } from "../common/decorators/throttle-by-ip.decorator";
import { ThrottleByIdentifier } from "../common/guards/identifier-throttler.guard";
import { ThrottlerUserGuard } from "../common/guards/throttler-user.guard";
import {
  ApiBearerAuth,
  ApiBody,
  ApiHeader,
  ApiOperation,
  ApiResponse,
  ApiTags,
} from "@nestjs/swagger";
import { UserRole } from "@prisma/client";
import { ApiCommonErrorResponses } from "../common/decorators/api-error-responses.decorator";
import { ParentalConsentService } from "../parental-consent/parental-consent.service";
import { AuthPasswordService } from "./auth-password.service";
import { AuthService } from "./auth.service";
import { AuthTokenService } from "./auth-token.service";
import { Roles } from "./decorators/roles.decorator";
import { ChangePasswordDto } from "./dto/change-password.dto";
import { ForgotPasswordDto } from "./dto/forgot-password.dto";
import { ImpersonateDto } from "./dto/impersonate.dto";
import { LoginDto } from "./dto/login.dto";
import { RegisterDto } from "./dto/register.dto";
import { RefreshTokenDto } from "./dto/refresh-token.dto";
import { ResetPasswordDto } from "./dto/reset-password.dto";
import { RolesGuard } from "./guards/roles.guard";
import type { RequestWithUser } from "./interfaces/jwt-payload.interface";
import { JwtAuthGuard } from "./jwt-auth.guard";
import { NoImpersonationGuard } from "./no-impersonation.guard";
import { STORE_REVIEW_IMPERSONATION_MESSAGE } from "./store-review/store-review-protection";
import { StoreReviewPassthrough } from "./store-review/store-review.decorator";

/**
 * The token of an `Authorization: Bearer <token>` header, if any. Lenient on
 * purpose: on the refresh route the header is an optional hint (#935).
 */
function bearerTokenOf(authorization: string | undefined): string | undefined {
  const match = /^Bearer\s+(\S+)\s*$/i.exec(authorization ?? "");
  return match?.[1];
}

@ApiTags("auth")
@Controller("auth")
@ApiCommonErrorResponses()
export class AuthController {
  constructor(
    private authService: AuthService,
    private authTokenService: AuthTokenService,
    private authPasswordService: AuthPasswordService,
    private parentalConsentService: ParentalConsentService,
  ) {}

  @Post("register")
  // Per IP sized for a venue sharing one address; per e-mail for abuse (#636).
  @Throttle({ default: { ttl: 60000, limit: 20 } })
  @ThrottleByIp()
  @ThrottleByIdentifier(
    { field: "email", limit: 5, ttl: 60000, perIp: true },
    { field: "email", limit: 10, ttl: 60000 },
  )
  @ApiOperation({
    summary: "Inscription avec vérification de licence FFD",
    description:
      "Crée un compte utilisateur en vérifiant que le numéro de licence FFD existe et est valide. La licence n'est rattachée qu'une fois prouvée (POST /licenses/claim, #987) : `user.licenseNumber` est absent d'ici là.",
  })
  @ApiBody({ type: RegisterDto })
  @ApiResponse({
    status: 201,
    description: "Inscription réussie",
  })
  @ApiResponse({
    status: 400,
    description: "Mot de passe invalide ou licence expirée",
  })
  @ApiResponse({
    status: 404,
    description: "Numéro de licence introuvable",
  })
  @ApiResponse({
    status: 409,
    description:
      "Email déjà utilisé, ou, sans `canProveLicence`, licence non rattachable (déjà associée à un compte, ou libérée par la suppression d'un compte, #897 : même réponse dans les deux cas)",
  })
  async register(
    @Body() body: RegisterDto,
  ): Promise<import("./auth.service").LoginResponse> {
    const response = await this.authService.register(
      body.email,
      body.password,
      body.licenseNumber,
      body.lastName,
      body.firstName,
      { canProveLicence: body.canProveLicence === true },
    );
    // Minor (#61): the parent's address of the sign-up form gets the consent
    // link. Best effort, and ignored for an adult account.
    if (body.parentEmail) {
      await this.parentalConsentService.requestAfterRegistration(
        response.user.id,
        body.parentEmail,
      );
    }
    return response;
  }

  @Post("login")
  // Per IP sized for a gym Wi-Fi on competition day; brute force on one
  // account is held per (account, address) and, looser, per account (#636).
  @Throttle({ default: { ttl: 60000, limit: 20 } })
  @ThrottleByIp()
  @ThrottleByIdentifier(
    { field: "username", limit: 5, ttl: 60000, perIp: true },
    { field: "username", limit: 20, ttl: 60000 },
  )
  @ApiOperation({
    summary: "Authentifie un utilisateur",
    description:
      "Valide les identifiants (username/email et mot de passe) et retourne un access token JWT, un refresh token ainsi que les informations de l'utilisateur.",
  })
  // @ApiBody({ type: LoginDto })
  @ApiResponse({
    status: 200,
    description: "Authentification réussie",
    schema: {
      type: "object",
      properties: {
        access_token: {
          type: "string",
          description:
            "Token JWT pour l'authentification des requêtes suivantes (expire en 60 minutes)",
          example: "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9...",
        },
        refresh_token: {
          type: "string",
          description:
            "Refresh token pour obtenir un nouveau access token (expire en 30 jours)",
          example: "a1b2c3d4e5f6...",
        },
        user: {
          type: "object",
          properties: {
            id: { type: "string" },
            email: { type: "string" },
            firstName: { type: "string" },
            lastName: { type: "string" },
            role: {
              type: "string",
              enum: ["LICENSEE", "CLUB", "STAFF", "ADMIN"],
            },
            clubName: { type: "string", nullable: true },
            licenseNumber: { type: "string", nullable: true },
          },
        },
      },
    },
  })
  @ApiResponse({
    status: 401,
    description: "Identifiants invalides",
    schema: {
      type: "object",
      properties: {
        statusCode: { type: "number", example: 401 },
        message: { type: "string", example: "Invalid credentials" },
        error: { type: "string", example: "Unauthorized" },
        timestamp: { type: "string", example: "2026-02-11T17:00:00.000Z" },
        path: { type: "string", example: "/auth/login" },
      },
    },
  })
  @ApiResponse({
    status: 429,
    description: "Trop de tentatives de connexion. Rate limit dépassé.",
    schema: {
      type: "object",
      properties: {
        statusCode: { type: "number", example: 429 },
        message: { type: "string", example: "Too many requests" },
      },
    },
  })
  async login(
    @Body() body: LoginDto,
  ): Promise<import("./auth.service").LoginResponse> {
    const user = await this.authService.validateUser(
      body.username,
      body.password,
    );
    if (!user) {
      throw new UnauthorizedException("Invalid credentials");
    }
    return this.authService.login(user);
  }

  @Post("refresh")
  @ApiOperation({
    summary: "Rafraîchit un access token",
    description:
      "Utilise un refresh token valide pour obtenir un nouveau access token et un nouveau refresh token. Implémente la rotation des tokens pour la sécurité.",
  })
  @ApiBody({
    schema: {
      type: "object",
      properties: {
        refresh_token: {
          type: "string",
          description: "Le refresh token à utiliser",
          example: "a1b2c3d4e5f6...",
        },
      },
      required: ["refresh_token"],
    },
  })
  @ApiResponse({
    status: 200,
    description: "Tokens rafraîchis avec succès",
    schema: {
      type: "object",
      properties: {
        access_token: {
          type: "string",
          description: "Nouveau access token JWT",
        },
        refresh_token: {
          type: "string",
          description: "Nouveau refresh token (l'ancien est révoqué)",
        },
        user: {
          type: "object",
          properties: {
            id: { type: "string" },
            email: { type: "string" },
            firstName: { type: "string" },
            lastName: { type: "string" },
            role: { type: "string" },
          },
        },
      },
    },
  })
  @ApiHeader({
    // Same spelling as @Headers() below, so this one documents that parameter.
    name: "authorization",
    required: false,
    description:
      "Facultatif : `Bearer <dernier access token>`, même expiré. Permet de signaler un compte supprimé (code `ACCOUNT_DELETED`) plutôt qu'une simple expiration. N'authentifie rien.",
  })
  @ApiResponse({
    status: 401,
    description:
      "Refresh token invalide, expiré ou révoqué. `code: ACCOUNT_DELETED` quand l'access token fourni désigne un compte supprimé.",
    schema: {
      type: "object",
      properties: {
        statusCode: { type: "number", example: 401 },
        message: {
          type: "string",
          example: "Invalid or expired refresh token",
        },
        error: { type: "string", example: "Unauthorized" },
        code: {
          type: "string",
          example: "ACCOUNT_DELETED",
          description: "Présent seulement pour un compte supprimé",
        },
      },
    },
  })
  async refresh(
    @Body() body: RefreshTokenDto,
    @Headers("authorization") authorization?: string,
  ): Promise<import("./auth.service").LoginResponse> {
    return this.authTokenService.refreshAccessToken(
      body.refresh_token,
      bearerTokenOf(authorization),
    );
  }

  @Post("logout")
  @ApiOperation({
    summary: "Déconnexion",
    description:
      "Révoque toute la famille du refresh token reçu : ce jeton et ceux qui l'ont remplacé par rotation, même s'il est déjà remplacé ou expiré. Les autres sessions de l'utilisateur ne sont pas touchées. Idempotent pour un jeton connu ; 401 seulement pour un jeton inconnu.",
  })
  // No @ApiBearerAuth: no JwtAuthGuard here, holding the refresh token is the
  // proof (#980). Nest answers 201 to a POST; documented as such rather than
  // changed, the clients being fire-and-forget.
  @ApiBody({ type: RefreshTokenDto })
  @ApiResponse({
    status: 201,
    description: "Déconnexion réussie",
    schema: {
      type: "object",
      properties: {
        success: { type: "boolean", example: true },
        message: { type: "string", example: "Logged out successfully" },
      },
    },
  })
  @ApiResponse({
    status: 401,
    description: "Refresh token inconnu (rien n'est révoqué)",
  })
  async logout(
    @Body() body: RefreshTokenDto,
  ): Promise<{ success: boolean; message: string }> {
    const revoked = await this.authTokenService.revokeRefreshToken(
      body.refresh_token,
    );
    if (!revoked) {
      throw new UnauthorizedException("Invalid refresh token");
    }
    return {
      success: true,
      message: "Logged out successfully",
    };
  }

  @Post("forgot-password")
  @Throttle({ default: { ttl: 60000, limit: 10 } })
  @ThrottleByIp()
  @ThrottleByIdentifier({ field: "email", limit: 3, ttl: 60000 })
  @ApiOperation({
    summary: "Demande de réinitialisation de mot de passe",
    description:
      "Envoie un email avec un lien de réinitialisation de mot de passe. Pour des raisons de sécurité, ne révèle pas si l'email existe ou non.",
  })
  @ApiBody({ type: ForgotPasswordDto })
  @ApiResponse({
    status: 200,
    description: "Email de réinitialisation envoyé (si l'email existe)",
    schema: {
      type: "object",
      properties: {
        success: { type: "boolean", example: true },
      },
    },
  })
  async forgotPassword(@Body() body: ForgotPasswordDto) {
    return this.authPasswordService.forgotPassword(body.email);
  }

  @Post("reset-password")
  @Throttle({ default: { ttl: 60000, limit: 5 } })
  @ThrottleByIp()
  @ApiOperation({
    summary: "Réinitialise le mot de passe avec un token",
    description:
      "Réinitialise le mot de passe en utilisant le token reçu par email. Le token expire après 1 heure.",
  })
  @ApiBody({ type: ResetPasswordDto })
  @ApiResponse({
    status: 200,
    description: "Mot de passe réinitialisé avec succès",
    schema: {
      type: "object",
      properties: {
        success: { type: "boolean", example: true },
      },
    },
  })
  @ApiResponse({
    status: 400,
    description:
      "Token invalide, expiré ou déjà utilisé, ou mot de passe invalide",
    schema: {
      type: "object",
      properties: {
        statusCode: { type: "number", example: 400 },
        message: { type: "string" },
        errors: {
          type: "array",
          items: { type: "string" },
          description: "Liste des erreurs de validation du mot de passe",
        },
      },
    },
  })
  async resetPassword(@Body() body: ResetPasswordDto) {
    return this.authPasswordService.resetPassword(body.token, body.newPassword);
  }

  @Post("change-password")
  @UseGuards(JwtAuthGuard, NoImpersonationGuard, ThrottlerUserGuard)
  // Guessing the current password with a stolen access token: 5 tries/min
  // per account, whatever the IP (#633).
  @Throttle({ default: { ttl: 60000, limit: 5 } })
  @ApiBearerAuth("JWT-auth")
  @ApiOperation({
    summary: "Change le mot de passe (utilisateur authentifié)",
    description:
      "Permet à un utilisateur authentifié de changer son mot de passe. Nécessite le mot de passe actuel. Ferme les autres sessions du compte ; celle de `refresh_token` reste ouverte.",
  })
  @ApiBody({ type: ChangePasswordDto })
  @ApiResponse({
    status: 200,
    description: "Mot de passe modifié avec succès",
    schema: {
      type: "object",
      properties: {
        success: { type: "boolean", example: true },
      },
    },
  })
  @ApiResponse({
    status: 403,
    description:
      "Mot de passe actuel incorrect (`code: WRONG_PASSWORD`), impersonation ou compte de revue store",
  })
  @ApiResponse({
    status: 400,
    description:
      "Le nouveau mot de passe ne respecte pas la politique de sécurité",
    schema: {
      type: "object",
      properties: {
        statusCode: { type: "number", example: 400 },
        message: { type: "string" },
        errors: {
          type: "array",
          items: { type: "string" },
          description: "Liste des erreurs de validation du mot de passe",
        },
      },
    },
  })
  async changePassword(
    @Request() req: RequestWithUser,
    @Body() body: ChangePasswordDto,
  ) {
    return this.authPasswordService.changePassword(
      req.user.userId,
      body.currentPassword,
      body.newPassword,
      body.refresh_token,
    );
  }

  // Runs for real so that the refusal below reaches the store-review account
  // (a simulated body would hand the client a token-less session).
  @StoreReviewPassthrough()
  @Post("impersonate")
  // NoImpersonationGuard: no chained session opened from inside another one
  // (the journal would name the wrong author). 5 sessions/min per admin.
  @UseGuards(JwtAuthGuard, NoImpersonationGuard, RolesGuard, ThrottlerUserGuard)
  @Throttle({ default: { ttl: 60000, limit: 5 } })
  @Roles(UserRole.ADMIN)
  @ApiBearerAuth("JWT-auth")
  @ApiOperation({
    summary: "Se connecter en tant qu'un autre utilisateur (impersonation)",
    description:
      "Réservé aux ADMIN (#733). Retourne un access token court (15 min) dont l'identité est la cible, avec un claim d'audit et l'identifiant de la ligne du journal de la session. Interdit de cibler un admin ; un licencié, un club ou un staff peut être ciblé. Refusé depuis une session d'impersonation (pas de session en chaîne). Limité à 5 appels par minute et par admin. Actions destructives ou durables (suppression, export, mot de passe, identifiants de paiement du club, appareil et préférences push…) bloquées sous impersonation. Journalisé (RGPD).",
  })
  @ApiBody({ type: ImpersonateDto })
  @ApiResponse({ status: 201, description: "Token d'impersonation émis" })
  @ApiResponse({ status: 403, description: "Non autorisé / cible interdite" })
  @ApiResponse({ status: 404, description: "Cible introuvable" })
  async impersonate(
    @Request() req: RequestWithUser,
    @Body() body: ImpersonateDto,
  ) {
    // The store-review account is ADMIN with a password shared with Apple /
    // Google: it must never open another person's session.
    if (req.user.storeReview) {
      throw new ForbiddenException(STORE_REVIEW_IMPERSONATION_MESSAGE);
    }
    return this.authService.impersonate(
      req.user.userId,
      req.user.roles,
      { userId: body.targetUserId, email: body.targetEmail },
      body.reason,
      req.ip,
    );
  }

  @StoreReviewPassthrough()
  @Post("impersonate/stop")
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth("JWT-auth")
  @ApiOperation({
    summary: "Arrêter l'impersonation en cours",
    description:
      "Clôt la session d'impersonation portée par le token (audit) : sa ligne du journal, et elle seule. Le token d'impersonation cesse alors d'être accepté. Sans token d'impersonation, ne fait rien. Le client restaure ensuite sa session d'origine.",
  })
  @ApiResponse({ status: 201, description: "Impersonation clôturée" })
  async stopImpersonation(@Request() req: RequestWithUser) {
    const { impersonatedBy, impersonationLogId } = req.user;
    if (impersonatedBy) {
      await this.authService.stopImpersonation(
        impersonatedBy,
        impersonationLogId,
      );
    }
    return { message: "Impersonation arrêtée" };
  }
}
