import {
  Body,
  Controller,
  Get,
  Post,
  Query,
  Req,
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
import { ApiCommonErrorResponses } from "../common/decorators/api-error-responses.decorator";
import { PaginationParamsDto } from "../common/dto/pagination-params.dto";
import { AdminAnnouncementsService } from "./admin-announcements.service";
import {
  AnnouncementAudienceCountDto,
  AnnouncementAudienceDto,
  AnnouncementDto,
  AnnouncementsPageDto,
  SendAnnouncementDto,
} from "./dto/admin-announcements.dto";

/** Announcements sent from the back-office (#648). Admins only. */
@ApiTags("admin")
@ApiCommonErrorResponses()
@ApiBearerAuth("JWT-auth")
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(UserRole.ADMIN)
@Controller("admin/announcements")
export class AdminAnnouncementsController {
  constructor(private readonly service: AdminAnnouncementsService) {}

  @Get()
  @ApiOperation({ summary: "Historique des annonces, la plus récente d'abord" })
  @ApiResponse({ status: 200, type: AnnouncementsPageDto })
  list(@Query() query: PaginationParamsDto): Promise<AnnouncementsPageDto> {
    return this.service.list(query);
  }

  @Get("audience")
  @ApiOperation({ summary: "Nombre de destinataires d'une cible" })
  @ApiResponse({ status: 200, type: AnnouncementAudienceCountDto })
  @ApiResponse({
    status: 404,
    description: "Discipline, club ou comité introuvable",
  })
  countAudience(
    @Query() query: AnnouncementAudienceDto,
  ): Promise<AnnouncementAudienceCountDto> {
    return this.service.countAudience(query);
  }

  @Post()
  @ApiOperation({
    summary: "Envoyer une annonce (centre de notifications et push)",
  })
  @ApiResponse({ status: 201, type: AnnouncementDto })
  @ApiResponse({
    status: 400,
    description: "Cible vide ou trop large, texte invalide",
  })
  @ApiResponse({ status: 409, description: "Annonce déjà envoyée" })
  send(
    @Body() dto: SendAnnouncementDto,
    @Req() req: RequestWithUser,
  ): Promise<AnnouncementDto> {
    return this.service.send(req.user.userId, dto);
  }
}
