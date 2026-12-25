import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  ParseIntPipe,
  ParseUUIDPipe,
  Post,
  Put,
  Query,
  Request,
  UseGuards,
} from "@nestjs/common";
import {
  ApiBearerAuth,
  ApiOperation,
  ApiResponse,
  ApiTags,
} from "@nestjs/swagger";
import { UserRole } from "@prisma/client";
import { ClubAnnouncementDto } from "../announcements/dto/club-announcement.dto";
import { Roles } from "../auth/decorators/roles.decorator";
import { RolesGuard } from "../auth/guards/roles.guard";
import type { RequestWithUser } from "../auth/interfaces/jwt-payload.interface";
import { JwtAuthGuard } from "../auth/jwt-auth.guard";
import { NoImpersonationGuard } from "../auth/no-impersonation.guard";
import {
  StoreReviewRead,
  StoreReviewSimulation,
} from "../auth/store-review/store-review.decorator";
import {
  simulatedClubAnnouncement,
  simulatedClubMembership,
  simulatedMembershipCampaign,
  simulatedMembershipFollowUp,
} from "../auth/store-review/store-review-responses";
import { ApiCommonErrorResponses } from "../common/decorators/api-error-responses.decorator";
import { ClubMembershipsQueryService } from "./club-memberships.query-service";
import { ClubMembershipsService } from "./club-memberships.service";
import {
  ChooseMembershipDto,
  ListMembershipFollowUpQueryDto,
  MembershipCampaignDto,
  MembershipDto,
  MembershipFollowUpPageDto,
  MyMembershipCampaignDto,
  RecordMembershipDto,
  RemindMembersDto,
  SaveMembershipCampaignDto,
} from "./dto/club-membership.dto";

/**
 * Season memberships of a club (#647): the club opens a campaign and records
 * payments, its members choose a plan. `season` = year the season starts in.
 */
@ApiTags("club-memberships")
@ApiCommonErrorResponses()
@Controller("club-memberships")
@UseGuards(JwtAuthGuard, RolesGuard)
@ApiBearerAuth("JWT-auth")
export class ClubMembershipsController {
  constructor(
    private readonly query: ClubMembershipsQueryService,
    private readonly service: ClubMembershipsService,
  ) {}

  @Get("me")
  @Roles(UserRole.LICENSEE)
  @ApiOperation({
    summary: "Adhésions proposées par mon club, et la mienne",
    description:
      "Campagnes ouvertes de la saison en cours et de la suivante, plus celles où j'ai déjà une adhésion.",
  })
  @ApiResponse({ status: 200, type: [MyMembershipCampaignDto] })
  getMine(@Request() req: RequestWithUser): Promise<MyMembershipCampaignDto[]> {
    return this.query.getMine(req.user.userId);
  }

  @StoreReviewSimulation(simulatedClubMembership)
  @Put("me/:season")
  @Roles(UserRole.LICENSEE)
  // Commits the member to an amount: never from a support session.
  @UseGuards(NoImpersonationGuard)
  @ApiOperation({
    summary: "Adhérer à mon club : choisir une formule",
    description:
      "Le règlement se fait directement auprès du club, qui le confirme. Modifiable tant que le club ne l'a pas enregistré (409 ensuite).",
  })
  @ApiResponse({ status: 200, type: MembershipDto })
  @ApiResponse({ status: 409, description: "Adhésion déjà réglée" })
  chooseMine(
    @Request() req: RequestWithUser,
    @Param("season", ParseIntPipe) season: number,
    @Body() body: ChooseMembershipDto,
  ): Promise<MembershipDto> {
    return this.service.chooseMine(req.user.userId, season, body);
  }

  @StoreReviewRead(simulatedMembershipCampaign)
  @Get("campaigns/:season")
  @Roles(UserRole.CLUB)
  @ApiOperation({ summary: "Campagne d'adhésion de mon club" })
  @ApiResponse({ status: 200, type: MembershipCampaignDto })
  getCampaign(
    @Request() req: RequestWithUser,
    @Param("season", ParseIntPipe) season: number,
  ): Promise<MembershipCampaignDto> {
    return this.query.getCampaign(req.user.userId, season);
  }

  @StoreReviewSimulation(simulatedMembershipCampaign)
  @Put("campaigns/:season")
  @Roles(UserRole.CLUB)
  @UseGuards(NoImpersonationGuard)
  @ApiOperation({
    summary: "Enregistrer la campagne d'adhésion et ses formules",
    description:
      "Saison en cours ou suivante. La liste des formules remplace la précédente ; les adhésions déjà prises gardent leur libellé et leur montant.",
  })
  @ApiResponse({ status: 200, type: MembershipCampaignDto })
  saveCampaign(
    @Request() req: RequestWithUser,
    @Param("season", ParseIntPipe) season: number,
    @Body() body: SaveMembershipCampaignDto,
  ): Promise<MembershipCampaignDto> {
    return this.service.saveCampaign(req.user.userId, season, body);
  }

  @StoreReviewRead(simulatedMembershipFollowUp)
  @Get("campaigns/:season/members")
  @Roles(UserRole.CLUB)
  @ApiOperation({
    summary: "Suivi de la rentrée : réglés, en attente, non renouvelés",
    description: "Membres actuels du club, nom et adhésion seulement.",
  })
  @ApiResponse({ status: 200, type: MembershipFollowUpPageDto })
  getFollowUp(
    @Request() req: RequestWithUser,
    @Param("season", ParseIntPipe) season: number,
    @Query() query: ListMembershipFollowUpQueryDto,
  ): Promise<MembershipFollowUpPageDto> {
    return this.query.getFollowUp(req.user.userId, season, query);
  }

  @StoreReviewSimulation(simulatedClubAnnouncement)
  @Post("campaigns/:season/reminders")
  @Roles(UserRole.CLUB)
  // Speaks for the club: never from a support session.
  @UseGuards(NoImpersonationGuard)
  @ApiOperation({
    summary: "Relancer les membres sans adhésion pour la saison",
    description:
      "Message fixe, envoyé comme une annonce du club. Une relance par semaine et par saison ; le club ne sait que combien de membres l'ont reçue.",
  })
  @ApiResponse({ status: 201, type: ClubAnnouncementDto })
  @ApiResponse({
    status: 400,
    description:
      "Adhésions fermées, personne à relancer ou limite d'annonces atteinte",
  })
  @ApiResponse({ status: 409, description: "Relance trop récente" })
  remindNotRenewed(
    @Request() req: RequestWithUser,
    @Param("season", ParseIntPipe) season: number,
    @Body() body: RemindMembersDto,
  ): Promise<ClubAnnouncementDto> {
    return this.service.remindNotRenewed(req.user.userId, season, body.id);
  }

  @StoreReviewSimulation(simulatedClubMembership)
  @Put("campaigns/:season/members/:userId")
  @Roles(UserRole.CLUB)
  @UseGuards(NoImpersonationGuard)
  @ApiOperation({
    summary: "Enregistrer l'adhésion d'un membre, réglée ou non",
  })
  @ApiResponse({ status: 200, type: MembershipDto })
  recordForMember(
    @Request() req: RequestWithUser,
    @Param("season", ParseIntPipe) season: number,
    @Param("userId", ParseUUIDPipe) userId: string,
    @Body() body: RecordMembershipDto,
  ): Promise<MembershipDto> {
    return this.service.recordForMember(req.user.userId, season, userId, body);
  }

  @Delete("campaigns/:season/members/:userId")
  @HttpCode(204)
  @Roles(UserRole.CLUB)
  @UseGuards(NoImpersonationGuard)
  @ApiOperation({ summary: "Retirer une adhésion non réglée" })
  @ApiResponse({ status: 204 })
  @ApiResponse({ status: 409, description: "Adhésion réglée" })
  removeForMember(
    @Request() req: RequestWithUser,
    @Param("season", ParseIntPipe) season: number,
    @Param("userId", ParseUUIDPipe) userId: string,
  ): Promise<void> {
    return this.service.removeForMember(req.user.userId, season, userId);
  }
}
