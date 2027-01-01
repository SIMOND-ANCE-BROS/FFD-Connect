import { Test, TestingModule } from "@nestjs/testing";
import { PrismaClient } from "@prisma/client";
import { DeepMockProxy, mockDeep } from "jest-mock-extended";
import { PrismaService } from "../prisma/prisma.service";
import { CareerQueryService } from "./career-query.service";

type MockPrisma = DeepMockProxy<PrismaClient>;
const createMock = () => mockDeep<PrismaClient>();

describe("CareerQueryService", () => {
  let service: CareerQueryService;
  let prisma: MockPrisma;
  let module: TestingModule;

  beforeEach(async () => {
    prisma = createMock();

    module = await Test.createTestingModule({
      providers: [
        CareerQueryService,
        { provide: PrismaService, useValue: prisma },
      ],
    }).compile();

    service = module.get<CareerQueryService>(CareerQueryService);
    jest.clearAllMocks();
  });

  afterEach(async () => {
    await module.close();
  });

  it("should be defined", () => {
    expect(service).toBeDefined();
  });

  // ---------------------------------------------------------------------------
  // getSelectionPath (#6)
  // ---------------------------------------------------------------------------
  describe("getSelectionPath", () => {
    const now = new Date("2026-12-25T12:00:00Z");
    const cup = {
      id: "cup",
      title: "Coupe de France Metz",
      date: new Date("2026-11-14T00:00:00Z"),
    };
    const eventOf = (competition: object) => ({
      category: "Latin",
      ageGroup: "Adulte",
      eventType: "COUPLE",
      eventKind: null,
      competition: { majorSubType: null, ...competition },
    });
    const regional = {
      id: "reg",
      title: "Championnat Régional",
      date: new Date("2026-12-05T00:00:00Z"),
    };

    beforeEach(() => {
      prisma.competition.findMany.mockResolvedValue([cup] as never);
      prisma.result.findMany.mockResolvedValue([
        { event: eventOf(cup) },
      ] as never);
    });

    it.each([
      [true, "PLAYED"],
      [false, "REGISTERED"],
    ])(
      "merges results and registrations (checked in: %s → %s)",
      async (checkedIn, regionalStep) => {
        prisma.registration.findMany.mockResolvedValue([
          { checkedIn, event: eventOf(regional) },
        ] as never);

        const selection = await service.getSelectionPath("u1", now);

        expect(selection.season).toBe("2026-2027");
        expect(selection.tracks).toHaveLength(1);
        expect(selection.tracks[0].regional).toBe(regionalStep);
        expect(selection.tracks[0].cups?.latest).toEqual([
          {
            id: "cup",
            title: cup.title,
            date: cup.date.toISOString(),
            step: "PLAYED",
          },
        ]);
      },
    );

    it("reads the last three past cups, and only this season besides them", async () => {
      prisma.registration.findMany.mockResolvedValue([]);
      await service.getSelectionPath("u1", now);

      expect(prisma.competition.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({ date: { lte: now } }),
          take: 3,
        }),
      );
      expect(prisma.registration.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({
            OR: [{ userId: "u1" }, { partnerUserId: "u1" }],
            status: "CONFIRMED",
            event: {
              competition: {
                status: { not: "CANCELLED" },
                OR: [
                  { date: { gte: new Date("2026-08-31T22:00:00Z") } },
                  { id: { in: ["cup"] } },
                ],
              },
            },
          }),
        }),
      );
    });
  });

  // ---------------------------------------------------------------------------
  // getLevelProgress (#6)
  // ---------------------------------------------------------------------------
  describe("getLevelProgress", () => {
    const now = new Date("2026-12-25T12:00:00Z");
    const event = {
      id: "event",
      category: "Latin",
      ageGroup: "Adulte",
      level: "Avancé",
      eventType: "COUPLE",
      eventKind: "CLASSIFICATRICE",
      competition: {
        id: "comp",
        title: "Trophée",
        date: new Date("2026-11-14T00:00:00Z"),
        majorSubType: null,
        competitionType: "NATIONALE",
      },
    };

    it("reads the results, the check-ins and the start of the couple", async () => {
      prisma.user.findUnique.mockResolvedValue({
        competitionLevelLatin: "Avancé",
        competitionLevelStandard: null,
        passportLevelLatin: "ROUGE",
        passportLevelStandard: null,
        disciplines: [],
      } as never);
      prisma.result.findMany.mockResolvedValue([
        { ranking: 1, details: { totalParticipants: 10 }, event },
      ] as never);
      prisma.registration.findMany.mockResolvedValue([{ event }] as never);
      const startDate = new Date("2026-09-01T00:00:00Z");
      prisma.partnership.findFirst.mockResolvedValue({ startDate } as never);

      const progress = await service.getLevelProgress("u1", now);

      expect(progress.tracks).toEqual([
        expect.objectContaining({
          discipline: "Latin",
          nextLevel: "International",
          pointsSince: startDate.toISOString(),
          conditions: [
            { kind: "POINTS", current: 100, target: 750 },
            { kind: "CRITERIUM", current: 0, target: 1 },
            { kind: "PASSPORT", required: "ROUGE", current: 1, target: 1 },
          ],
        }),
      ]);
    });

    it("does not search events without any level", async () => {
      prisma.result.findMany.mockClear();
      prisma.user.findUnique.mockResolvedValue(null);
      const progress = await service.getLevelProgress("u1", now);
      expect(progress.tracks).toEqual([]);
      expect(prisma.result.findMany).not.toHaveBeenCalled();
    });
  });

  // ---------------------------------------------------------------------------
  // getPartnershipsForUser
  // ---------------------------------------------------------------------------
  describe("getPartnershipsForUser", () => {
    it("should return empty array when no partnerships exist", async () => {
      prisma.partnership.findMany.mockResolvedValue([]);

      const result = await service.getPartnershipsForUser("user-1");

      expect(result).toEqual([]);
    });

    it("should map partnerships correctly for user1", async () => {
      const startDate = new Date("2024-01-01");
      prisma.partnership.findMany.mockResolvedValue([
        {
          id: "p-1",
          status: "ACTIVE",
          startDate,
          endDate: null,
          user1Id: "user-1",
          user2Id: "user-2",
          user1: {
            id: "user-1",
            firstName: "Alice",
            lastName: "Martin",
            clubName: "Club A",
          },
          user2: {
            id: "user-2",
            firstName: "Bob",
            lastName: "Dupont",
            clubName: "Club B",
          },
          club: { name: "Club A" },
          secondaryClub: null,
        },
      ] as never);

      const result = await service.getPartnershipsForUser("user-1");

      expect(result).toHaveLength(1);
      expect(result[0]).toMatchObject({
        id: "p-1",
        status: "ACTIVE",
        startDate: startDate.toISOString(),
        endDate: null,
        partner: {
          id: "user-2",
          firstName: "Bob",
          lastName: "Dupont",
          clubName: "Club B",
        },
        clubName: "Club A",
        secondaryClubName: null,
        isCurrent: true,
      });
    });

    it("should pick user1 as partner when userId matches user2Id", async () => {
      const startDate = new Date("2024-06-01");
      prisma.partnership.findMany.mockResolvedValue([
        {
          id: "p-2",
          status: "INACTIVE",
          startDate,
          endDate: new Date("2025-01-01"),
          user1Id: "user-1",
          user2Id: "user-2",
          user1: {
            id: "user-1",
            firstName: "Alice",
            lastName: "Martin",
            clubName: "Club A",
          },
          user2: {
            id: "user-2",
            firstName: "Bob",
            lastName: "Dupont",
            clubName: "Club B",
          },
          club: { name: "Club A" },
          secondaryClub: { name: "Club Secondary" },
        },
      ] as never);

      const result = await service.getPartnershipsForUser("user-2");

      expect(result[0].partner.id).toBe("user-1");
      expect(result[0].secondaryClubName).toBe("Club Secondary");
      expect(result[0].isCurrent).toBe(false);
    });
  });

  // ---------------------------------------------------------------------------
  // getRegistrationsWithCompetition
  // ---------------------------------------------------------------------------
  describe("getRegistrationsWithCompetition", () => {
    it("should return empty array when no registrations exist", async () => {
      prisma.registration.findMany.mockResolvedValue([]);
      prisma.competition.findMany.mockResolvedValue([]);

      const result = await service.getRegistrationsWithCompetition("user-1");

      expect(result).toEqual([]);
      // By competition date, not in the order they were registered (#1476).
      expect(prisma.registration.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          orderBy: [
            { event: { competition: { date: "desc" } } },
            { id: "asc" },
          ],
        }),
      );
    });

    it("should map registrations with competition data", async () => {
      const compDate = new Date("2025-05-01");
      prisma.registration.findMany.mockResolvedValue([
        {
          id: "reg-1",
          status: "CONFIRMED",
          bibNumber: 42,
          partnerName: "Partner Name",
          event: {
            id: "ev-1",
            category: "LATIN",
            ageGroup: "ADULT",
            level: "A",
            competitionId: "comp-1",
          },
        },
      ] as never);
      prisma.competition.findMany.mockResolvedValue([
        {
          id: "comp-1",
          title: "Test Competition",
          date: compDate,
          location: "Paris",
          status: "FINISHED",
        },
      ] as never);

      const result = await service.getRegistrationsWithCompetition("user-1");

      expect(result).toHaveLength(1);
      expect(result[0]).toMatchObject({
        id: "reg-1",
        status: "CONFIRMED",
        bibNumber: 42,
        partnerName: "Partner Name",
        event: { id: "ev-1", category: "LATIN", ageGroup: "ADULT", level: "A" },
        competition: {
          id: "comp-1",
          title: "Test Competition",
          date: compDate.toISOString(),
          location: "Paris",
          status: "FINISHED",
        },
      });
    });

    it("should return empty competition fields when competition is not found", async () => {
      prisma.registration.findMany.mockResolvedValue([
        {
          id: "reg-2",
          status: "PENDING",
          bibNumber: null,
          partnerName: null,
          event: {
            id: "ev-2",
            category: "STANDARD",
            ageGroup: "JUNIOR",
            level: null,
            competitionId: "comp-missing",
          },
        },
      ] as never);
      prisma.competition.findMany.mockResolvedValue([]);

      const result = await service.getRegistrationsWithCompetition("user-1");

      expect(result[0].competition).toEqual({
        id: "",
        title: "",
        date: "",
        location: "",
        status: "",
      });
    });
  });

  // ---------------------------------------------------------------------------
  // getResultsForUser
  // ---------------------------------------------------------------------------
  describe("getResultsForUser", () => {
    it("queries the results the user holds or is the recognised partner of, without the registrations (#652)", async () => {
      prisma.result.findMany.mockResolvedValue([]);
      prisma.competition.findMany.mockResolvedValue([]);

      const result = await service.getResultsForUser("user-1");

      expect(result).toEqual([]);
      expect(prisma.result.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { OR: [{ userId: "user-1" }, { partnerUserId: "user-1" }] },
          take: 1000,
        }),
      );
    });

    it("returns all of the user's results (by userId, no name filter)", async () => {
      const compDate = new Date("2025-01-01");
      prisma.result.findMany.mockResolvedValue([
        {
          id: "res-1",
          eventId: "ev-1",
          round: "FINAL",
          ranking: 1,
          details: { participant: "Alice Martin" },
          event: {
            id: "ev-1",
            category: "LATIN",
            ageGroup: "ADULT",
            competitionId: "comp-1",
          },
        },
        {
          id: "res-2",
          eventId: "ev-1",
          round: "FINAL",
          ranking: 2,
          details: { participant: "Bob Dupont" },
          event: {
            id: "ev-1",
            category: "LATIN",
            ageGroup: "ADULT",
            competitionId: "comp-1",
          },
        },
      ] as never);
      prisma.competition.findMany.mockResolvedValue([
        { id: "comp-1", title: "Comp", date: compDate },
      ] as never);

      const result = await service.getResultsForUser("user-1");

      expect(result).toHaveLength(2);
      expect(result.map((r) => r.id).sort()).toEqual(["res-1", "res-2"]);
      expect(result.find((r) => r.id === "res-1")?.participantLabel).toBe(
        "Alice Martin",
      );
    });

    it("includes results even without details.participant (label null)", async () => {
      prisma.result.findMany.mockResolvedValue([
        {
          id: "res-3",
          eventId: "ev-1",
          round: "SEMIFINAL",
          ranking: 3,
          details: null,
          event: {
            id: "ev-1",
            category: "LATIN",
            ageGroup: "ADULT",
            competitionId: "comp-1",
          },
        },
      ] as never);
      prisma.competition.findMany.mockResolvedValue([]);

      const result = await service.getResultsForUser("user-1");

      expect(result).toHaveLength(1);
      expect(result[0].id).toBe("res-3");
      expect(result[0].participantLabel).toBeNull();
    });

    it("should return results sorted by competition date descending", async () => {
      prisma.result.findMany.mockResolvedValue([
        {
          id: "res-old",
          eventId: "ev-2",
          round: "FINAL",
          ranking: 1,
          details: { participant: "Alice Martin" },
          event: {
            id: "ev-2",
            category: "STANDARD",
            ageGroup: "ADULT",
            competitionId: "comp-2",
          },
        },
        {
          id: "res-new",
          eventId: "ev-1",
          round: "FINAL",
          ranking: 1,
          details: { participant: "Alice Martin" },
          event: {
            id: "ev-1",
            category: "LATIN",
            ageGroup: "ADULT",
            competitionId: "comp-1",
          },
        },
      ] as never);
      prisma.competition.findMany.mockResolvedValue([
        { id: "comp-1", title: "Newer", date: new Date("2025-06-01") },
        { id: "comp-2", title: "Older", date: new Date("2024-01-01") },
      ] as never);

      const result = await service.getResultsForUser("user-1");

      expect(result[0].id).toBe("res-new");
      expect(result[1].id).toBe("res-old");
    });
  });
});
