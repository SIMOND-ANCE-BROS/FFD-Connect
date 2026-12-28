import { Controller, Get, Query, UseGuards } from "@nestjs/common";
import {
  ApiBearerAuth,
  ApiOperation,
  ApiResponse,
  ApiTags,
} from "@nestjs/swagger";
import { UserRole } from "@prisma/client";
import { Roles } from "../auth/decorators/roles.decorator";
import { RolesGuard } from "../auth/guards/roles.guard";
import { JwtAuthGuard } from "../auth/jwt-auth.guard";
import { StoreReviewRead } from "../auth/store-review/store-review.decorator";
import { ApiCommonErrorResponses } from "../common/decorators/api-error-responses.decorator";
import { AdminSearchQueryService } from "./admin-search.query-service";
import {
  AdminSearchQueryDto,
  AdminSearchResultDto,
} from "./dto/admin-search.dto";

/** Guards and role on the CLASS, like AdminController. */
@ApiTags("admin")
@ApiCommonErrorResponses()
@ApiBearerAuth("JWT-auth")
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(UserRole.ADMIN)
@Controller("admin/search")
export class AdminSearchController {
  constructor(private readonly searchQuery: AdminSearchQueryService) {}

  @StoreReviewRead(() => ({ users: [], clubs: [], competitions: [] }))
  @Get()
  @ApiOperation({
    summary: "Rechercher une personne, un club ou une compétition",
    description:
      "Au plus cinq réponses de chaque sorte. Chaque mot saisi doit se retrouver dans la fiche.",
  })
  @ApiResponse({ status: 200, type: AdminSearchResultDto })
  search(@Query() query: AdminSearchQueryDto): Promise<AdminSearchResultDto> {
    return this.searchQuery.search(query.q);
  }
}
