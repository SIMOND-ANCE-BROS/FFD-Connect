import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  NotFoundException,
} from "@nestjs/common";
import { Test, TestingModule } from "@nestjs/testing";
import { ThrottlerModule } from "@nestjs/throttler";
import { RequestWithUser } from "../auth/interfaces/jwt-payload.interface";
import { PaginationParamsDto } from "../common/dto/pagination-params.dto";
import { ThrottlerUserGuard } from "../common/guards/throttler-user.guard";
import { UserRole } from "@prisma/client";
import { ROLES_KEY } from "../auth/decorators/roles.decorator";
import { RolesGuard } from "../auth/guards/roles.guard";
import { NoImpersonationGuard } from "../auth/no-impersonation.guard";
import { CompetitionsController } from "./competitions.controller";
import { CompetitionAccessService } from "./services/competition-access.service";
import { CompetitionManagementService } from "./services/competition-management.service";
import { CompetitionProgramQueryService } from "./services/competition-program-query.service";
import { CompetitionProgramService } from "./services/competition-program.service";
import { CompetitionQueryService } from "./services/competition-query.service";
import { CompetitionRegistrationService } from "./services/competition-registration.service";
import { CompetitionResultsService } from "./services/competition-results.service";
import { CompetitionResultsImportService } from "./services/competition-results-import.service";
import { CompetitionTopTurnierImportService } from "./services/competition-topturnier-import.service";
import { CompetitionCheckInListService } from "./services/competition-checkin-list.service";
import { CompetitionTopTurnierUrlImportService } from "./services/competition-topturnier-url-import.service";
import type { CompetitionResultDto } from "./dto/competition-result.dto";
import { ImportTopTurnierUrlDto } from "./dto/results-import.dto";
import { plainToInstance } from "class-transformer";
import { validate } from "class-validator";

describe("CompetitionsController", () => {
  let controller: CompetitionsController;
  let queryService: jest.Mocked<CompetitionQueryService>;
  let registrationService: jest.Mocked<CompetitionRegistrationService>;
  let resultsService: jest.Mocked<CompetitionResultsService>;
  let managementService: jest.Mocked<CompetitionManagementService>;

  const mockQueryService = {
    findAll: jest.fn(),
    findActiveCompetition: jest.fn(),
    findOne: jest.fn(),
    findOneForUser: jest.fn(),
    findOrganizedByClub: jest.fn(),
    countPendingRegistrationsForClub: jest.fn(),
  };

  const mockRegistrationService = {
    register: jest.fn(),
    unregister: jest.fn(),
    registerMember: jest.fn(),
    unregisterMember: jest.fn(),
    confirmRegistration: jest.fn(),
    getPendingRegistrationsForClub: jest.fn(),
  };

  const mockResultsService = {
    getResults: jest.fn(),
    getEventRegistrations: jest.fn(),
    getUserRegistrations: jest.fn(),
    checkIn: jest.fn(),
    generateVolunteerToken: jest.fn(),
    checkInAsVolunteer: jest.fn(),
  };

  const mockManagementService = {
    enqueueSyncFFD: jest.fn(),
    getSyncStatus: jest.fn(),
    getRegulationConstants: jest.fn(),
    create: jest.fn(),
    update: jest.fn(),
  };

  const mockAccessService = {
    assertCanManageCheckIn: jest.fn(),
    assertCanManageCompetition: jest.fn(),
    assertCanManageResults: jest.fn(),
    organizerForNewCompetition: jest.fn(),
  };

  const mockProgramQueryService = { getProgram: jest.fn() };
  const mockProgramService = { replaceProgram: jest.fn() };
  const mockResultsImportService = {
    importCsv: jest.fn(),
    deleteEventResults: jest.fn(),
  };
  const mockTopTurnierImportService = { importArchive: jest.fn() };
  const mockTopTurnierUrlImportService = { importUrl: jest.fn() };

  const req = (userId: string, role = "LICENSEE") =>
    ({ user: { userId, role } }) as any as RequestWithUser;

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      imports: [ThrottlerModule.forRoot([{ ttl: 60_000, limit: 100 }])],
      controllers: [CompetitionsController],
      providers: [
        { provide: CompetitionQueryService, useValue: mockQueryService },
        {
          provide: CompetitionRegistrationService,
          useValue: mockRegistrationService,
        },
        { provide: CompetitionResultsService, useValue: mockResultsService },
        {
          provide: CompetitionManagementService,
          useValue: mockManagementService,
        },
        { provide: CompetitionAccessService, useValue: mockAccessService },
        {
          provide: CompetitionProgramQueryService,
          useValue: mockProgramQueryService,
        },
        { provide: CompetitionProgramService, useValue: mockProgramService },
        {
          provide: CompetitionResultsImportService,
          useValue: mockResultsImportService,
        },
        {
          provide: CompetitionTopTurnierImportService,
          useValue: mockTopTurnierImportService,
        },
        {
          provide: CompetitionTopTurnierUrlImportService,
          useValue: mockTopTurnierUrlImportService,
        },
        { provide: CompetitionCheckInListService, useValue: {} },
      ],
    })
      .overrideGuard(ThrottlerUserGuard)
      .useValue({ canActivate: () => true })
      .compile();

    controller = module.get<CompetitionsController>(CompetitionsController);
    queryService = module.get(CompetitionQueryService);
    registrationService = module.get(CompetitionRegistrationService);
    resultsService = module.get(CompetitionResultsService);
    managementService = module.get(CompetitionManagementService);
    jest.clearAllMocks();
  });

  describe("findAll", () => {
    it("extracts userId from req.user and forwards pagination to service", async () => {
      const pagination: PaginationParamsDto = { skip: 0, take: 20 };
      const expected = { data: [], meta: { total: 0 } };
      queryService.findAll.mockResolvedValue(expected as any);

      const result = await controller.findAll(req("user123"), pagination);

      expect(queryService.findAll).toHaveBeenCalledWith("user123", pagination);
      expect(result).toBe(expected);
    });

    it("propagates service errors", async () => {
      queryService.findAll.mockRejectedValue(new NotFoundException());
      await expect(controller.findAll(req("user123"), {})).rejects.toThrow(
        NotFoundException,
      );
    });
  });

  describe("getClubCompetitions", () => {
    it("lists the competitions of the caller's club", async () => {
      const competitions = [{ id: "comp-1", title: "Gala du club" }];
      queryService.findOrganizedByClub.mockResolvedValue(competitions as any);

      const result = await controller.getClubCompetitions({
        user: { userId: "club-user", role: "CLUB" },
      } as any);

      expect(queryService.findOrganizedByClub).toHaveBeenCalledWith(
        "club-user",
      );
      expect(result).toBe(competitions);
    });
  });

  describe("countClubPendingRegistrations (#948)", () => {
    it("returns the caller's club pending registrations count", async () => {
      queryService.countPendingRegistrationsForClub.mockResolvedValue({
        count: 501,
      });

      const result = await controller.countClubPendingRegistrations({
        user: { userId: "club-user", role: "CLUB" },
      } as any);

      expect(
        queryService.countPendingRegistrationsForClub,
      ).toHaveBeenCalledWith("club-user");
      expect(result).toEqual({ count: 501 });
    });
  });

  describe("findActive", () => {
    it("delegates to queryService.findActiveCompetition and returns result", async () => {
      const active = { id: "comp-active", name: "Active comp" };
      queryService.findActiveCompetition.mockResolvedValue(active as any);

      const result = await controller.findActive();

      expect(queryService.findActiveCompetition).toHaveBeenCalledTimes(1);
      expect(result).toBe(active);
    });

    it("returns null (no 404) when no competition starts today (#729)", async () => {
      queryService.findActiveCompetition.mockResolvedValue(null);

      await expect(controller.findActive()).resolves.toBeNull();
    });
  });

  describe("findOne", () => {
    it("calls queryService.findOne with the route param id", async () => {
      const competition = { id: "comp1", name: "Test" };
      queryService.findOne.mockResolvedValue(competition as any);

      const result = await controller.findOne("comp1");

      expect(queryService.findOne).toHaveBeenCalledWith("comp1");
      expect(result).toBe(competition);
    });

    it("propagates NotFoundException", async () => {
      queryService.findOne.mockRejectedValue(new NotFoundException());
      await expect(controller.findOne("missing")).rejects.toThrow(
        NotFoundException,
      );
    });
  });

  describe("register", () => {
    it("extracts userId from req.user and calls registrationService.register with all body fields", async () => {
      const body = {
        eventId: "e1",
        partnerName: "Jane",
        coupleAgeGroup: "SENIOR" as any,
        coupleDisciplineLatin: true,
        coupleDisciplineStandard: false,
        partnerUserId: "p1",
        registrantLevel: "BRONZE" as any,
      };
      const registration = { id: "reg1" };
      registrationService.register.mockResolvedValue(registration as any);

      const result = await controller.register("comp1", req("u1"), body);

      expect(registrationService.register).toHaveBeenCalledWith(
        "e1",
        "u1",
        "Jane",
        {
          byOrganizer: false,
          coupleAgeGroup: "SENIOR",
          coupleDisciplineLatin: true,
          coupleDisciplineStandard: false,
          partnerUserId: "p1",
          registrantLevel: "BRONZE",
        },
      );
      expect(result).toBe(registration);
    });

    it("passes undefined optional fields when body only contains eventId", async () => {
      registrationService.register.mockResolvedValue({ id: "reg2" } as any);

      await controller.register("comp1", req("u1"), { eventId: "e1" });

      expect(registrationService.register).toHaveBeenCalledWith(
        "e1",
        "u1",
        undefined,
        {
          byOrganizer: false,
          coupleAgeGroup: undefined,
          coupleDisciplineLatin: undefined,
          coupleDisciplineStandard: undefined,
          partnerUserId: undefined,
          registrantLevel: undefined,
        },
      );
    });

    it("propagates BadRequestException when user is already registered", async () => {
      registrationService.register.mockRejectedValue(
        new BadRequestException("User is already registered to this event"),
      );

      await expect(
        controller.register("comp1", req("u1"), { eventId: "e1" }),
      ).rejects.toThrow(BadRequestException);
    });
  });

  describe("importResults (#652, #690)", () => {
    it("is open to the organising club, STAFF and ADMIN behind the JWT and roles guards", () => {
      const handler = CompetitionsController.prototype.importResults;
      expect(Reflect.getMetadata(ROLES_KEY, handler)).toEqual([
        UserRole.CLUB,
        UserRole.STAFF,
        UserRole.ADMIN,
      ]);
      expect(Reflect.getMetadata("__guards__", handler)).toContain(RolesGuard);
    });

    it("refuses « connecté en tant que » sessions (L5)", () => {
      const handler = CompetitionsController.prototype.importResults;
      expect(Reflect.getMetadata("__guards__", handler)).toContain(
        NoImpersonationGuard,
      );
    });

    it("checks the organiser rule, then forwards the competition id, the CSV text, the author and the dry-run flag", async () => {
      const report = {
        dryRun: true,
        created: 1,
        updated: 0,
        unchanged: 0,
        relinked: 0,
        anonymisedKept: 0,
        linked: 1,
        unlinked: 0,
      };
      mockResultsImportService.importCsv.mockResolvedValue(report);
      const request = req("club-1", "CLUB");

      const result = await controller.importResults(
        "comp1",
        { dryRun: true },
        { csv: "epreuve;tour;classement;couple\nev;F;1;A / B" },
        request,
      );

      expect(mockAccessService.assertCanManageResults).toHaveBeenCalledWith(
        "comp1",
        request.user,
      );
      expect(mockResultsImportService.importCsv).toHaveBeenCalledWith(
        "comp1",
        "epreuve;tour;classement;couple\nev;F;1;A / B",
        request.user,
        { dryRun: true },
      );
      expect(result).toBe(report);
    });

    it("writes by default (no dryRun)", async () => {
      await controller.importResults(
        "comp1",
        {},
        { csv: "x" },
        req("staff-1", "STAFF"),
      );
      expect(mockResultsImportService.importCsv).toHaveBeenCalledWith(
        "comp1",
        "x",
        expect.objectContaining({ userId: "staff-1" }),
        { dryRun: false },
      );
    });

    it("does not import when the caller is not the organiser", async () => {
      mockAccessService.assertCanManageResults.mockRejectedValueOnce(
        new ForbiddenException(),
      );
      await expect(
        controller.importResults(
          "comp1",
          {},
          { csv: "x" },
          req("club-2", "CLUB"),
        ),
      ).rejects.toBeInstanceOf(ForbiddenException);
      expect(mockResultsImportService.importCsv).not.toHaveBeenCalled();
    });
  });

  describe("importTopTurnierResults (#786)", () => {
    const file = (buffer: Buffer) => ({ buffer }) as Express.Multer.File;

    it("has the same actors and guards as the CSV import", () => {
      const handler = CompetitionsController.prototype.importTopTurnierResults;
      expect(Reflect.getMetadata(ROLES_KEY, handler)).toEqual([
        UserRole.CLUB,
        UserRole.STAFF,
        UserRole.ADMIN,
      ]);
      const guards = Reflect.getMetadata("__guards__", handler);
      expect(guards).toContain(RolesGuard);
      expect(guards).toContain(NoImpersonationGuard);
    });

    it("checks the organiser rule, then forwards the archive and the dry-run flag", async () => {
      const report = { dryRun: true, created: 1, events: [] };
      mockTopTurnierImportService.importArchive.mockResolvedValue(report);
      const request = req("club-1", "CLUB");
      const archive = Buffer.from("PK");

      const result = await controller.importTopTurnierResults(
        "comp1",
        { dryRun: true },
        file(archive),
        request,
      );

      expect(mockAccessService.assertCanManageResults).toHaveBeenCalledWith(
        "comp1",
        request.user,
      );
      expect(mockTopTurnierImportService.importArchive).toHaveBeenCalledWith(
        "comp1",
        archive,
        request.user,
        { dryRun: true },
      );
      expect(result).toBe(report);
    });

    it("requires an archive", async () => {
      await expect(
        controller.importTopTurnierResults(
          "comp1",
          {},
          undefined,
          req("staff-1", "STAFF"),
        ),
      ).rejects.toBeInstanceOf(BadRequestException);
      await expect(
        controller.importTopTurnierResults(
          "comp1",
          {},
          file(Buffer.alloc(0)),
          req("staff-1", "STAFF"),
        ),
      ).rejects.toBeInstanceOf(BadRequestException);
      expect(mockTopTurnierImportService.importArchive).not.toHaveBeenCalled();
    });

    it("does not import when the caller is not the organiser", async () => {
      mockAccessService.assertCanManageResults.mockRejectedValueOnce(
        new ForbiddenException(),
      );
      await expect(
        controller.importTopTurnierResults(
          "comp1",
          {},
          file(Buffer.from("PK")),
          req("club-2", "CLUB"),
        ),
      ).rejects.toBeInstanceOf(ForbiddenException);
      expect(mockTopTurnierImportService.importArchive).not.toHaveBeenCalled();
    });
  });

  describe("importTopTurnierUrlResults (#787, temporary)", () => {
    it("is reserved to STAFF and ADMIN (never a club), never impersonated", () => {
      const handler =
        CompetitionsController.prototype.importTopTurnierUrlResults;
      expect(Reflect.getMetadata(ROLES_KEY, handler)).toEqual([
        UserRole.STAFF,
        UserRole.ADMIN,
      ]);
      const guards: unknown[] = Reflect.getMetadata("__guards__", handler);
      expect(guards).toContain(RolesGuard);
      expect(guards).toContain(NoImpersonationGuard);
      expect(guards).toContain(ThrottlerUserGuard);
    });

    it("checks the access, then forwards the URL and the dry-run flag", async () => {
      const report = { dryRun: true, events: [] };
      mockTopTurnierUrlImportService.importUrl.mockResolvedValue(report);
      const request = req("staff-1", "STAFF");
      const url = "https://chairperson.ddsbagnols.com/x/index.htm";

      const result = await controller.importTopTurnierUrlResults(
        "comp1",
        { dryRun: true },
        { url },
        request,
      );

      expect(mockAccessService.assertCanManageResults).toHaveBeenCalledWith(
        "comp1",
        request.user,
      );
      expect(mockTopTurnierUrlImportService.importUrl).toHaveBeenCalledWith(
        "comp1",
        url,
        request.user,
        { dryRun: true },
      );
      expect(result).toBe(report);
    });

    it("does not fetch anything when the access is refused", async () => {
      mockAccessService.assertCanManageResults.mockRejectedValueOnce(
        new ForbiddenException(),
      );
      await expect(
        controller.importTopTurnierUrlResults(
          "comp1",
          {},
          { url: "https://chairperson.ddsbagnols.com/x/" },
          req("staff-1", "STAFF"),
        ),
      ).rejects.toBeInstanceOf(ForbiddenException);
      expect(mockTopTurnierUrlImportService.importUrl).not.toHaveBeenCalled();
    });

    it.each([
      "",
      "not a url",
      "ftp://chairperson.ddsbagnols.com/x/",
      "file:///etc/passwd",
      "chairperson.ddsbagnols.com/x/",
      `https://chairperson.ddsbagnols.com/${"a".repeat(2100)}`,
    ])("the DTO refuses %s", async (url) => {
      const errors = await validate(
        plainToInstance(ImportTopTurnierUrlDto, { url }),
      );
      expect(errors.length).toBeGreaterThan(0);
    });

    it("the DTO accepts an https URL", async () => {
      const errors = await validate(
        plainToInstance(ImportTopTurnierUrlDto, {
          url: "https://chairperson.ddsbagnols.com/2026/x/index.htm",
        }),
      );
      expect(errors).toEqual([]);
    });
  });

  describe("deleteEventResults (#690)", () => {
    it("has the same actors and guards as the import", () => {
      const handler = CompetitionsController.prototype.deleteEventResults;
      expect(Reflect.getMetadata(ROLES_KEY, handler)).toEqual([
        UserRole.CLUB,
        UserRole.STAFF,
        UserRole.ADMIN,
      ]);
      const guards: unknown[] = Reflect.getMetadata("__guards__", handler);
      expect(guards).toContain(RolesGuard);
      expect(guards).toContain(NoImpersonationGuard);
    });

    it("checks the organiser rule, then removes the event's imported results", async () => {
      const report = { deleted: 3, anonymisedKept: 1 };
      mockResultsImportService.deleteEventResults.mockResolvedValue(report);
      const request = req("club-1", "CLUB");

      const result = await controller.deleteEventResults(
        "comp1",
        { eventId: "ev-1" },
        request,
      );

      expect(mockAccessService.assertCanManageResults).toHaveBeenCalledWith(
        "comp1",
        request.user,
      );
      expect(mockResultsImportService.deleteEventResults).toHaveBeenCalledWith(
        "comp1",
        "ev-1",
        request.user,
      );
      expect(result).toBe(report);
    });

    it("deletes nothing for another club", async () => {
      mockAccessService.assertCanManageResults.mockRejectedValueOnce(
        new ForbiddenException(),
      );
      await expect(
        controller.deleteEventResults(
          "comp1",
          { eventId: "ev-1" },
          req("club-2", "CLUB"),
        ),
      ).rejects.toBeInstanceOf(ForbiddenException);
      expect(
        mockResultsImportService.deleteEventResults,
      ).not.toHaveBeenCalled();
    });
  });

  describe("getResults", () => {
    it("calls resultsService.getResults with competitionId and returns result", async () => {
      const results: CompetitionResultDto[] = [];
      resultsService.getResults.mockResolvedValue(results);

      const result = await controller.getResults("comp1");

      expect(resultsService.getResults).toHaveBeenCalledWith("comp1");
      expect(result).toBe(results);
    });

    it("propagates NotFoundException when competition not found", async () => {
      resultsService.getResults.mockRejectedValue(new NotFoundException());
      await expect(controller.getResults("missing")).rejects.toThrow(
        NotFoundException,
      );
    });
  });

  describe("getEventRegistrations", () => {
    it("calls resultsService.getEventRegistrations with eventId", async () => {
      const registrations = [{ id: "reg1" }];
      resultsService.getEventRegistrations.mockResolvedValue(
        registrations as any,
      );

      const result = await controller.getEventRegistrations("evt1");

      expect(resultsService.getEventRegistrations).toHaveBeenCalledWith("evt1");
      expect(result).toBe(registrations);
    });
  });

  describe("unregister", () => {
    it("extracts userId from req.user and calls registrationService.unregister", async () => {
      const deleted = { id: "reg1", eventId: "e1", userId: "u1" };
      registrationService.unregister.mockResolvedValue(deleted as any);

      const result = await controller.unregister(req("u1"), { eventId: "e1" });

      expect(registrationService.unregister).toHaveBeenCalledWith(
        "e1",
        "u1",
        {},
      );
      expect(result).toBe(deleted);
    });

    it("propagates NotFoundException when registration not found", async () => {
      registrationService.unregister.mockRejectedValue(new NotFoundException());
      await expect(
        controller.unregister(req("u1"), { eventId: "e1" }),
      ).rejects.toThrow(NotFoundException);
    });
  });

  describe("getUserRegistrations", () => {
    it("calls resultsService.getUserRegistrations with userId from req", async () => {
      const registrations = [{ id: "reg1" }];
      resultsService.getUserRegistrations.mockResolvedValue(
        registrations as any,
      );

      const result = await controller.getUserRegistrations(req("u1"));

      expect(resultsService.getUserRegistrations).toHaveBeenCalledWith("u1");
      expect(result).toBe(registrations);
    });
  });

  describe("checkIn", () => {
    const staff = req("staff1", "STAFF");

    it("is restricted to CLUB, STAFF and ADMIN by RolesGuard", () => {
      const handler = CompetitionsController.prototype.checkIn;
      expect(Reflect.getMetadata(ROLES_KEY, handler)).toEqual([
        UserRole.CLUB,
        UserRole.STAFF,
        UserRole.ADMIN,
      ]);
      expect(Reflect.getMetadata("__guards__", handler)).toContain(RolesGuard);
    });

    it("checks access, then calls resultsService.checkIn with competitionId and qrData", async () => {
      const checkInResult = { success: true, message: "OK" };
      mockAccessService.assertCanManageCheckIn.mockResolvedValue(undefined);
      resultsService.checkIn.mockResolvedValue(checkInResult as any);

      const result = await controller.checkIn(
        "comp1",
        { qrData: "qr-code" },
        staff,
      );

      expect(mockAccessService.assertCanManageCheckIn).toHaveBeenCalledWith(
        "comp1",
        staff.user,
      );
      expect(resultsService.checkIn).toHaveBeenCalledWith(
        "comp1",
        "qr-code",
        undefined,
      );
      expect(result).toBe(checkInResult);
    });

    it("does not check in when the caller may not manage the competition", async () => {
      mockAccessService.assertCanManageCheckIn.mockRejectedValue(
        new ForbiddenException(),
      );

      await expect(
        controller.checkIn("comp1", { qrData: "qr-code" }, req("c1", "CLUB")),
      ).rejects.toThrow(ForbiddenException);
      expect(resultsService.checkIn).not.toHaveBeenCalled();
    });

    it("propagates BadRequestException on invalid QR data", async () => {
      mockAccessService.assertCanManageCheckIn.mockResolvedValue(undefined);
      resultsService.checkIn.mockRejectedValue(
        new BadRequestException("Invalid QR code"),
      );
      await expect(
        controller.checkIn("comp1", { qrData: "bad" }, staff),
      ).rejects.toThrow(BadRequestException);
    });
  });

  describe("generateVolunteerToken", () => {
    it("is restricted to CLUB, STAFF and ADMIN by RolesGuard", () => {
      const handler = CompetitionsController.prototype.generateVolunteerToken;
      expect(Reflect.getMetadata(ROLES_KEY, handler)).toEqual([
        UserRole.CLUB,
        UserRole.STAFF,
        UserRole.ADMIN,
      ]);
      expect(Reflect.getMetadata("__guards__", handler)).toContain(RolesGuard);
    });

    it("checks access, then generates the token", async () => {
      const club = req("club1", "CLUB");
      const token = { id: "vt1", token: "t" };
      mockAccessService.assertCanManageCheckIn.mockResolvedValue(undefined);
      resultsService.generateVolunteerToken.mockResolvedValue(token as any);

      const result = await controller.generateVolunteerToken(
        "comp1",
        { name: "Bénévole" },
        club,
      );

      expect(mockAccessService.assertCanManageCheckIn).toHaveBeenCalledWith(
        "comp1",
        club.user,
      );
      expect(resultsService.generateVolunteerToken).toHaveBeenCalledWith(
        "comp1",
        "Bénévole",
      );
      expect(result).toBe(token);
    });

    it("does not generate a token for a competition the caller does not organize", async () => {
      mockAccessService.assertCanManageCheckIn.mockRejectedValue(
        new ForbiddenException(),
      );

      await expect(
        controller.generateVolunteerToken(
          "comp1",
          { name: "Bénévole" },
          req("club1", "CLUB"),
        ),
      ).rejects.toThrow(ForbiddenException);
      expect(resultsService.generateVolunteerToken).not.toHaveBeenCalled();
    });
  });

  describe("sync (POST /competitions/sync → 202)", () => {
    it("calls managementService.enqueueSyncFFD and returns jobId", async () => {
      managementService.enqueueSyncFFD.mockResolvedValue({
        jobId: "job-1",
      });

      const result = await controller.sync();

      expect(managementService.enqueueSyncFFD).toHaveBeenCalledTimes(1);
      expect(result).toEqual({ jobId: "job-1" });
    });

    it("propagates ConflictException when sync is already in progress", async () => {
      managementService.enqueueSyncFFD.mockRejectedValue(
        new ConflictException("A sync is already in progress"),
      );

      await expect(controller.sync()).rejects.toThrow(ConflictException);
    });
  });

  describe("getSyncStatus (GET /competitions/sync/status)", () => {
    it("returns status from managementService.getSyncStatus", async () => {
      managementService.getSyncStatus.mockResolvedValue({
        status: "completed",
        jobId: "job-1",
      });

      const result = await controller.getSyncStatus();

      expect(managementService.getSyncStatus).toHaveBeenCalledTimes(1);
      expect(result).toEqual({ status: "completed", jobId: "job-1" });
    });

    it("returns idle when no sync has been run", async () => {
      managementService.getSyncStatus.mockResolvedValue({
        status: "idle",
      });

      const result = await controller.getSyncStatus();

      expect((result as { status: string }).status).toBe("idle");
    });
  });

  describe("findOneForUser", () => {
    it("passes competitionId and userId to queryService.findOneForUser", async () => {
      const detail = { id: "comp1", events: [] };
      queryService.findOneForUser.mockResolvedValue(detail as any);

      const result = await controller.findOneForUser("comp1", req("u1"));

      expect(queryService.findOneForUser).toHaveBeenCalledWith("comp1", "u1");
      expect(result).toBe(detail);
    });
  });

  describe("getRegulationConstants", () => {
    it("delegates to managementService.getRegulationConstants", async () => {
      const constants = {
        competitionTypes: [],
        eventKinds: [],
        competitionLevels: [],
      };
      managementService.getRegulationConstants.mockReturnValue(
        constants as any,
      );

      const result = await controller.getRegulationConstants();

      expect(managementService.getRegulationConstants).toHaveBeenCalledTimes(1);
      expect(result).toBe(constants);
    });
  });

  describe("create / update ownership (#381)", () => {
    const body = { title: "T", date: "2026-06-01T10:00:00Z", location: "L" };

    it("creates with the organizer resolved for the caller", async () => {
      mockAccessService.organizerForNewCompetition.mockResolvedValue("Club A");
      mockManagementService.create.mockResolvedValue({ id: "c1" });
      const r = req("club-user", "CLUB");

      await expect(controller.create(body, r)).resolves.toEqual({ id: "c1" });

      expect(mockAccessService.organizerForNewCompetition).toHaveBeenCalledWith(
        r.user,
      );
      expect(mockManagementService.create).toHaveBeenCalledWith(body, "Club A");
    });

    it("checks ownership before updating", async () => {
      mockAccessService.assertCanManageCompetition.mockResolvedValue(undefined);
      mockManagementService.update.mockResolvedValue({ id: "c1" });
      const r = req("club-user", "CLUB");

      await controller.update("c1", { title: "New" }, r);

      expect(mockAccessService.assertCanManageCompetition).toHaveBeenCalledWith(
        "c1",
        r.user,
      );
      expect(mockManagementService.update).toHaveBeenCalledWith("c1", {
        title: "New",
      });
    });

    it("does not update when the caller does not own the competition", async () => {
      mockAccessService.assertCanManageCompetition.mockRejectedValue(
        new ForbiddenException(),
      );

      await expect(
        controller.update("c1", { title: "New" }, req("club-a", "CLUB")),
      ).rejects.toThrow(ForbiddenException);
      expect(mockManagementService.update).not.toHaveBeenCalled();
    });
  });

  describe("programme (#442)", () => {
    const body = {
      events: [
        {
          eventKind: "MAJEURE" as const,
          eventType: "COUPLE" as const,
          category: "Latin",
          ageGroup: "Adulte",
        },
      ],
      schedule: [],
    };

    it("reads the programme once the caller may manage the competition", async () => {
      mockAccessService.assertCanManageCompetition.mockResolvedValue(undefined);
      mockProgramQueryService.getProgram.mockResolvedValue({ events: [] });
      const r = req("club-user", "CLUB");

      await expect(controller.getProgram("c1", r)).resolves.toEqual({
        events: [],
      });
      expect(mockAccessService.assertCanManageCompetition).toHaveBeenCalledWith(
        "c1",
        r.user,
      );
      expect(mockProgramQueryService.getProgram).toHaveBeenCalledWith("c1");
    });

    it("does not read another club's programme", async () => {
      mockAccessService.assertCanManageCompetition.mockRejectedValue(
        new ForbiddenException(),
      );

      await expect(
        controller.getProgram("c1", req("club-b", "CLUB")),
      ).rejects.toThrow(ForbiddenException);
      expect(mockProgramQueryService.getProgram).not.toHaveBeenCalled();
    });

    it("saves the programme after the ownership check", async () => {
      mockAccessService.assertCanManageCompetition.mockResolvedValue(undefined);
      mockProgramService.replaceProgram.mockResolvedValue({ events: [] });
      const r = req("club-user", "CLUB");

      await controller.replaceProgram("c1", body, r);

      expect(mockAccessService.assertCanManageCompetition).toHaveBeenCalledWith(
        "c1",
        r.user,
      );
      expect(mockProgramService.replaceProgram).toHaveBeenCalledWith(
        "c1",
        body,
      );
    });

    it("does not save another club's programme", async () => {
      mockAccessService.assertCanManageCompetition.mockRejectedValue(
        new ForbiddenException(),
      );

      await expect(
        controller.replaceProgram("c1", body, req("club-b", "CLUB")),
      ).rejects.toThrow(ForbiddenException);
      expect(mockProgramService.replaceProgram).not.toHaveBeenCalled();
    });
  });
});
