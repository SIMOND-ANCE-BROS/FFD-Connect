import {
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Request,
  UseGuards,
} from "@nestjs/common";
import { Throttle } from "@nestjs/throttler";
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
  simulatedNoPartnerRequests,
  simulatedPartnerRequest,
} from "../auth/store-review/store-review-responses";
import { ApiCommonErrorResponses } from "../common/decorators/api-error-responses.decorator";
import {
  CreatePartnerRequestDto,
  MyPartnerRequestsDto,
  PartnerRequestCreatedDto,
  PartnerRequestStatusDto,
  RespondPartnerRequestDto,
} from "./dto/partner-request.dto";
import { PartnerRequestQueryService } from "./partner-request-query.service";
import { PartnerRequestService } from "./partner-request.service";

/**
 * Couple requests made by a licensee (#875): the partner is designated by
 * their exact licence number, answers first, then the requester's club
 * validates (`/clubs/me/partner-requests`).
 */
@ApiTags("partner-requests")
@ApiCommonErrorResponses()
@Controller("partner-requests")
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(UserRole.LICENSEE)
@ApiBearerAuth("JWT-auth")
export class PartnerRequestController {
  constructor(
    private readonly partnerRequestService: PartnerRequestService,
    private readonly partnerRequestQueryService: PartnerRequestQueryService,
  ) {}

  @StoreReviewSimulation(simulatedPartnerRequest)
  @Post()
  // Sends the requester's name to the partner: never from a support session.
  @UseGuards(NoImpersonationGuard)
  // On top of the open-request cap: slows down the probing of numbers.
  @Throttle({ default: { ttl: 60000, limit: 10 } })
  @ApiOperation({
    summary: "Demander à former un couple (partenaire par n° de licence)",
    description:
      "Même réponse que le numéro désigne un compte ou non. Idempotent : une demande en cours pour le même numéro (ou le même compte) est renvoyée telle quelle. 400 sans club, pour son propre numéro ou au-delà de 5 demandes en cours. Une demande d'un majeur vers un mineur reçoit la même réponse, mais le mineur n'est pas prévenu (c'est alors le club qui déclare le couple). Refusé (403) pendant un accès support.",
  })
  @ApiResponse({ status: 201, type: PartnerRequestCreatedDto })
  create(
    @Request() req: RequestWithUser,
    @Body() body: CreatePartnerRequestDto,
  ): Promise<PartnerRequestCreatedDto> {
    return this.partnerRequestService.create(
      req.user.userId,
      body.licenseNumber,
    );
  }

  @StoreReviewRead(simulatedNoPartnerRequests)
  @Get("me")
  @ApiOperation({
    summary: "Mes demandes de couple (envoyées et reçues en attente)",
    description:
      "Envoyées : le nom du partenaire n'apparaît qu'une fois qu'il a accepté. Reçues : celles qui attendent ma réponse, sauf si le demandeur est devenu majeur alors que j'étais encore mineur (la demande a pris fin).",
  })
  @ApiResponse({ status: 200, type: MyPartnerRequestsDto })
  getMine(@Request() req: RequestWithUser): Promise<MyPartnerRequestsDto> {
    return this.partnerRequestQueryService.getMine(req.user.userId);
  }

  @Patch(":id/respond")
  // The partner's consent: never from a support session.
  @UseGuards(NoImpersonationGuard)
  @ApiOperation({
    summary: "Accepter ou refuser une demande de couple reçue",
    description:
      "Réservé au partenaire désigné, tant que la demande attend sa réponse (404 sinon). Accepter la transmet au club du demandeur ; si le demandeur a quitté ce club entre-temps, la demande est annulée (CANCELLED) sans notification. Il en va de même, quelle que soit la réponse, si le demandeur est devenu majeur depuis l'envoi alors que le partenaire était encore mineur.",
  })
  @ApiResponse({ status: 200, type: PartnerRequestStatusDto })
  respond(
    @Request() req: RequestWithUser,
    @Param("id", ParseUUIDPipe) id: string,
    @Body() body: RespondPartnerRequestDto,
  ): Promise<PartnerRequestStatusDto> {
    return this.partnerRequestService.respond(
      req.user.userId,
      id,
      body.accepted,
    );
  }

  @Patch(":id/cancel")
  // Same rule as the other actions on a request: not from a support session.
  @UseGuards(NoImpersonationGuard)
  @ApiOperation({
    summary: "Annuler une demande de couple envoyée",
    description:
      "Réservé au demandeur, tant que la demande n'est ni validée ni refusée (404 sinon). Refusé (403) pendant un accès support.",
  })
  @ApiResponse({ status: 200, type: PartnerRequestStatusDto })
  cancel(
    @Request() req: RequestWithUser,
    @Param("id", ParseUUIDPipe) id: string,
  ): Promise<PartnerRequestStatusDto> {
    return this.partnerRequestService.cancel(req.user.userId, id);
  }
}
