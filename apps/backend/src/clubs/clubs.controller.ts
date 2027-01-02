import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Put,
  Query,
  Request,
  UseGuards,
} from "@nestjs/common";
import {
  ApiBearerAuth,
  ApiOperation,
  ApiQuery,
  ApiResponse,
  ApiTags,
} from "@nestjs/swagger";
import { Throttle } from "@nestjs/throttler";
import { UserRole } from "@prisma/client";
import { Roles } from "../auth/decorators/roles.decorator";
import { RolesGuard } from "../auth/guards/roles.guard";
import type { RequestWithUser } from "../auth/interfaces/jwt-payload.interface";
import { JwtAuthGuard } from "../auth/jwt-auth.guard";
import { NoImpersonationGuard } from "../auth/no-impersonation.guard";
import { ApiCommonErrorResponses } from "../common/decorators/api-error-responses.decorator";
import { ClubPaymentProviderQueryService } from "./club-payment-provider.query-service";
import { ClubPaymentProviderService } from "./club-payment-provider.service";
import { ClubRegistrationModeQueryService } from "./club-registration-mode.query-service";
import { ClubsHelloAssoService } from "./clubs-helloasso.service";
import {
  ClubPaymentProviderStatusDto,
  SetClubPaymentProviderDto,
} from "./dto/club-payment-provider.dto";
import {
  ClubPartnerRequestDto,
  PartnerRequestValidatedDto,
  ValidatePartnerRequestDto,
} from "./dto/partner-request.dto";
import { PartnerRequestQueryService } from "./partner-request-query.service";
import { PartnerRequestService } from "./partner-request.service";
import { PartnershipQueryService } from "./partnership-query.service";
import { PartnershipService } from "./partnership.service";
import { SoloTeamService } from "./solo-team.service";
import {
  ConnectHelloAssoDto,
  ConnectHelloAssoResultDto,
} from "./dto/connect-helloasso.dto";
import { CreatePartnershipDto } from "./dto/create-partnership.dto";
import { EndPartnershipDto } from "./dto/end-partnership.dto";
import { ValidatePartnershipDto } from "./dto/validate-partnership.dto";
import { CreateSoloTeamDto } from "./dto/create-soloteam.dto";
import { AddSoloTeamMemberDto } from "./dto/add-soloteam-member.dto";
import { HelloAssoStatusDto } from "./dto/helloasso-status.dto";
import {
  ClubRegistrationModeDto,
  ClubRegistrationModeUpdatedDto,
  SetRegistrationModeDto,
} from "./dto/registration-mode.dto";
import {
  StoreReviewRead,
  StoreReviewReadable,
  StoreReviewSimulation,
} from "../auth/store-review/store-review.decorator";
import {
  simulatedEmptyList,
  simulatedPartnership,
} from "../auth/store-review/store-review-responses";

@ApiTags("clubs")
@ApiCommonErrorResponses()
@Controller("clubs")
@UseGuards(JwtAuthGuard)
@ApiBearerAuth("JWT-auth")
export class ClubsController {
  constructor(
    private readonly clubsHelloAssoService: ClubsHelloAssoService,
    private readonly clubRegistrationModeQueryService: ClubRegistrationModeQueryService,
    private readonly clubPaymentProviderQueryService: ClubPaymentProviderQueryService,
    private readonly clubPaymentProviderService: ClubPaymentProviderService,
    private readonly partnershipService: PartnershipService,
    private readonly partnershipQueryService: PartnershipQueryService,
    private readonly soloTeamService: SoloTeamService,
    private readonly partnerRequestService: PartnerRequestService,
    private readonly partnerRequestQueryService: PartnerRequestQueryService,
  ) {}

  @StoreReviewReadable()
  @Get("me/registration-mode")
  @ApiOperation({
    summary: "Mode d'inscription du club de l'utilisateur connecté",
    description:
      "Retourne le mode d'inscription du club de l'utilisateur connecté (licencié ou compte club). " +
      "Source du réglage pour les paramètres du club (#665, remplace le champ déprécié de `GET /clubs/me/helloasso`) " +
      "et pour masquer le bouton « S'inscrire » lorsque le mode est CLUB_ONLY.",
  })
  @ApiResponse({
    status: 200,
    type: ClubRegistrationModeDto,
    description: "Mode du club (null si l'utilisateur n'a pas de club)",
  })
  async getMyClubRegistrationMode(
    @Request() req: RequestWithUser,
  ): Promise<ClubRegistrationModeDto> {
    const registrationMode =
      await this.clubRegistrationModeQueryService.getMyClubRegistrationMode(
        req.user.userId,
      );
    return { registrationMode };
  }

  @StoreReviewReadable()
  @Get("me/helloasso")
  @UseGuards(RolesGuard)
  @Roles(UserRole.CLUB, UserRole.STAFF, UserRole.ADMIN)
  @ApiOperation({
    summary: "État de la connexion HelloAsso du club de l'organisateur",
    description:
      "Retourne si le club a déjà connecté un compte HelloAsso (sans exposer les identifiants). " +
      "Le champ `registrationMode` est déprécié : lire `GET /clubs/me/registration-mode` (#665).",
  })
  @ApiResponse({
    status: 200,
    type: HelloAssoStatusDto,
    description: "Statut récupéré",
  })
  @ApiResponse({
    status: 400,
    description: "Utilisateur non organisateur ou club non assigné",
  })
  async getHelloAssoStatus(
    @Request() req: RequestWithUser,
  ): Promise<HelloAssoStatusDto> {
    return this.clubsHelloAssoService.getMyClubHelloAssoStatus(req.user.userId);
  }

  @Put("me/helloasso")
  // Each try asks HelloAsso for a token, which it allows 20 times in 10 min.
  @Throttle({ default: { ttl: 600_000, limit: 10 } })
  // Durable payment credentials: never set from a support session (#733).
  @UseGuards(NoImpersonationGuard, RolesGuard)
  @Roles(UserRole.CLUB, UserRole.STAFF, UserRole.ADMIN)
  @ApiOperation({
    summary: "Connecter le compte HelloAsso du club de l'organisateur",
    description:
      "Permet à un organisateur de lier la clé HelloAsso de son club. La clé est essayée avant d'être enregistrée, " +
      "l'association est lue auprès de HelloAsso et l'adresse de notification y est inscrite (#1582). " +
      "Ensuite, tous les paiements (places, etc.) pour les compétitions organisées par ce club utiliseront ce compte. " +
      "Refusé (403) pendant un accès support (« se connecter en tant que »).",
  })
  @ApiResponse({
    status: 200,
    type: ConnectHelloAssoResultDto,
    description: "HelloAsso connecté avec succès",
  })
  @ApiResponse({
    status: 400,
    description:
      "Données invalides, pas organisateur, clé refusée par HelloAsso (`code: HELLOASSO_KEY_REJECTED`) " +
      "ou association à préciser (`code: HELLOASSO_ORGANIZATION_REQUIRED`)",
  })
  @ApiResponse({
    status: 409,
    description:
      "Changement d'association refusé : remboursements dus ou paiements en cours sur le compte actuel",
  })
  @ApiResponse({ status: 503, description: "HelloAsso ne répond pas" })
  async connectHelloAsso(
    @Request() req: RequestWithUser,
    @Body() body: ConnectHelloAssoDto,
  ): Promise<ConnectHelloAssoResultDto> {
    return this.clubsHelloAssoService.connectHelloAsso(req.user.userId, body);
  }

  @Delete("me/helloasso")
  // Stops the club's online sales: never from a support session (#733).
  @UseGuards(NoImpersonationGuard, RolesGuard)
  @Roles(UserRole.CLUB, UserRole.STAFF, UserRole.ADMIN)
  @ApiOperation({
    summary: "Délier le compte HelloAsso du club de l'organisateur",
    description:
      "Efface l'identifiant, le secret et le nom d'organisation HelloAsso du club (#1563). " +
      "La vente de places en ligne s'arrête ; les places déjà payées restent valables. " +
      "Refusé (403) pendant un accès support (« se connecter en tant que »).",
  })
  @ApiResponse({ status: 200, description: "HelloAsso délié" })
  @ApiResponse({
    status: 400,
    description: "Utilisateur non organisateur ou club non assigné",
  })
  @ApiResponse({
    status: 409,
    description: "Remboursements dus ou paiements en cours sur ce compte",
  })
  async disconnectHelloAsso(@Request() req: RequestWithUser) {
    return this.clubsHelloAssoService.disconnectHelloAsso(req.user.userId);
  }

  @StoreReviewReadable()
  @Get("me/payment-provider")
  @UseGuards(RolesGuard)
  @Roles(UserRole.CLUB, UserRole.STAFF, UserRole.ADMIN)
  @ApiOperation({
    summary: "Connecteur de paiement du club de l'organisateur",
    description:
      "Connecteur de paiement en ligne choisi par le club (HELLOASSO par défaut), s'il est configuré " +
      "(sans jamais exposer les identifiants) et les connecteurs que le club peut choisir (#388).",
  })
  @ApiResponse({ status: 200, type: ClubPaymentProviderStatusDto })
  @ApiResponse({
    status: 400,
    description: "Utilisateur non organisateur ou club non assigné",
  })
  getPaymentProvider(
    @Request() req: RequestWithUser,
  ): Promise<ClubPaymentProviderStatusDto> {
    return this.clubPaymentProviderQueryService.getMyClubPaymentProvider(
      req.user.userId,
    );
  }

  @Put("me/payment-provider")
  // Where club payments go: never changed from a support session (#733).
  @UseGuards(NoImpersonationGuard, RolesGuard)
  @Roles(UserRole.CLUB, UserRole.STAFF, UserRole.ADMIN)
  @ApiOperation({
    summary: "Choisir le connecteur de paiement du club de l'organisateur",
    description:
      "Choisit le connecteur de paiement en ligne utilisé pour les places des compétitions organisées par le club (#388). " +
      "Seuls les connecteurs disponibles sont acceptés (aujourd'hui : HELLOASSO). " +
      "Les identifiants se saisissent sur la route propre au connecteur (HelloAsso : `PUT /clubs/me/helloasso`) ; " +
      "changer de connecteur n'efface pas ceux du précédent. " +
      "Refusé (403) pendant un accès support (« se connecter en tant que »).",
  })
  @ApiResponse({ status: 200, type: ClubPaymentProviderStatusDto })
  @ApiResponse({
    status: 400,
    description:
      "Connecteur inconnu ou pas encore disponible, utilisateur non organisateur ou club non assigné",
  })
  setPaymentProvider(
    @Request() req: RequestWithUser,
    @Body() body: SetClubPaymentProviderDto,
  ): Promise<ClubPaymentProviderStatusDto> {
    return this.clubPaymentProviderService.setMyClubPaymentProvider(
      req.user.userId,
      body,
    );
  }

  @Patch("me/registration-mode")
  // Club-wide setting that outlives the session: never from support (#761).
  @UseGuards(NoImpersonationGuard, RolesGuard)
  @Roles(UserRole.CLUB, UserRole.STAFF, UserRole.ADMIN)
  @ApiOperation({
    summary: "Mode d'inscription du club",
    description:
      "Définit qui peut inscrire les licenciés et comment : " +
      "CLUB_AND_MEMBERS_PENDING (licenciés en attente de validation), " +
      "CLUB_ONLY (seul le club inscrit), " +
      "MEMBERS_AUTO_CONFIRM (validation automatique). " +
      "Refusé (403) pendant un accès support (« se connecter en tant que »).",
  })
  @ApiResponse({
    status: 200,
    type: ClubRegistrationModeUpdatedDto,
    description: "Mode mis à jour",
  })
  @ApiResponse({
    status: 400,
    description: "Utilisateur non organisateur ou club non assigné",
  })
  async setRegistrationMode(
    @Request() req: RequestWithUser,
    @Body() body: SetRegistrationModeDto,
  ): Promise<ClubRegistrationModeUpdatedDto> {
    return this.clubsHelloAssoService.setRegistrationMode(
      req.user.userId,
      body.registrationMode,
    );
  }

  @StoreReviewReadable()
  @Get("me/partnerships")
  @UseGuards(RolesGuard)
  @Roles(UserRole.CLUB, UserRole.STAFF, UserRole.ADMIN)
  @ApiOperation({ summary: "Liste des couples du club" })
  @ApiQuery({
    name: "activeOnly",
    required: false,
    type: String,
    description: "true = actifs uniquement (défaut)",
  })
  async getPartnerships(
    @Request() req: RequestWithUser,
    @Query("activeOnly") activeOnly?: string,
  ) {
    return this.partnershipQueryService.getPartnerships(
      req.user.userId,
      activeOnly !== "false",
    );
  }

  @StoreReviewSimulation(simulatedPartnership)
  @Post("me/partnerships")
  // Creates a couple: never from a support session (#1137).
  @UseGuards(NoImpersonationGuard, RolesGuard)
  @Roles(UserRole.CLUB, UserRole.STAFF, UserRole.ADMIN)
  @ApiOperation({
    summary: "Créer un couple",
    description:
      "Refusé (403) pendant un accès support (« se connecter en tant que »).",
  })
  async createPartnership(
    @Request() req: RequestWithUser,
    @Body() body: CreatePartnershipDto,
  ) {
    return this.partnershipService.createPartnership(req.user.userId, body);
  }

  @Patch("me/partnerships/:id/end")
  // Ends a couple for good: never from a support session (#761).
  @UseGuards(NoImpersonationGuard, RolesGuard)
  @Roles(UserRole.CLUB, UserRole.STAFF, UserRole.ADMIN)
  @ApiOperation({
    summary: "Mettre fin à un partenariat",
    description:
      "Refusé (403) pendant un accès support (« se connecter en tant que »).",
  })
  async endPartnership(
    @Request() req: RequestWithUser,
    @Param("id") id: string,
    @Body() body: EndPartnershipDto,
  ) {
    return this.partnershipService.endPartnership(req.user.userId, id, body);
  }

  @Patch("me/partnerships/:id/validate")
  // Decides on a couple: never from a support session (#1137).
  @UseGuards(NoImpersonationGuard, RolesGuard)
  @Roles(UserRole.CLUB, UserRole.STAFF, UserRole.ADMIN)
  @ApiOperation({
    summary: "Valider ou refuser un couple inter-club (second club)",
    description:
      "Refusé (403) pendant un accès support (« se connecter en tant que »).",
  })
  async validatePartnership(
    @Request() req: RequestWithUser,
    @Param("id") id: string,
    @Body() body: ValidatePartnershipDto,
  ) {
    return this.partnershipService.validatePartnership(
      req.user.userId,
      id,
      body.accepted,
    );
  }

  @StoreReviewRead(simulatedEmptyList)
  @Get("me/partner-requests")
  @UseGuards(RolesGuard)
  @Roles(UserRole.CLUB, UserRole.STAFF, UserRole.ADMIN)
  @ApiOperation({
    summary: "Demandes de couple de licenciés à valider par le club",
    description:
      "Demandes acceptées par le partenaire, faites par un licencié du club : les deux danseurs et la suggestion de catégorie et de niveau du couple.",
  })
  @ApiResponse({ status: 200, type: [ClubPartnerRequestDto] })
  async getPartnerRequests(
    @Request() req: RequestWithUser,
  ): Promise<ClubPartnerRequestDto[]> {
    return this.partnerRequestQueryService.getForClub(req.user.userId);
  }

  @Patch("me/partner-requests/:id/validate")
  // Creates a couple: never from a support session.
  @UseGuards(NoImpersonationGuard, RolesGuard)
  @Roles(UserRole.CLUB, UserRole.STAFF, UserRole.ADMIN)
  @ApiOperation({
    summary: "Valider ou refuser une demande de couple d'un licencié",
    description:
      "Valider crée le couple (en attente du second club si le partenaire est licencié ailleurs). 409 si la demande a déjà été traitée. Refusé (403) pendant un accès support.",
  })
  @ApiResponse({ status: 200, type: PartnerRequestValidatedDto })
  async validatePartnerRequest(
    @Request() req: RequestWithUser,
    @Param("id", ParseUUIDPipe) id: string,
    @Body() body: ValidatePartnerRequestDto,
  ): Promise<PartnerRequestValidatedDto> {
    return this.partnerRequestService.validate(
      req.user.userId,
      id,
      body.accepted,
    );
  }

  @StoreReviewRead(simulatedEmptyList)
  @Get("me/partnerships/clubs")
  @UseGuards(RolesGuard)
  @Roles(UserRole.CLUB, UserRole.STAFF, UserRole.ADMIN)
  @ApiOperation({ summary: "Liste des clubs pour créer un couple inter-club" })
  async getClubsForPartnership(@Request() req: RequestWithUser) {
    return this.partnershipQueryService.getClubsForPartnership(req.user.userId);
  }

  @StoreReviewRead(simulatedEmptyList)
  @Get("me/partnerships/members")
  @UseGuards(RolesGuard)
  @Roles(UserRole.CLUB, UserRole.STAFF, UserRole.ADMIN)
  @ApiOperation({
    summary:
      "Liste des licenciés disponibles pour un couple (mon club + éventuel club partenaire)",
  })
  @ApiQuery({
    name: "secondaryClubId",
    required: false,
    type: String,
    description: "ID du club partenaire sélectionné (optionnel)",
  })
  async getMembersForPartnership(
    @Request() req: RequestWithUser,
    @Query("secondaryClubId") secondaryClubId?: string,
  ) {
    return this.partnershipQueryService.getMembersForPartnership(
      req.user.userId,
      secondaryClubId,
    );
  }

  @StoreReviewReadable()
  @Get("me/solo-teams")
  @UseGuards(RolesGuard)
  @Roles(UserRole.CLUB, UserRole.STAFF, UserRole.ADMIN)
  @ApiOperation({ summary: "Liste des Solo Teams du club" })
  async getSoloTeams(@Request() req: RequestWithUser) {
    return this.soloTeamService.getSoloTeams(req.user.userId);
  }

  @Post("me/solo-teams")
  @UseGuards(RolesGuard)
  @Roles(UserRole.CLUB, UserRole.STAFF, UserRole.ADMIN)
  @ApiOperation({ summary: "Créer une Solo Team" })
  async createSoloTeam(
    @Request() req: RequestWithUser,
    @Body() body: CreateSoloTeamDto,
  ) {
    return this.soloTeamService.createSoloTeam(req.user.userId, body);
  }

  @StoreReviewReadable()
  @Get("me/solo-teams/:id")
  @UseGuards(RolesGuard)
  @Roles(UserRole.CLUB, UserRole.STAFF, UserRole.ADMIN)
  @ApiOperation({ summary: "Détail d'une Solo Team" })
  async getSoloTeam(@Request() req: RequestWithUser, @Param("id") id: string) {
    return this.soloTeamService.getSoloTeam(req.user.userId, id);
  }

  @Post("me/solo-teams/:id/members")
  @UseGuards(RolesGuard)
  @Roles(UserRole.CLUB, UserRole.STAFF, UserRole.ADMIN)
  @ApiOperation({ summary: "Ajouter un membre à une Solo Team" })
  async addSoloTeamMember(
    @Request() req: RequestWithUser,
    @Param("id") id: string,
    @Body() body: AddSoloTeamMemberDto,
  ) {
    return this.soloTeamService.addSoloTeamMember(
      req.user.userId,
      id,
      body.userId,
    );
  }

  @Delete("me/solo-teams/:id/members/:userId")
  @UseGuards(RolesGuard)
  @Roles(UserRole.CLUB, UserRole.STAFF, UserRole.ADMIN)
  @ApiOperation({ summary: "Retirer un membre d'une Solo Team" })
  async removeSoloTeamMember(
    @Request() req: RequestWithUser,
    @Param("id") id: string,
    @Param("userId") userId: string,
  ) {
    return this.soloTeamService.removeSoloTeamMember(
      req.user.userId,
      id,
      userId,
    );
  }
}
