import { Injectable } from "@nestjs/common";
import { PrismaService } from "../../prisma/prisma.service";
import { federalEventSelect, workshopSelect } from "../../utils/prisma-selects";
import { notOver } from "./workshop-period";
import { FederalEventDto, WorkshopDto } from "./workshop.dto";

const MAX_WORKSHOPS = 100;
const MAX_EVENTS = 200;

@Injectable()
export class WorkshopQueryService {
  constructor(private readonly prisma: PrismaService) {}

  /** Every event to come but the competitions, the next one first (#1443). */
  findUpcomingEvents(): Promise<FederalEventDto[]> {
    return this.prisma.workshop.findMany({
      where: notOver(),
      select: federalEventSelect,
      orderBy: [{ startsAt: "asc" }, { id: "asc" }],
      take: MAX_EVENTS,
    });
  }

  /**
   * Workshops to come, the next one first. For the apps installed before
   * #1443, whose « Stages » tab must not show other events.
   */
  findUpcoming(): Promise<WorkshopDto[]> {
    return this.prisma.workshop.findMany({
      where: {
        AND: [
          notOver(),
          {
            OR: [
              { type: null },
              { type: { contains: "stage", mode: "insensitive" } },
            ],
          },
        ],
      },
      select: workshopSelect,
      orderBy: [{ startsAt: "asc" }, { id: "asc" }],
      take: MAX_WORKSHOPS,
    });
  }
}
