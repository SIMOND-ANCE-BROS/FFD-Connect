import { Controller, Get, Param, ParseIntPipe, Query } from "@nestjs/common";
import { ApiOperation, ApiParam, ApiResponse, ApiTags } from "@nestjs/swagger";
import {
  WdsfEventResponseDto,
  WdsfEventsQueryDto,
  WdsfEventsResponseDto,
  WdsfResultsResponseDto,
} from "../dto/wdsf-events.dto";
import { WdsfEventsQueryService } from "./wdsf-events.query-service";

/**
 * WDSF calendar and rankings (#1185, #1186). Public like the French
 * competitions and their results; the global per-IP limit applies.
 */
@ApiTags("wdsf")
@Controller("wdsf")
export class WdsfEventsController {
  constructor(private readonly query: WdsfEventsQueryService) {}

  @Get("events")
  @ApiOperation({
    summary: "Calendrier international de la WDSF",
    description:
      "Endpoint public. Événements des 90 derniers jours (`past`, du plus récent au plus ancien) ou des 270 prochains (`upcoming`). Lu auprès de la WDSF à la demande, gardé en cache 3 h.",
  })
  @ApiResponse({ status: 200, type: WdsfEventsResponseDto })
  @ApiResponse({ status: 400, description: "Période inconnue" })
  getEvents(
    @Query() { period }: WdsfEventsQueryDto,
  ): Promise<WdsfEventsResponseDto> {
    return this.query.getEvents(period);
  }

  @Get("events/:id")
  @ApiOperation({
    summary: "Un événement de la WDSF et ses épreuves",
    description: "Endpoint public. Aucune donnée personnelle.",
  })
  @ApiParam({ name: "id", example: "8805" })
  @ApiResponse({ status: 200, type: WdsfEventResponseDto })
  @ApiResponse({ status: 404, description: "Événement introuvable" })
  getEvent(@Param("id") id: string): Promise<WdsfEventResponseDto> {
    return this.query.getEvent(id);
  }

  @Get("competitions/:id/results")
  @ApiOperation({
    summary: "Classement d'une épreuve de la WDSF",
    description:
      "Endpoint public. Rang, nom et pays, tels que la WDSF les publie ; ni numéro MIN, ni année de naissance.",
  })
  @ApiParam({ name: "id", type: Number, example: 67873 })
  @ApiResponse({ status: 200, type: WdsfResultsResponseDto })
  @ApiResponse({ status: 404, description: "Classement introuvable" })
  getResults(
    @Param("id", ParseIntPipe) id: number,
  ): Promise<WdsfResultsResponseDto> {
    return this.query.getResults(id);
  }
}
