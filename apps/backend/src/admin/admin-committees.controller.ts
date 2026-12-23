import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Put,
  Req,
  UseGuards,
} from "@nestjs/common";
import {
  ApiBearerAuth,
  ApiOperation,
  ApiParam,
  ApiResponse,
  ApiTags,
} from "@nestjs/swagger";
import { UserRole } from "@prisma/client";
import { Roles } from "../auth/decorators/roles.decorator";
import { RolesGuard } from "../auth/guards/roles.guard";
import type { RequestWithUser } from "../auth/interfaces/jwt-payload.interface";
import { JwtAuthGuard } from "../auth/jwt-auth.guard";
import { ApiCommonErrorResponses } from "../common/decorators/api-error-responses.decorator";
import { AdminCommitteesService } from "./admin-committees.service";
import {
  AdminCommitteeClubDto,
  AdminCommitteesDto,
  CompetitionCommitteeDto,
  CreateCommitteeDto,
  SetCommitteeClubsDto,
  UpdateCommitteeDto,
} from "./dto/admin-committees.dto";

/**
 * Regional and departmental committees (#649). Admins only. Every write
 * answers the whole list: a move changes the club count of other rows too.
 */
@ApiTags("admin")
@ApiCommonErrorResponses()
@ApiBearerAuth("JWT-auth")
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(UserRole.ADMIN)
@Controller("admin/committees")
export class AdminCommitteesController {
  constructor(private readonly service: AdminCommitteesService) {}

  @Get()
  @ApiOperation({ summary: "Comités régionaux et départementaux" })
  @ApiResponse({ status: 200, type: AdminCommitteesDto })
  list(): Promise<AdminCommitteesDto> {
    return this.service.list();
  }

  @Get("clubs")
  @ApiOperation({ summary: "Tous les clubs et leur comité de rattachement" })
  @ApiResponse({ status: 200, type: [AdminCommitteeClubDto] })
  clubs(): Promise<AdminCommitteeClubDto[]> {
    return this.service.clubs();
  }

  @Get("competitions/:competitionId")
  @ApiOperation({ summary: "Comité organisateur d'une compétition" })
  @ApiParam({ name: "competitionId", format: "uuid" })
  @ApiResponse({ status: 200, type: CompetitionCommitteeDto })
  competitionCommittee(
    @Param("competitionId", ParseUUIDPipe) competitionId: string,
  ): Promise<CompetitionCommitteeDto> {
    return this.service.competitionCommittee(competitionId);
  }

  @Put("competitions/:competitionId")
  @ApiOperation({
    summary: "Choisir ou retirer le comité organisateur d'une compétition",
  })
  @ApiParam({ name: "competitionId", format: "uuid" })
  @ApiResponse({ status: 200, type: CompetitionCommitteeDto })
  setCompetitionCommittee(
    @Param("competitionId", ParseUUIDPipe) competitionId: string,
    @Body() dto: CompetitionCommitteeDto,
    @Req() req: RequestWithUser,
  ): Promise<CompetitionCommitteeDto> {
    return this.service.setCompetitionCommittee(
      req.user.userId,
      competitionId,
      dto.committeeId,
    );
  }

  @Post()
  @ApiOperation({ summary: "Ajouter un comité" })
  @ApiResponse({ status: 201, type: AdminCommitteesDto })
  create(
    @Body() dto: CreateCommitteeDto,
    @Req() req: RequestWithUser,
  ): Promise<AdminCommitteesDto> {
    return this.service.create(req.user.userId, dto);
  }

  @Patch(":id")
  @ApiOperation({ summary: "Renommer un comité ou changer son rattachement" })
  @ApiParam({ name: "id", format: "uuid" })
  @ApiResponse({ status: 200, type: AdminCommitteesDto })
  update(
    @Param("id", ParseUUIDPipe) id: string,
    @Body() dto: UpdateCommitteeDto,
    @Req() req: RequestWithUser,
  ): Promise<AdminCommitteesDto> {
    return this.service.update(req.user.userId, id, dto);
  }

  @Put(":id/clubs")
  @ApiOperation({ summary: "Définir les clubs rattachés à un comité" })
  @ApiParam({ name: "id", format: "uuid" })
  @ApiResponse({ status: 200, type: AdminCommitteesDto })
  setClubs(
    @Param("id", ParseUUIDPipe) id: string,
    @Body() dto: SetCommitteeClubsDto,
    @Req() req: RequestWithUser,
  ): Promise<AdminCommitteesDto> {
    return this.service.setClubs(req.user.userId, id, dto.clubIds);
  }

  @Delete(":id")
  @HttpCode(200)
  @ApiOperation({
    summary: "Supprimer un comité vide",
    description: "409 tant qu'un club ou un comité départemental y est lié.",
  })
  @ApiParam({ name: "id", format: "uuid" })
  @ApiResponse({ status: 200, type: AdminCommitteesDto })
  delete(
    @Param("id", ParseUUIDPipe) id: string,
    @Req() req: RequestWithUser,
  ): Promise<AdminCommitteesDto> {
    return this.service.delete(req.user.userId, id);
  }
}
