import { Injectable, Logger } from "@nestjs/common";
import { PrismaService } from "../../prisma/prisma.service";
import { idOnlySelect } from "../../utils/prisma-selects";
import {
  CompetitionResultsImportService,
  FEDERATION_ACTOR,
} from "../services/competition-results-import.service";
import { CompetitionSyncService } from "../services/competition-sync.service";
import { WorkshopSyncService } from "../workshops/workshop-sync.service";
import { FederationChangeDto, ffdIdOf } from "./federation-change";
import { FederationEntriesService } from "./federation-entries.service";
import { FederationLinkClient } from "./federation-link.client";

/** Follows one change announced by the linked extranet (#1346). */
@Injectable()
export class FederationChangeService {
  private readonly logger = new Logger(FederationChangeService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly link: FederationLinkClient,
    private readonly sync: CompetitionSyncService,
    private readonly entries: FederationEntriesService,
    private readonly results: CompetitionResultsImportService,
    private readonly workshops: WorkshopSyncService,
  ) {}

  async follow({ competition, what }: FederationChangeDto): Promise<void> {
    if (!this.link.isEnabled()) return;
    const known = await this.localId(competition);
    if (!known) {
      // The calendar also announces its workshops, which are no competition.
      const report = await this.workshops.sync();
      if (await this.workshops.isWorkshop(ffdIdOf(competition))) return;
      // Never a competition by default: it would open an entry list and notify.
      if (report === null) {
        throw new Error(
          `Cannot tell what ${competition} is: calendar not read`,
        );
      }
    }
    if (what === "calendrier" || !known) {
      await this.sync.syncCompetition(ffdIdOf(competition));
    }
    if (what === "calendrier") return;
    if (what === "inscriptions") {
      await this.entries.refresh(competition);
      return;
    }
    const id = known ?? (await this.localId(competition));
    const csv = await this.link.resultsCsv(competition);
    // The header alone: no final is closed yet.
    if (!id || !csv || csv.trim().split("\n").length < 2) return;
    const report = await this.results.importCsv(id, csv, FEDERATION_ACTOR);
    this.logger.log(
      `Results of ${competition}: ${report.created} created, ${report.updated} updated`,
    );
  }

  private async localId(competition: string): Promise<string | null> {
    const found = await this.prisma.competition.findUnique({
      where: { ffdId: ffdIdOf(competition) },
      select: idOnlySelect,
    });
    return found?.id ?? null;
  }
}
