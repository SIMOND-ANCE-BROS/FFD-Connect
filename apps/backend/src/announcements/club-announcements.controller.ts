import {
  Body,
  Controller,
  Get,
  Post,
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
  simulatedClubAnnouncements,
} from "../auth/store-review/store-review-responses";
import { ApiCommonErrorResponses } from "../common/decorators/api-error-responses.decorator";
import { PaginationParamsDto } from "../common/dto/pagination-params.dto";
import { ClubAnnouncementsService } from "./club-announcements.service";
import {
  ClubAnnouncementDto,
  ClubAnnouncementsPageDto,
  SendClubAnnouncementDto,
} from "./dto/club-announcement.dto";

/** Announcements a club sends to its own members (#646). */
@ApiTags("club-announcements")
@ApiCommonErrorResponses()
@ApiBearerAuth("JWT-auth")
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(UserRole.CLUB)
@Controller("club-announcements")
export class ClubAnnouncementsController {
  constructor(private readonly service: ClubAnnouncementsService) {}

  @StoreReviewRead(simulatedClubAnnouncements)
  @Get()
  @ApiOperation({
    summary: "Annonces envoyées par mon club, la plus récente d'abord",
  })
  @ApiResponse({ status: 200, type: ClubAnnouncementsPageDto })
  list(
    @Request() req: RequestWithUser,
    @Query() query: PaginationParamsDto,
  ): Promise<ClubAnnouncementsPageDto> {
    return this.service.list(req.user.userId, query);
  }

  @StoreReviewSimulation(simulatedClubAnnouncement)
  @Post()
  // Speaks for the club: never from a support session.
  @UseGuards(NoImpersonationGuard)
  @ApiOperation({
    summary: "Envoyer une annonce aux membres de mon club",
    description:
      "Centre de notifications de chaque membre, et push selon ses préférences.",
  })
  @ApiResponse({ status: 201, type: ClubAnnouncementDto })
  @ApiResponse({
    status: 400,
    description: "Texte invalide, aucun membre ou limite de 24 heures atteinte",
  })
  @ApiResponse({ status: 409, description: "Annonce déjà envoyée" })
  send(
    @Request() req: RequestWithUser,
    @Body() dto: SendClubAnnouncementDto,
  ): Promise<ClubAnnouncementDto> {
    return this.service.send(req.user.userId, dto);
  }
}
