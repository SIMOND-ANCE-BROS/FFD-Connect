import { Controller, Get, Request, UseGuards } from "@nestjs/common";
import {
  ApiBearerAuth,
  ApiOperation,
  ApiResponse,
  ApiTags,
} from "@nestjs/swagger";
import type { RequestWithUser } from "../auth/interfaces/jwt-payload.interface";
import { JwtAuthGuard } from "../auth/jwt-auth.guard";
import { StoreReviewReadable } from "../auth/store-review/store-review.decorator";
import { ApiCommonErrorResponses } from "../common/decorators/api-error-responses.decorator";
import { MyCapabilitiesDto } from "./dto/my-capabilities.dto";
import { MyCapabilitiesQueryService } from "./my-capabilities.query-service";

/** Capabilities of the connected user (ADR-0026, #1026). */
@ApiTags("disciplines")
@ApiCommonErrorResponses()
@Controller("disciplines/me")
@UseGuards(JwtAuthGuard)
@ApiBearerAuth("JWT-auth")
export class MyCapabilitiesController {
  constructor(private readonly query: MyCapabilitiesQueryService) {}

  @StoreReviewReadable()
  @Get("capabilities")
  @ApiOperation({
    summary: "Fonctionnalités à afficher à l'utilisateur connecté",
    description:
      "Union des capacités des domaines des disciplines de l'utilisateur et de celles de son club. " +
      "Sans aucune discipline déclarée : celles de la danse sportive.",
  })
  @ApiResponse({ status: 200, type: MyCapabilitiesDto })
  async getMyCapabilities(
    @Request() req: RequestWithUser,
  ): Promise<MyCapabilitiesDto> {
    return {
      capabilities: await this.query.getMyCapabilities(req.user.userId),
    };
  }
}
