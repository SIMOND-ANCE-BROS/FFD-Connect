import { Body, Controller, Get, Put, Request, UseGuards } from "@nestjs/common";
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
import { StoreReviewReadable } from "../auth/store-review/store-review.decorator";
import { ApiCommonErrorResponses } from "../common/decorators/api-error-responses.decorator";
import {
  ClubDisciplinesDto,
  SetClubDisciplinesDto,
} from "../disciplines/dto/club-disciplines.dto";
import { ClubDisciplinesQueryService } from "./club-disciplines.query-service";
import { ClubDisciplinesService } from "./club-disciplines.service";

/** Disciplines offered by the connected user's club (ADR-0026, #1025). */
@ApiTags("clubs")
@ApiCommonErrorResponses()
@Controller("clubs")
@UseGuards(JwtAuthGuard)
@ApiBearerAuth("JWT-auth")
export class ClubDisciplinesController {
  constructor(
    private readonly query: ClubDisciplinesQueryService,
    private readonly service: ClubDisciplinesService,
  ) {}

  @StoreReviewReadable()
  @Get("me/disciplines")
  @ApiOperation({
    summary: "Disciplines et capacités du club de l'utilisateur connecté",
    description:
      "Pour un licencié comme pour un compte club : disciplines du club et fonctionnalités qu'elles activent (union des capacités de leurs domaines). " +
      "Un club qui n'a rien choisi reçoit celles de la danse sportive (`declared` = false).",
  })
  @ApiResponse({ status: 200, type: ClubDisciplinesDto })
  getMyClubDisciplines(
    @Request() req: RequestWithUser,
  ): Promise<ClubDisciplinesDto> {
    return this.query.getMyClubDisciplines(req.user.userId);
  }

  @Put("me/disciplines")
  // Club-wide setting that outlives the session: never from support (#761).
  @UseGuards(NoImpersonationGuard, RolesGuard)
  @Roles(UserRole.CLUB, UserRole.STAFF, UserRole.ADMIN)
  @ApiOperation({
    summary: "Choisir les disciplines du club",
    description:
      "Remplace la liste des disciplines du club. Refusé (403) pendant un accès support (« se connecter en tant que »).",
  })
  @ApiResponse({ status: 200, type: ClubDisciplinesDto })
  @ApiResponse({
    status: 400,
    description:
      "Liste vide, discipline inconnue ou inactive, utilisateur non organisateur ou club non assigné",
  })
  setMyClubDisciplines(
    @Request() req: RequestWithUser,
    @Body() body: SetClubDisciplinesDto,
  ): Promise<ClubDisciplinesDto> {
    return this.service.setMyClubDisciplines(
      req.user.userId,
      body.disciplineCodes,
    );
  }
}
