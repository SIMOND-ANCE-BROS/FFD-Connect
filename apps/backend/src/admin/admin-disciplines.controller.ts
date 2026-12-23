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
import { AdminDisciplinesService } from "./admin-disciplines.service";
import {
  AdminDisciplineCatalogDto,
  CreateDanceDomainDto,
  CreateDisciplineDto,
  UpdateDanceDomainDto,
  UpdateDisciplineDto,
} from "./dto/admin-disciplines.dto";

/**
 * Catalog of dance domains and disciplines, back-office side (ADR-0026,
 * #1027). Admins only. Every write answers the whole catalog: a move changes
 * the rank of the other rows too.
 */
@ApiTags("admin")
@ApiCommonErrorResponses()
@ApiBearerAuth("JWT-auth")
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(UserRole.ADMIN)
@Controller("admin")
export class AdminDisciplinesController {
  constructor(private readonly service: AdminDisciplinesService) {}

  @Get("disciplines")
  @ApiOperation({
    summary: "Référentiel complet, disciplines désactivées comprises",
  })
  @ApiResponse({ status: 200, type: AdminDisciplineCatalogDto })
  getCatalog(): Promise<AdminDisciplineCatalogDto> {
    return this.service.getCatalog();
  }

  @Post("dance-domains")
  @ApiOperation({ summary: "Ajouter un domaine de danse" })
  @ApiResponse({ status: 201, type: AdminDisciplineCatalogDto })
  createDomain(
    @Body() dto: CreateDanceDomainDto,
    @Req() req: RequestWithUser,
  ): Promise<AdminDisciplineCatalogDto> {
    return this.service.createDomain(req.user.userId, dto);
  }

  @Patch("dance-domains/:id")
  @ApiOperation({
    summary: "Renommer ou déplacer un domaine, choisir ses capacités",
  })
  @ApiParam({ name: "id", format: "uuid" })
  @ApiResponse({ status: 200, type: AdminDisciplineCatalogDto })
  updateDomain(
    @Param("id", ParseUUIDPipe) id: string,
    @Body() dto: UpdateDanceDomainDto,
    @Req() req: RequestWithUser,
  ): Promise<AdminDisciplineCatalogDto> {
    return this.service.updateDomain(req.user.userId, id, dto);
  }

  @Delete("dance-domains/:id")
  @HttpCode(200)
  @ApiOperation({ summary: "Supprimer un domaine sans discipline" })
  @ApiParam({ name: "id", format: "uuid" })
  @ApiResponse({ status: 200, type: AdminDisciplineCatalogDto })
  deleteDomain(
    @Param("id", ParseUUIDPipe) id: string,
    @Req() req: RequestWithUser,
  ): Promise<AdminDisciplineCatalogDto> {
    return this.service.deleteDomain(req.user.userId, id);
  }

  @Post("disciplines")
  @ApiOperation({ summary: "Ajouter une discipline à un domaine" })
  @ApiResponse({ status: 201, type: AdminDisciplineCatalogDto })
  createDiscipline(
    @Body() dto: CreateDisciplineDto,
    @Req() req: RequestWithUser,
  ): Promise<AdminDisciplineCatalogDto> {
    return this.service.createDiscipline(req.user.userId, dto);
  }

  @Patch("disciplines/:id")
  @ApiOperation({
    summary: "Renommer, déplacer, désactiver une discipline ou ses alias",
  })
  @ApiParam({ name: "id", format: "uuid" })
  @ApiResponse({ status: 200, type: AdminDisciplineCatalogDto })
  updateDiscipline(
    @Param("id", ParseUUIDPipe) id: string,
    @Body() dto: UpdateDisciplineDto,
    @Req() req: RequestWithUser,
  ): Promise<AdminDisciplineCatalogDto> {
    return this.service.updateDiscipline(req.user.userId, id, dto);
  }

  @Delete("disciplines/:id")
  @HttpCode(200)
  @ApiOperation({
    summary: "Supprimer une discipline jamais utilisée",
    description:
      "409 dès qu'un club ou un danseur y est lié, ou si le code en dépend : la désactiver.",
  })
  @ApiParam({ name: "id", format: "uuid" })
  @ApiResponse({ status: 200, type: AdminDisciplineCatalogDto })
  deleteDiscipline(
    @Param("id", ParseUUIDPipe) id: string,
    @Req() req: RequestWithUser,
  ): Promise<AdminDisciplineCatalogDto> {
    return this.service.deleteDiscipline(req.user.userId, id);
  }
}
