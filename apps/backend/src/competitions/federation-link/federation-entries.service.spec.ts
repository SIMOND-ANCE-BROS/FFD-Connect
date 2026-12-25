import { BadRequestException } from "@nestjs/common";
import { PrismaService } from "../../prisma/prisma.service";
import { createMockPrismaService } from "../__mocks__/types";
import { CompetitionCacheService } from "../services/competition-cache.service";
import { FederationEntriesService } from "./federation-entries.service";
import { FederationLinkClient } from "./federation-link.client";

const EVENTS = [
  { id: "lat", category: "Latines", ageGroup: "Adultes", level: "D" },
  { id: "std", category: "Standards", ageGroup: "Adultes", level: "D" },
];
const PAST = new Date(2020, 0, 1);
const registration = (over: object) => ({
  id: "r1",
  eventId: "lat",
  userId: "ana",
  partnerUserId: null,
  status: "CONFIRMED",
  bibNumber: null,
  createdAt: PAST,
  ...over,
});
const entry = (over: object) => ({
  event: "Adultes Latines D",
  licences: ["L-ANA", "L-UNKNOWN"],
  status: "in" as const,
  bib: 0,
  ...over,
});

describe("FederationEntriesService", () => {
  const prisma = createMockPrismaService();
  const link = {
    isEnabled: jest.fn(),
    submitEntry: jest.fn(),
    entryStates: jest.fn(),
  };
  const cache = { invalidateCompetition: jest.fn() };
  const service = new FederationEntriesService(
    prisma as unknown as PrismaService,
    link as unknown as FederationLinkClient,
    cache as unknown as CompetitionCacheService,
  );

  beforeEach(() => {
    jest.resetAllMocks();
    link.isEnabled.mockReturnValue(true);
    prisma.competition.findUnique.mockResolvedValue({
      id: "c1",
      ffdId: "/federal_actions/trial",
      eventsDescription: "Adultes Latines D\nAdultes Standards D",
    });
    prisma.event.findMany.mockResolvedValue(EVENTS);
    prisma.license.findUnique.mockResolvedValue({ number: "L-ANA" });
    prisma.license.findMany.mockResolvedValue([
      { number: "L-ANA", userId: "ana" },
    ]);
    prisma.registration.findMany.mockResolvedValue([]);
  });

  describe("submit", () => {
    const intent = { eventId: "lat", userId: "ana", wanted: true };

    it("leaves everything to the app without a link", async () => {
      link.isEnabled.mockReturnValue(false);
      await expect(service.submit("c1", intent)).resolves.toBeNull();
      expect(prisma.competition.findUnique).not.toHaveBeenCalled();
    });

    it("leaves a competition created in the app alone", async () => {
      prisma.competition.findUnique.mockResolvedValue({
        id: "c1",
        ffdId: null,
      });
      await expect(service.submit("c1", intent)).resolves.toBeNull();
      expect(link.submitEntry).not.toHaveBeenCalled();
    });

    it("sends the extranet's own event name and records its answer", async () => {
      link.submitEntry.mockResolvedValue({ status: "pending", bib: 0 });
      await expect(
        service.submit("c1", { ...intent, partnerName: "Partenaire" }),
      ).resolves.toEqual({ status: "PENDING", bibNumber: null });
      expect(link.submitEntry).toHaveBeenCalledWith("trial", {
        licence: "L-ANA",
        event: "Adultes Latines D",
        wanted: true,
        partnerName: "Partenaire",
      });
    });

    it("asks for a licence before sending anything", async () => {
      prisma.license.findUnique.mockResolvedValue(null);
      await expect(service.submit("c1", intent)).rejects.toThrow(
        BadRequestException,
      );
      expect(link.submitEntry).not.toHaveBeenCalled();
    });

    it("never guesses an event the extranet does not list", async () => {
      prisma.competition.findUnique.mockResolvedValue({
        id: "c1",
        ffdId: "/federal_actions/trial",
        eventsDescription: "Adultes Standards D",
      });
      await expect(service.submit("c1", intent)).rejects.toThrow(
        "n'est pas reconnue",
      );
      expect(link.submitEntry).not.toHaveBeenCalled();
    });
  });

  describe("refresh", () => {
    it("copies an entry made in the extranet for a dancer with an account", async () => {
      link.entryStates.mockResolvedValue([entry({ bib: 11 })]);
      await service.refresh("trial");
      expect(prisma.registration.create).toHaveBeenCalledWith({
        data: {
          eventId: "lat",
          userId: "ana",
          partnerUserId: null,
          status: "CONFIRMED",
          bibNumber: 11,
        },
      });
      expect(cache.invalidateCompetition).toHaveBeenCalledWith("c1", "ana");
    });

    it("ignores dancers without an account", async () => {
      link.entryStates.mockResolvedValue([entry({ licences: ["L-UNKNOWN"] })]);
      await service.refresh("trial");
      expect(prisma.registration.create).not.toHaveBeenCalled();
    });

    it("changes nothing when read twice", async () => {
      prisma.registration.findMany.mockResolvedValue([registration({})]);
      link.entryStates.mockResolvedValue([entry({})]);
      await service.refresh("trial");
      expect(prisma.registration.create).not.toHaveBeenCalled();
      expect(prisma.registration.update).not.toHaveBeenCalled();
    });

    it("gives the bib, and cancels what the extranet withdrew", async () => {
      prisma.registration.findMany.mockResolvedValue([
        registration({}),
        registration({ id: "r2", eventId: "std" }),
      ]);
      link.entryStates.mockResolvedValue([
        entry({ bib: 11 }),
        entry({ event: "Adultes Standards D", status: "out" }),
      ]);
      await service.refresh("trial");
      expect(prisma.registration.update.mock.calls.map(([c]) => c)).toEqual([
        {
          where: { id: "r1" },
          data: { status: "CONFIRMED", bibNumber: 11 },
        },
        { where: { id: "r2" }, data: { status: "CANCELLED" } },
      ]);
    });

    it("keeps an entry made again after a withdrawal", async () => {
      prisma.registration.findMany.mockResolvedValue([registration({})]);
      link.entryStates.mockResolvedValue([entry({}), entry({ status: "out" })]);
      await service.refresh("trial");
      expect(prisma.registration.update).not.toHaveBeenCalled();
    });

    it("never cancels one made in the app while reading, nor on an unknown event", async () => {
      prisma.registration.findMany.mockResolvedValue([
        registration({ createdAt: new Date(Date.now() + 60_000) }),
      ]);
      link.entryStates.mockResolvedValue([]);
      await service.refresh("trial");
      prisma.registration.findMany.mockResolvedValue([registration({})]);
      link.entryStates.mockResolvedValue([entry({ event: "Inconnue" })]);
      await service.refresh("trial");
      expect(prisma.registration.update).not.toHaveBeenCalled();
    });

    it("does nothing when the extranet gives no entries", async () => {
      prisma.registration.findMany.mockResolvedValue([registration({})]);
      link.entryStates.mockResolvedValue(null);
      await service.refresh("trial");
      expect(prisma.registration.update).not.toHaveBeenCalled();
    });
  });
});
