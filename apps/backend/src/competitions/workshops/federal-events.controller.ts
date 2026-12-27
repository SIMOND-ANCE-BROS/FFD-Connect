import { Controller, Get } from "@nestjs/common";
import { ApiOperation, ApiResponse, ApiTags } from "@nestjs/swagger";
import { WorkshopQueryService } from "./workshop-query.service";
import { FederalEventDto } from "./workshop.dto";

/** Events of the federal calendar but the competitions (#1443). Public. */
@ApiTags("federal-events")
@Controller("federal-events")
export class FederalEventsController {
  constructor(private readonly query: WorkshopQueryService) {}

  @Get()
  @ApiOperation({
    summary: "Événements à venir du calendrier fédéral, hors compétitions",
    description:
      "Endpoint public. Titre, type, dates, ville, organisateur et lien, du plus proche au plus lointain, 200 au plus. Ni inscription, ni résultat, aucune donnée personnelle.",
  })
  @ApiResponse({ status: 200, type: [FederalEventDto] })
  findUpcoming(): Promise<FederalEventDto[]> {
    return this.query.findUpcomingEvents();
  }
}
