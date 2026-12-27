import { PrismaService } from "../../prisma/prisma.service";
import { createMockPrismaService } from "../__mocks__/types";
import {
  CompetitionResultsImportService,
  FEDERATION_ACTOR,
} from "../services/competition-results-import.service";
import { CompetitionSyncService } from "../services/competition-sync.service";
import { WorkshopSyncService } from "../workshops/workshop-sync.service";
import { FederationChangeService } from "./federation-change.service";
import { FederationEntriesService } from "./federation-entries.service";
import { FederationLinkClient } from "./federation-link.client";

describe("FederationChangeService", () => {
  const prisma = createMockPrismaService();
  const link = { isEnabled: jest.fn(), resultsCsv: jest.fn() };
  const sync = { syncCompetition: jest.fn() };
  const entries = { refresh: jest.fn() };
  const results = { importCsv: jest.fn() };
  const workshops = { sync: jest.fn(), isWorkshop: jest.fn() };
  const service = new FederationChangeService(
    prisma as unknown as PrismaService,
    link as unknown as FederationLinkClient,
    sync as unknown as CompetitionSyncService,
    entries as unknown as FederationEntriesService,
    results as unknown as CompetitionResultsImportService,
    workshops as unknown as WorkshopSyncService,
  );

  beforeEach(() => {
    jest.resetAllMocks();
    link.isEnabled.mockReturnValue(true);
    results.importCsv.mockResolvedValue({ created: 1, updated: 0 });
    prisma.competition.findUnique.mockResolvedValue({ id: "c1" });
  });

  it("does nothing once the link is off", async () => {
    link.isEnabled.mockReturnValue(false);
    await service.follow({ competition: "t", what: "calendrier" });
    expect(sync.syncCompetition).not.toHaveBeenCalled();
  });

  it("reads the one competition that changed", async () => {
    await service.follow({ competition: "t", what: "calendrier" });
    expect(sync.syncCompetition).toHaveBeenCalledWith("/federal_actions/t");
    expect(entries.refresh).not.toHaveBeenCalled();
  });

  it("creates no competition when the calendar could not be read", async () => {
    prisma.competition.findUnique.mockResolvedValue(null);
    workshops.sync.mockResolvedValue(null);
    workshops.isWorkshop.mockResolvedValue(false);
    await expect(
      service.follow({ competition: "s", what: "calendrier" }),
    ).rejects.toThrow("calendar not read");
    expect(sync.syncCompetition).not.toHaveBeenCalled();
  });

  it("does not turn a workshop into a competition (#1344)", async () => {
    prisma.competition.findUnique.mockResolvedValue(null);
    workshops.isWorkshop.mockResolvedValue(true);
    await service.follow({ competition: "s", what: "calendrier" });
    expect(workshops.sync).toHaveBeenCalled();
    expect(workshops.isWorkshop).toHaveBeenCalledWith("/federal_actions/s");
    expect(sync.syncCompetition).not.toHaveBeenCalled();
  });

  it("reads a competition it did not have before its entries", async () => {
    prisma.competition.findUnique.mockResolvedValue(null);
    await service.follow({ competition: "t", what: "inscriptions" });
    expect(sync.syncCompetition).toHaveBeenCalled();
    expect(entries.refresh).toHaveBeenCalledWith("t");
  });

  it("imports the results as the extranet, without an account", async () => {
    link.resultsCsv.mockResolvedValue("epreuve;tour\nx;Finale\n");
    await service.follow({ competition: "t", what: "resultats" });
    expect(results.importCsv).toHaveBeenCalledWith(
      "c1",
      "epreuve;tour\nx;Finale\n",
      FEDERATION_ACTOR,
    );
  });

  it("waits while no final is closed", async () => {
    link.resultsCsv.mockResolvedValue("epreuve;tour\n");
    await service.follow({ competition: "t", what: "resultats" });
    expect(results.importCsv).not.toHaveBeenCalled();
  });
});
