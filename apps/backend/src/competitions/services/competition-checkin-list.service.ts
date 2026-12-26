import { Injectable, NotFoundException } from "@nestjs/common";
import {
  parisEndOfDay,
  parisStartOfDay,
  toLicenseQrExpiry,
} from "../../licenses/qr/license-qr";
import { PrismaService } from "../../prisma/prisma.service";
import {
  checkInListRegistrationSelect,
  competitionDaysSelect,
} from "../../utils/prisma-selects";
import { CheckInListDto } from "../dto/checkin-list.dto";
import { CompetitionResultsService } from "./competition-results.service";

/** Served from this long before the first day: scanners are prepared the day before. */
const OPENS_BEFORE_MS = 24 * 3600 * 1000;
/** Far above the largest competition; bounds the query. */
export const CHECK_IN_LIST_MAX = 10_000;

export const CHECK_IN_LIST_CLOSED_MESSAGE =
  "La liste d'entrée est disponible de la veille à la fin de la compétition";

/** Entrance list a scanner keeps for when it has no network. */
@Injectable()
export class CompetitionCheckInListService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly results: CompetitionResultsService,
  ) {}

  async getForVolunteer(
    competitionId: string,
    token: string,
  ): Promise<CheckInListDto> {
    await this.results.assertVolunteerLink(competitionId, token);
    return this.get(competitionId);
  }

  /** The caller has checked the right to run this competition's entrance. */
  async get(competitionId: string): Promise<CheckInListDto> {
    const competition = await this.prisma.competition.findUnique({
      where: { id: competitionId },
      select: competitionDaysSelect,
    });
    if (!competition) throw new NotFoundException("Compétition non trouvée");

    const generatedAt = new Date();
    const opensAt =
      parisStartOfDay(toLicenseQrExpiry(competition.date)).getTime() -
      OPENS_BEFORE_MS;
    const expiresAt = parisEndOfDay(
      toLicenseQrExpiry(competition.endDate ?? competition.date),
    );
    if (generatedAt.getTime() < opensAt || generatedAt >= expiresAt) {
      throw new NotFoundException(CHECK_IN_LIST_CLOSED_MESSAGE);
    }

    // Same registrations as the online check-in: confirmed ones, and one paid
    // event is enough to enter.
    const registrations = await this.prisma.registration.findMany({
      where: {
        event: { competitionId },
        status: "CONFIRMED",
        user: { license: { isNot: null } },
      },
      select: checkInListRegistrationSelect,
      take: CHECK_IN_LIST_MAX,
    });
    const paid = new Set<string>();
    const registered = new Set<string>();
    for (const { feePaid, user } of registrations) {
      if (!user.license) continue;
      registered.add(user.license.id);
      if (feePaid) paid.add(user.license.id);
    }
    return {
      paid: [...paid],
      unpaid: [...registered].filter((id) => !paid.has(id)),
      generatedAt,
      expiresAt,
    };
  }
}
