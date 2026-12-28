import { Controller, Get } from "@nestjs/common";
import { ApiOperation, ApiResponse, ApiTags } from "@nestjs/swagger";
import { WorkshopQueryService } from "./workshop-query.service";
import { WorkshopDto } from "./workshop.dto";

/** Workshops of the federal calendar (#1344). Public, like the competitions. */
@ApiTags("workshops")
@Controller("workshops")
export class WorkshopsController {
  constructor(private readonly query: WorkshopQueryService) {}

  @Get()
  @ApiOperation({
    summary: "Stages à venir du calendrier fédéral",
    description:
      "Endpoint public. Titre, dates, ville, organisateur et lien, du plus proche au plus lointain, 100 au plus. Ni inscription, ni résultat, aucune donnée personnelle.",
  })
  @ApiResponse({ status: 200, type: [WorkshopDto] })
  findUpcoming(): Promise<WorkshopDto[]> {
    return this.query.findUpcoming();
  }
}
