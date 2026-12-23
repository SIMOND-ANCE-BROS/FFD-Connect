import {
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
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
import {
  ClubDisciplinesDto,
  SetClubDisciplinesDto,
} from "../disciplines/dto/club-disciplines.dto";
import { AdminClubDisciplinesService } from "./admin-club-disciplines.service";

/** Disciplines of a club, back-office side (ADR-0026, #1025). Admins only. */
@ApiTags("admin")
@ApiCommonErrorResponses()
@ApiBearerAuth("JWT-auth")
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(UserRole.ADMIN)
@Controller("admin/clubs/:id/disciplines")
export class AdminClubDisciplinesController {
  constructor(private readonly service: AdminClubDisciplinesService) {}

  @Get()
  @ApiOperation({ summary: "Disciplines et capacités d'un club" })
  @ApiParam({ name: "id", format: "uuid" })
  @ApiResponse({ status: 200, type: ClubDisciplinesDto })
  getClubDisciplines(
    @Param("id", ParseUUIDPipe) id: string,
  ): Promise<ClubDisciplinesDto> {
    return this.service.get(id);
  }

  @Put()
  @ApiOperation({ summary: "Remplacer les disciplines d'un club" })
  @ApiParam({ name: "id", format: "uuid" })
  @ApiResponse({ status: 200, type: ClubDisciplinesDto })
  @ApiResponse({
    status: 400,
    description: "Liste vide, discipline inconnue ou inactive",
  })
  setClubDisciplines(
    @Param("id", ParseUUIDPipe) id: string,
    @Body() dto: SetClubDisciplinesDto,
    @Req() req: RequestWithUser,
  ): Promise<ClubDisciplinesDto> {
    return this.service.set(req.user.userId, id, dto.disciplineCodes);
  }
}
