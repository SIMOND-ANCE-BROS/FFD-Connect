import {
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
  ApiProduces,
  ApiResponse,
  ApiTags,
} from "@nestjs/swagger";
import { UserRole } from "@prisma/client";
import type { Response } from "express";
import { Roles } from "../auth/decorators/roles.decorator";
import { RolesGuard } from "../auth/guards/roles.guard";
import type { RequestWithUser } from "../auth/interfaces/jwt-payload.interface";
import { JwtAuthGuard } from "../auth/jwt-auth.guard";
import { simulatedEmptyPage } from "../auth/store-review/store-review-responses";
import { StoreReviewRead } from "../auth/store-review/store-review.decorator";
import { ApiCommonErrorResponses } from "../common/decorators/api-error-responses.decorator";
import { RENEWAL_DOCUMENT_HEADERS } from "../licenses/admin-license-renewals.controller";
import {
  AdminPartnerPhotosPageDto,
  AdminPartnerReportDetailDto,
  AdminPartnerReportsPageDto,
  ListPartnerReportsQueryDto,
  PartnerModerationPageQueryDto,
} from "./dto/partner-search-moderation.dto";
import { PartnerSearchModerationService } from "./partner-search-moderation.service";

/** Photos to accept and reports to decide (#8). Guards on the CLASS. */
@ApiTags("admin")
@ApiCommonErrorResponses()
@ApiBearerAuth("JWT-auth")
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(UserRole.ADMIN)
@Controller("admin/partner-search")
export class AdminPartnerSearchController {
  constructor(private readonly moderation: PartnerSearchModerationService) {}

  @StoreReviewRead(simulatedEmptyPage)
  @Get("photos")
  @ApiOperation({ summary: "Photos en attente, plus anciennes d'abord" })
  @ApiResponse({ status: 200, type: AdminPartnerPhotosPageDto })
  photos(
    @Query() query: PartnerModerationPageQueryDto,
  ): Promise<AdminPartnerPhotosPageDto> {
    return this.moderation.listPhotos(query);
  }

  @Get("photos/:id/file")
  @ApiOperation({
    summary: "Voir une photo",
    description: "Jamais mise en cache. Tracé (PARTNER_PHOTO_VIEW).",
  })
  @ApiProduces("image/jpeg")
  @ApiResponse({
    status: 200,
    content: {
      "image/jpeg": { schema: { type: "string", format: "binary" } },
    },
  })
  async photoFile(
    @Param("id", ParseUUIDPipe) id: string,
    @Req() req: RequestWithUser,
    @Res({ passthrough: true }) res: Response,
  ): Promise<StreamableFile> {
    const file = await this.moderation.openPhoto(req.user.userId, id);
    for (const [name, value] of Object.entries(RENEWAL_DOCUMENT_HEADERS)) {
      res.setHeader(name, value);
    }
    return new StreamableFile(file.stream, {
      type: file.contentType,
      disposition: "inline",
    });
  }

  @Post("photos/:id/approve")
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: "Accepter une photo (elle devient visible)" })
  @ApiResponse({ status: 204 })
  @ApiResponse({ status: 409, description: "Photo déjà traitée" })
  approvePhoto(
    @Param("id", ParseUUIDPipe) id: string,
    @Req() req: RequestWithUser,
  ): Promise<void> {
    return this.moderation.approvePhoto(req.user.userId, id);
  }

  @Post("photos/:id/reject")
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({
    summary: "Refuser une photo, ou retirer une photo acceptée",
    description: "Le fichier est effacé.",
  })
  @ApiResponse({ status: 204 })
  @ApiResponse({ status: 409, description: "Photo déjà refusée" })
  rejectPhoto(
    @Param("id", ParseUUIDPipe) id: string,
    @Req() req: RequestWithUser,
  ): Promise<void> {
    return this.moderation.rejectPhoto(req.user.userId, id);
  }

  @StoreReviewRead(simulatedEmptyPage)
  @Get("reports")
  @ApiOperation({ summary: "Signalements (par défaut : à traiter)" })
  @ApiResponse({ status: 200, type: AdminPartnerReportsPageDto })
  reports(
    @Query() query: ListPartnerReportsQueryDto,
  ): Promise<AdminPartnerReportsPageDto> {
    return this.moderation.listReports(query);
  }

  @Get("reports/:id")
  @ApiOperation({
    summary: "Détail d'un signalement",
    description:
      "Avec les messages copiés au moment du signalement. Tracé (PARTNER_REPORT_VIEW).",
  })
  @ApiResponse({ status: 200, type: AdminPartnerReportDetailDto })
  report(
    @Param("id", ParseUUIDPipe) id: string,
    @Req() req: RequestWithUser,
  ): Promise<AdminPartnerReportDetailDto> {
    return this.moderation.report(req.user.userId, id);
  }

  @Post("reports/:id/dismiss")
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: "Classer un signalement sans suite" })
  @ApiResponse({ status: 204 })
  @ApiResponse({ status: 409, description: "Signalement déjà traité" })
  dismiss(
    @Param("id", ParseUUIDPipe) id: string,
    @Req() req: RequestWithUser,
  ): Promise<void> {
    return this.moderation.dismissReport(req.user.userId, id);
  }

  @Post("reports/:id/suspend")
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({
    summary: "Suspendre l'accès de la personne signalée",
    description:
      "Uniquement à la recherche de partenaire : le reste de l'application ne change pas.",
  })
  @ApiResponse({ status: 204 })
  @ApiResponse({ status: 409, description: "Signalement déjà traité" })
  suspend(
    @Param("id", ParseUUIDPipe) id: string,
    @Req() req: RequestWithUser,
  ): Promise<void> {
    return this.moderation.suspend(req.user.userId, id);
  }

  @Post("reports/:id/lift-suspension")
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: "Rendre l'accès à la personne signalée" })
  @ApiResponse({ status: 204 })
  @ApiResponse({ status: 409, description: "Compte non suspendu" })
  liftSuspension(
    @Param("id", ParseUUIDPipe) id: string,
    @Req() req: RequestWithUser,
  ): Promise<void> {
    return this.moderation.liftSuspension(req.user.userId, id);
  }
}
