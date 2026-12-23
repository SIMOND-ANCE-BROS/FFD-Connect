import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  Req,
  Res,
  StreamableFile,
  UseGuards,
} from "@nestjs/common";
import {
  ApiBearerAuth,
  ApiOperation,
  ApiParam,
  ApiProduces,
  ApiResponse,
  ApiTags,
} from "@nestjs/swagger";
import { Throttle } from "@nestjs/throttler";
import { UserRole } from "@prisma/client";
import type { Response } from "express";
import { Roles } from "../auth/decorators/roles.decorator";
import { RolesGuard } from "../auth/guards/roles.guard";
import type { RequestWithUser } from "../auth/interfaces/jwt-payload.interface";
import { JwtAuthGuard } from "../auth/jwt-auth.guard";
import { simulatedEmptyPage } from "../auth/store-review/store-review-responses";
import { StoreReviewRead } from "../auth/store-review/store-review.decorator";
import { ApiCommonErrorResponses } from "../common/decorators/api-error-responses.decorator";
import { ThrottlerUserGuard } from "../common/guards/throttler-user.guard";
import { RENEWAL_DOCUMENT_HEADERS } from "./admin-license-renewals.controller";
import {
  AdminLicenseClaimDetailDto,
  AdminLicenseClaimsPageDto,
  ApproveLicenseClaimDto,
  ListLicenseClaimsQueryDto,
  RejectLicenseClaimDto,
} from "./dto/license-claim.dto";
import { LicenseClaimModerationQueryService } from "./license-claim-moderation.query-service";
import { LicenseClaimModerationService } from "./license-claim-moderation.service";

/**
 * Staff queue of the licence proofs (#987, ADR-0027). Guards and role on the
 * CLASS: no route can be exposed by omission.
 */
@ApiTags("admin")
@ApiCommonErrorResponses()
@ApiBearerAuth("JWT-auth")
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(UserRole.ADMIN)
@Controller("admin/license-claims")
export class AdminLicenseClaimsController {
  constructor(
    private readonly query: LicenseClaimModerationQueryService,
    private readonly moderation: LicenseClaimModerationService,
  ) {}

  @StoreReviewRead(simulatedEmptyPage)
  @Get()
  @ApiOperation({
    summary: "File des preuves de licence",
    description:
      "Paginée (take ≤ 50), plus anciens dépôts d'abord. Filtre status (par défaut PENDING).",
  })
  @ApiResponse({ status: 200, type: AdminLicenseClaimsPageDto })
  list(
    @Query() query: ListLicenseClaimsQueryDto,
  ): Promise<AdminLicenseClaimsPageDto> {
    return this.query.list(query);
  }

  @Get(":id")
  @ApiOperation({
    summary: "Détail d'une preuve de licence",
    description:
      "Demande et situation de la licence (libre, libérée, détenue par un autre compte). Consultation tracée (LICENSE_CLAIM_VIEW).",
  })
  @ApiParam({ name: "id", format: "uuid" })
  @ApiResponse({ status: 200, type: AdminLicenseClaimDetailDto })
  @ApiResponse({ status: 404, description: "Demande non trouvée" })
  detail(
    @Param("id", ParseUUIDPipe) id: string,
    @Req() req: RequestWithUser,
  ): Promise<AdminLicenseClaimDetailDto> {
    return this.query.detail(req.user.userId, id);
  }

  @Get(":id/file")
  @UseGuards(ThrottlerUserGuard)
  @Throttle({ default: { ttl: 60_000, limit: 30 } })
  @ApiOperation({
    summary: "Attestation déposée",
    description:
      "Servie en flux authentifié, jamais mise en cache, uniquement tant que la demande est en attente (410 ensuite). Consultation tracée (LICENSE_CLAIM_DOCUMENT_VIEW).",
  })
  @ApiParam({ name: "id", format: "uuid" })
  @ApiProduces("image/jpeg", "image/png", "application/pdf")
  @ApiResponse({
    status: 200,
    description: "Contenu du fichier",
    content: {
      "image/jpeg": { schema: { type: "string", format: "binary" } },
      "image/png": { schema: { type: "string", format: "binary" } },
      "application/pdf": { schema: { type: "string", format: "binary" } },
    },
  })
  @ApiResponse({ status: 404, description: "Fichier introuvable" })
  @ApiResponse({ status: 410, description: "Demande traitée" })
  @ApiResponse({ status: 503, description: "Stockage indisponible" })
  async file(
    @Param("id", ParseUUIDPipe) id: string,
    @Req() req: RequestWithUser,
    @Res({ passthrough: true }) res: Response,
  ): Promise<StreamableFile> {
    const file = await this.query.openDocument(req.user.userId, id);
    for (const [name, value] of Object.entries(RENEWAL_DOCUMENT_HEADERS)) {
      res.setHeader(name, value);
    }
    return new StreamableFile(file.stream, {
      type: file.contentType,
      disposition: "inline",
    });
  }

  @Post(":id/approve")
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: "Accepter une preuve (rattache la licence)",
    description:
      "Rattache la licence au compte. Si un autre compte la détient, `takeOver` doit confirmer qu'elle lui est retirée. L'attestation est effacée. Tracé (LICENSE_CLAIM_APPROVE).",
  })
  @ApiParam({ name: "id", format: "uuid" })
  @ApiResponse({ status: 200, type: AdminLicenseClaimDetailDto })
  @ApiResponse({ status: 403, description: "Demande de l'admin lui-même" })
  @ApiResponse({ status: 404, description: "Demande non trouvée" })
  @ApiResponse({
    status: 409,
    description: "Demande déjà traitée, ou licence détenue sans `takeOver`",
  })
  approve(
    @Param("id", ParseUUIDPipe) id: string,
    @Body() dto: ApproveLicenseClaimDto,
    @Req() req: RequestWithUser,
  ): Promise<AdminLicenseClaimDetailDto> {
    return this.moderation.approve(req.user.userId, id, dto);
  }

  @Post(":id/reject")
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: "Refuser une preuve",
    description:
      "Motif obligatoire, montré au licencié, qui peut envoyer une autre attestation. L'attestation est effacée. Tracé (LICENSE_CLAIM_REJECT).",
  })
  @ApiParam({ name: "id", format: "uuid" })
  @ApiResponse({ status: 200, type: AdminLicenseClaimDetailDto })
  @ApiResponse({ status: 403, description: "Demande de l'admin lui-même" })
  @ApiResponse({ status: 404, description: "Demande non trouvée" })
  @ApiResponse({ status: 409, description: "Demande déjà traitée" })
  reject(
    @Param("id", ParseUUIDPipe) id: string,
    @Body() dto: RejectLicenseClaimDto,
    @Req() req: RequestWithUser,
  ): Promise<AdminLicenseClaimDetailDto> {
    return this.moderation.reject(req.user.userId, id, dto);
  }
}
