import { Injectable } from "@nestjs/common";
import { PrismaService } from "../../prisma/prisma.service";
import { workshopSelect } from "../../utils/prisma-selects";
import { notOver } from "./workshop-period";
import { WorkshopDto } from "./workshop.dto";

const MAX_WORKSHOPS = 100;

@Injectable()
export class WorkshopQueryService {
  constructor(private readonly prisma: PrismaService) {}

  /** Workshops to come, the next one first. */
  findUpcoming(): Promise<WorkshopDto[]> {
    return this.prisma.workshop.findMany({
      where: notOver(),
      select: workshopSelect,
      orderBy: [{ startsAt: "asc" }, { id: "asc" }],
      take: MAX_WORKSHOPS,
    });
  }
}
