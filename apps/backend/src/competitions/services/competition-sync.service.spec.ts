import { BadRequestException } from "@nestjs/common";
import { Test, TestingModule } from "@nestjs/testing";
import { HttpService } from "@nestjs/axios";
import {
  AxiosHeaders,
  type AxiosResponse,
  type RawAxiosResponseHeaders,
} from "axios";
import { ConfigService } from "@nestjs/config";
import { Prisma, PrismaClient } from "@prisma/client";
import { DeepMockProxy, mockDeep } from "jest-mock-extended";
import { of, throwError } from "rxjs";
import { CompetitionSyncService } from "./competition-sync.service";
import { FfdApiClient } from "./ffd-api.client";
import { WorkshopSyncService } from "../workshops/workshop-sync.service";
import { CompetitionCacheService } from "./competition-cache.service";
import { CompetitionEventNotificationService } from "./competition-event-notification.service";
import {
  CompetitionEventsDeductionService,
  FfdDocumentTooLargeError,
} from "./competition-events-deduction.service";
import { PrismaService } from "../../prisma/prisma.service";
import { FFDCompetitionItem } from "../interfaces/ffd-competition.interface";

const makeFFDItem = (
  overrides: Partial<FFDCompetitionItem> = {},
): FFDCompetitionItem => ({
  "@id": "/api/competitions/1",
  title: "Test Competition",
  startAt: "2026-06-01T00:00:00Z",
  city: "Paris",
  address1: "1 rue de la Paix",
  zipCode: "75001",
  ...overrides,
});

/** A complete AxiosResponse, as HttpService.get emits it. */
const axiosResponse = <T>({
  data,
  status = 200,
  headers = {},
}: {
  data: T;
  status?: number;
  headers?: RawAxiosResponseHeaders;
}): AxiosResponse<T> => ({
  data,
  status,
  statusText: "",
  headers,
  config: { headers: new AxiosHeaders() },
});

const makeDetailResponse = (item: FFDCompetitionItem) =>
  axiosResponse({ data: item });

const makeListResponse = (items: FFDCompetitionItem[]) =>
  of(axiosResponse({ data: { "hydra:member": items } }));

describe("CompetitionSyncService", () => {
  let service: CompetitionSyncService;
  let ffdApi: FfdApiClient;
  const workshops = { sync: jest.fn() };
  let prisma: DeepMockProxy<PrismaClient>;
  let httpService: jest.Mocked<Pick<HttpService, "get">>;
  let configService: jest.Mocked<Pick<ConfigService, "get">>;
  let cacheService: jest.Mocked<Pick<CompetitionCacheService, "invalidateAll">>;
  let eventNotificationService: jest.Mocked<
    Pick<
      CompetitionEventNotificationService,
      "notifyNewCompetition" | "notifyResultsPublished"
    >
  >;

  let eventsDeductionService: jest.Mocked<
    Pick<CompetitionEventsDeductionService, "deduceForCompetitions">
  >;

  const mockCompetition = { id: "db-comp-1", ffdId: "/api/competitions/1" };

  beforeEach(async () => {
    prisma = mockDeep<PrismaClient>();
    prisma.discipline.findMany.mockResolvedValue([
      { id: "discipline-latin", code: "LATIN" },
      { id: "discipline-standard", code: "STANDARD" },
      { id: "discipline-ten-dance", code: "TEN_DANCE" },
    ] as never);
    // Default: competitions look pre-existing and have no results, so
    // notification dispatch stays quiet unless a test opts in.
    prisma.competition.findUnique.mockResolvedValue(mockCompetition as any);
    prisma.competition.findMany.mockResolvedValue([]);

    httpService = {
      get: jest.fn(),
    };

    configService = {
      get: jest.fn().mockImplementation((key: string) => {
        const config: Record<string, unknown> = {
          "ffd.apiBaseUrl": "https://api.ffd.fr",
          "ffd.apiPath": "/api/competitions",
          "ffd.danceFamilies": "standard",
          "ffd.eventCategory": "competition",
          "ffd.itemsPerPage": 50,
        };
        return config[key] ?? null;
      }),
    };

    cacheService = {
      invalidateAll: jest.fn().mockResolvedValue(undefined),
    };

    eventNotificationService = {
      notifyNewCompetition: jest.fn().mockResolvedValue(undefined),
      notifyResultsPublished: jest.fn().mockResolvedValue(undefined),
    };

    eventsDeductionService = {
      deduceForCompetitions: jest.fn().mockResolvedValue(undefined),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        CompetitionSyncService,
        FfdApiClient,
        { provide: PrismaService, useValue: prisma },
        { provide: HttpService, useValue: httpService },
        { provide: ConfigService, useValue: configService },
        { provide: CompetitionCacheService, useValue: cacheService },
        {
          provide: CompetitionEventNotificationService,
          useValue: eventNotificationService,
        },
        {
          provide: CompetitionEventsDeductionService,
          useValue: eventsDeductionService,
        },
        { provide: WorkshopSyncService, useValue: workshops },
      ],
    }).compile();

    service = module.get<CompetitionSyncService>(CompetitionSyncService);
    ffdApi = module.get(FfdApiClient);
  });

  describe("syncFFDCompetitions", () => {
    it("returns { total, synced, failed } on full success", async () => {
      const items = [
        makeFFDItem({ "@id": "/api/competitions/1", title: "Comp 1" }),
        makeFFDItem({ "@id": "/api/competitions/2", title: "Comp 2" }),
      ];

      httpService.get
        // first call: list
        .mockReturnValueOnce(makeListResponse(items))
        // second call: detail for comp 1
        .mockReturnValueOnce(of(makeDetailResponse(items[0])))
        // third call: detail for comp 2
        .mockReturnValueOnce(of(makeDetailResponse(items[1])));

      prisma.competition.upsert
        .mockResolvedValueOnce({ ...mockCompetition, id: "db-comp-1" } as any)
        .mockResolvedValueOnce({
          ...mockCompetition,
          id: "db-comp-2",
          ffdId: "/api/competitions/2",
        } as any);

      prisma.event.findMany.mockResolvedValue([]);
      prisma.event.createMany.mockResolvedValue({ count: 8 });

      const result = await service.syncFFDCompetitions();

      expect(result).toEqual({ total: 2, synced: 2, failed: 0 });
    });

    it("solves the FFD bot-mitigation redirect chain (JS redirect → 307 → JSON)", async () => {
      const items = [makeFFDItem({ "@id": "/api/competitions/1" })];

      httpService.get
        // 1) un-cookied list hit → JS redirect challenge (HTML) + cookie
        .mockReturnValueOnce(
          of(
            axiosResponse({
              status: 200,
              headers: {
                "content-type": "text/html",
                "set-cookie": ["bot_mitigation_cookie=AAA; Path=/"],
              },
              data: "<script>window.location.href='/redirect_TOKEN====/api/competitions?page=1'</script>",
            }),
          ),
        )
        // 2) the /redirect_ path → 307 back to the resource + validated cookie
        .mockReturnValueOnce(
          of(
            axiosResponse({
              status: 307,
              headers: {
                location: "https://api.ffd.fr/api/competitions?page=1",
                "set-cookie": ["bot_mitigation_cookie=BBB; Path=/"],
              },
              data: "",
            }),
          ),
        )
        // 3) resource now returns the real JSON list
        .mockReturnValueOnce(
          of(
            axiosResponse({
              status: 200,
              headers: { "content-type": "application/ld+json" },
              data: { "hydra:member": items },
            }),
          ),
        )
        // 4) detail (cookie already validated, returns JSON directly)
        .mockReturnValueOnce(of(makeDetailResponse(items[0])));

      prisma.competition.upsert.mockResolvedValueOnce(mockCompetition as any);
      prisma.event.findMany.mockResolvedValue([]);
      prisma.event.createMany.mockResolvedValue({ count: 4 });

      const result = await service.syncFFDCompetitions();

      expect(result).toEqual({ total: 1, synced: 1, failed: 0 });
      // the cookie picked up from the chain is sent on later requests
      const lastCall = httpService.get.mock.calls.at(-1);
      expect(
        (lastCall?.[1] as { headers?: Record<string, string> })?.headers
          ?.Cookie,
      ).toContain("bot_mitigation_cookie=BBB");
    });

    it("calls cacheService.invalidateAll after successful sync", async () => {
      const items = [makeFFDItem()];

      httpService.get
        .mockReturnValueOnce(makeListResponse(items))
        .mockReturnValueOnce(of(makeDetailResponse(items[0])));

      prisma.competition.upsert.mockResolvedValue(mockCompetition as any);
      prisma.event.findMany.mockResolvedValue([]);
      prisma.event.createMany.mockResolvedValue({ count: 4 });

      await service.syncFFDCompetitions();

      expect(cacheService.invalidateAll).toHaveBeenCalledTimes(1);
    });

    it("throws BadRequestException when all competitions fail to sync", async () => {
      const items = [
        makeFFDItem({ "@id": "/api/competitions/1" }),
        makeFFDItem({ "@id": "/api/competitions/2" }),
      ];

      httpService.get
        .mockReturnValueOnce(makeListResponse(items))
        // Both detail calls fail
        .mockReturnValueOnce(throwError(() => new Error("API error")))
        .mockReturnValueOnce(throwError(() => new Error("API error")));

      await expect(service.syncFFDCompetitions()).rejects.toThrow(
        BadRequestException,
      );
    });

    it("does not call invalidateAll when all competitions fail", async () => {
      const items = [makeFFDItem()];

      httpService.get
        .mockReturnValueOnce(makeListResponse(items))
        .mockReturnValueOnce(throwError(() => new Error("API error")));

      await expect(service.syncFFDCompetitions()).rejects.toThrow(
        BadRequestException,
      );

      expect(cacheService.invalidateAll).not.toHaveBeenCalled();
    });

    it("throws BadRequestException when the HttpService list call fails", async () => {
      httpService.get.mockReturnValueOnce(
        throwError(() => new Error("Network timeout")),
      );

      await expect(service.syncFFDCompetitions()).rejects.toThrow(
        BadRequestException,
      );
    });

    it("throws BadRequestException wrapping the original error message on HttpService failure", async () => {
      httpService.get.mockReturnValueOnce(
        throwError(() => new Error("Network timeout")),
      );

      await expect(service.syncFFDCompetitions()).rejects.toThrow(
        /Network timeout/,
      );
    });

    it("returns partial result and does NOT throw when some competitions fail", async () => {
      const items = [
        makeFFDItem({ "@id": "/api/competitions/1", title: "Comp 1" }),
        makeFFDItem({ "@id": "/api/competitions/2", title: "Comp 2" }),
      ];

      httpService.get
        .mockReturnValueOnce(makeListResponse(items))
        // first detail: success
        .mockReturnValueOnce(of(makeDetailResponse(items[0])))
        // second detail: failure
        .mockReturnValueOnce(
          throwError(() => new Error("detail fetch failed")),
        );

      prisma.competition.upsert.mockResolvedValue(mockCompetition as any);
      prisma.event.findMany.mockResolvedValue([]);
      prisma.event.createMany.mockResolvedValue({ count: 4 });

      const result = await service.syncFFDCompetitions();

      expect(result).toEqual({ total: 2, synced: 1, failed: 1 });
    });

    it("calls invalidateAll even with partial failures", async () => {
      const items = [
        makeFFDItem({ "@id": "/api/competitions/1", title: "Comp 1" }),
        makeFFDItem({ "@id": "/api/competitions/2", title: "Comp 2" }),
      ];

      httpService.get
        .mockReturnValueOnce(makeListResponse(items))
        .mockReturnValueOnce(of(makeDetailResponse(items[0])))
        .mockReturnValueOnce(
          throwError(() => new Error("detail fetch failed")),
        );

      prisma.competition.upsert.mockResolvedValue(mockCompetition as any);
      prisma.event.findMany.mockResolvedValue([]);
      prisma.event.createMany.mockResolvedValue({ count: 4 });

      await service.syncFFDCompetitions();

      expect(cacheService.invalidateAll).toHaveBeenCalledTimes(1);
    });

    it("returns total=0, synced=0, failed=0 when the FFD API returns an empty list", async () => {
      httpService.get.mockReturnValueOnce(makeListResponse([]));

      const result = await service.syncFFDCompetitions();

      expect(result).toEqual({ total: 0, synced: 0, failed: 0 });
    });

    it("calls invalidateAll even when the list is empty", async () => {
      httpService.get.mockReturnValueOnce(makeListResponse([]));

      await service.syncFFDCompetitions();

      expect(cacheService.invalidateAll).toHaveBeenCalledTimes(1);
    });

    it("upserts competitions using ffdId as the where clause", async () => {
      const item = makeFFDItem({ "@id": "/api/competitions/99" });

      httpService.get
        .mockReturnValueOnce(makeListResponse([item]))
        .mockReturnValueOnce(of(makeDetailResponse(item)));

      prisma.competition.upsert.mockResolvedValue({
        id: "db-99",
        ffdId: "/api/competitions/99",
      } as any);
      prisma.event.findMany.mockResolvedValue([]);
      prisma.event.createMany.mockResolvedValue({ count: 4 });

      await service.syncFFDCompetitions();

      expect(prisma.competition.upsert).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { ffdId: "/api/competitions/99" },
        }),
      );
    });

    describe("organising club link (#408)", () => {
      const syncOne = async (companyName: string | undefined) => {
        const item = makeFFDItem({
          "@id": "/api/competitions/7",
          company:
            companyName === undefined ? undefined : { name: companyName },
        });
        httpService.get
          .mockReturnValueOnce(makeListResponse([item]))
          .mockReturnValueOnce(of(makeDetailResponse(item)));
        prisma.competition.upsert.mockResolvedValue(mockCompetition as any);
        prisma.event.findMany.mockResolvedValue([]);
        prisma.event.createMany.mockResolvedValue({ count: 4 });
        await service.syncFFDCompetitions();
        const arg = prisma.competition.upsert.mock.calls[0][0] as {
          update: Record<string, unknown>;
          create: Record<string, unknown>;
        };
        return arg;
      };

      it("links the one club named by the FFD organiser, on create and update", async () => {
        prisma.club.findMany.mockResolvedValue([{ id: "club-1" }] as any);

        const arg = await syncOne(" Club Danse Lyon ");

        expect(prisma.club.findMany).toHaveBeenCalledWith(
          expect.objectContaining({
            where: {
              name: { equals: "Club Danse Lyon", mode: "insensitive" },
            },
            take: 2,
          }),
        );
        // Label stored trimmed (#625), so a rename can relabel it.
        expect(arg.update).toMatchObject({
          organizer: "Club Danse Lyon",
          organizerClubId: "club-1",
        });
        expect(arg.create).toMatchObject({ organizerClubId: "club-1" });
      });

      it("unlinks when no club carries the organiser name (organiser changed)", async () => {
        prisma.club.findMany.mockResolvedValue([]);

        const arg = await syncOne("Club Inconnu");

        expect(arg.update).toMatchObject({ organizerClubId: null });
      });

      it("leaves a competition without organiser unlinked, without lookup", async () => {
        const arg = await syncOne(undefined);

        expect(prisma.club.findMany).not.toHaveBeenCalled();
        expect(arg.update).toMatchObject({ organizerClubId: null });
      });

      it("keeps the current link when it still designates one of homonym clubs", async () => {
        prisma.club.findMany.mockResolvedValue([
          { id: "club-x" },
          { id: "club-x-lower" },
        ] as any);
        prisma.competition.findUnique.mockImplementation(((args: {
          select?: Record<string, unknown>;
        }) =>
          Promise.resolve(
            args.select && "organizerClub" in args.select
              ? { organizerClub: { id: "club-x", name: "Club X" } }
              : mockCompetition,
          )) as any);

        const arg = await syncOne("CLUB X");

        expect(arg.update).toMatchObject({ organizerClubId: "club-x" });
      });

      it("never guesses between homonym clubs for an unlinked competition", async () => {
        prisma.club.findMany.mockResolvedValue([
          { id: "club-x" },
          { id: "club-x-lower" },
        ] as any);
        prisma.competition.findUnique.mockImplementation(((args: {
          select?: Record<string, unknown>;
        }) =>
          Promise.resolve(
            args.select && "organizerClub" in args.select
              ? { organizerClub: null }
              : mockCompetition,
          )) as any);

        const arg = await syncOne("Club X");

        expect(arg.update).toMatchObject({ organizerClubId: null });
      });
    });

    it("maps the real FFD programme fields and seeds generic events for registration", async () => {
      const items = [
        makeFFDItem({
          "@id": "/api/competitions/1",
          title: "Comp 1",
          endAt: "2026-06-02T00:00:00Z",
          danceEventDescription: "Standard & Latine, Classificatrices + Opens",
          fileEvents: { path: "/uploads/programme-1.pdf" },
          communicationLink: " www.cergy-danse.com ",
        }),
      ];

      httpService.get
        .mockReturnValueOnce(makeListResponse(items))
        .mockReturnValueOnce(of(makeDetailResponse(items[0])));

      prisma.competition.upsert.mockResolvedValueOnce(mockCompetition as any);
      prisma.event.findMany.mockResolvedValue([]);
      prisma.event.createMany.mockResolvedValue({ count: 4 });
      prisma.competition.findMany.mockResolvedValue([
        { id: mockCompetition.id } as any,
      ]);

      await service.syncFFDCompetitions();

      // only competitions whose programme the club never saved are seeded (#442)
      expect(prisma.competition.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: { in: [mockCompetition.id] }, programEditedAt: null },
        }),
      );
      // real programme info mapped onto the competition
      expect(prisma.competition.upsert).toHaveBeenCalledWith(
        expect.objectContaining({
          create: expect.objectContaining({
            // scheme-less organiser link made openable (#583)
            registrationUrl: "https://www.cergy-danse.com",
            eventsDescription: "Standard & Latine, Classificatrices + Opens",
            programUrl: "/uploads/programme-1.pdf",
          }),
        }),
      );
      // generic events are seeded so licensees can still register in-app
      expect(prisma.event.createMany).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.arrayContaining([
            expect.objectContaining({
              competitionId: mockCompetition.id,
              category: "Standard",
              disciplineId: "discipline-standard",
            }),
            expect.objectContaining({
              category: "Latin",
              disciplineId: "discipline-latin",
            }),
          ]),
        }),
      );
      // …and flagged as generic for the client
      expect(prisma.competition.updateMany).toHaveBeenCalledWith({
        where: { id: { in: [mockCompetition.id] } },
        data: { eventsSource: "GENERIC" },
      });
    });

    it("does not seed a competition whose club saved an empty programme (#442)", async () => {
      const items = [makeFFDItem()];
      httpService.get
        .mockReturnValueOnce(makeListResponse(items))
        .mockReturnValueOnce(of(makeDetailResponse(items[0])));
      prisma.competition.upsert.mockResolvedValueOnce(mockCompetition as any);
      prisma.event.findMany.mockResolvedValue([]);
      // programEditedAt is set: the seedable query finds nothing
      prisma.competition.findMany.mockResolvedValue([]);

      await service.syncFFDCompetitions();

      expect(prisma.event.createMany).not.toHaveBeenCalled();
      expect(prisma.competition.updateMany).not.toHaveBeenCalled();
    });

    it("does not reseed competitions that already have events", async () => {
      const items = [makeFFDItem()];
      httpService.get
        .mockReturnValueOnce(makeListResponse(items))
        .mockReturnValueOnce(of(makeDetailResponse(items[0])));
      prisma.competition.upsert.mockResolvedValueOnce(mockCompetition as any);
      prisma.event.findMany.mockResolvedValue([
        { competitionId: mockCompetition.id } as any,
      ]);

      await service.syncFFDCompetitions();

      expect(prisma.event.createMany).not.toHaveBeenCalled();
      expect(prisma.competition.updateMany).not.toHaveBeenCalled();
    });

    it("hands the synced competitions to the events deduction", async () => {
      const items = [makeFFDItem()];
      httpService.get
        .mockReturnValueOnce(makeListResponse(items))
        .mockReturnValueOnce(of(makeDetailResponse(items[0])));
      prisma.competition.upsert.mockResolvedValueOnce(mockCompetition as any);
      prisma.event.findMany.mockResolvedValue([]);

      await service.syncFFDCompetitions();

      expect(eventsDeductionService.deduceForCompetitions).toHaveBeenCalledWith(
        [mockCompetition.id],
        expect.any(Function),
      );
    });
  });

  describe("trial extranet password", () => {
    const sentTo = (index: number) => {
      const [url, options] = httpService.get.mock.calls[index];
      return { url, headers: options?.headers as Record<string, string> };
    };
    const usePassword = () => {
      const base = configService.get.getMockImplementation() as (
        key: string,
      ) => unknown;
      configService.get.mockImplementation((key: string) =>
        key === "ffd.apiPassword" ? "essai-local" : base(key),
      );
    };
    const pdf = () => axiosResponse({ data: Buffer.from("%PDF") });

    it("sends no Authorization header when no password is set", async () => {
      httpService.get.mockReturnValueOnce(of(pdf()));

      await ffdApi.downloadDocument("https://api.ffd.fr/uploads/c.pdf");

      expect(sentTo(0).headers).not.toHaveProperty("Authorization");
    });

    it("sends the password to the configured origin, never to another one", async () => {
      usePassword();
      httpService.get
        .mockReturnValueOnce(
          of(
            axiosResponse({
              data: Buffer.from(""),
              status: 302,
              headers: { location: "https://elsewhere.example/c.pdf" },
            }),
          ),
        )
        .mockReturnValueOnce(of(pdf()));

      await ffdApi.downloadDocument("https://api.ffd.fr/uploads/c.pdf");

      expect(sentTo(0).headers.Authorization).toBe(
        `Basic ${Buffer.from("ffd-connect:essai-local").toString("base64")}`,
      );
      expect(sentTo(1).url).toBe("https://elsewhere.example/c.pdf");
      expect(sentTo(1).headers).not.toHaveProperty("Authorization");
    });
  });

  describe("downloadFfdDocument", () => {
    const pdf = Buffer.from("%PDF-1.7 circular");

    it("follows the anti-bot redirects and returns the PDF bytes", async () => {
      httpService.get
        .mockReturnValueOnce(
          of(
            axiosResponse({
              status: 200,
              headers: { "set-cookie": ["bot_mitigation_cookie=AAA; Path=/"] },
              data: Buffer.from(
                "<script>window.location.href='/redirect_TOKEN====/uploads/c.pdf'</script>",
              ),
            }),
          ),
        )
        .mockReturnValueOnce(
          of(
            axiosResponse({
              status: 307,
              headers: { location: "https://api.ffd.fr/uploads/c.pdf" },
              data: Buffer.alloc(0),
            }),
          ),
        )
        .mockReturnValueOnce(
          of(axiosResponse({ status: 200, headers: {}, data: pdf })),
        );

      const result = await ffdApi.downloadDocument(
        "https://api.ffd.fr/uploads/c.pdf",
      );

      expect(result.equals(pdf)).toBe(true);
      expect(httpService.get).toHaveBeenLastCalledWith(
        "https://api.ffd.fr/uploads/c.pdf",
        expect.objectContaining({
          responseType: "arraybuffer",
          maxContentLength: 10 * 1024 * 1024,
          timeout: 20_000,
          headers: expect.objectContaining({
            Cookie: "bot_mitigation_cookie=AAA",
          }) as object,
        }),
      );
    });

    it("turns an aborted oversized transfer into FfdDocumentTooLargeError", async () => {
      httpService.get.mockReturnValueOnce(
        throwError(
          () => new Error("maxContentLength size of 10485760 exceeded"),
        ),
      );

      await expect(
        ffdApi.downloadDocument("https://api.ffd.fr/uploads/huge.pdf"),
      ).rejects.toBeInstanceOf(FfdDocumentTooLargeError);
    });

    it("propagates other download errors unchanged", async () => {
      httpService.get.mockReturnValueOnce(
        throwError(() => new Error("socket hang up")),
      );

      await expect(
        ffdApi.downloadDocument("https://api.ffd.fr/uploads/c.pdf"),
      ).rejects.toThrow("socket hang up");
    });

    it("rejects an HTTP error instead of returning the error page", async () => {
      httpService.get.mockReturnValueOnce(
        of(
          axiosResponse({
            status: 404,
            headers: {},
            data: Buffer.from("Not found"),
          }),
        ),
      );

      await expect(
        ffdApi.downloadDocument("https://api.ffd.fr/uploads/missing.pdf"),
      ).rejects.toMatchObject({
        message: expect.stringContaining("HTTP 404"),
        status: 404,
      });
    });

    it("is the downloader given to the events deduction", async () => {
      const items = [makeFFDItem()];
      httpService.get
        .mockReturnValueOnce(makeListResponse(items))
        .mockReturnValueOnce(of(makeDetailResponse(items[0])))
        .mockReturnValueOnce(
          of(axiosResponse({ status: 200, headers: {}, data: pdf })),
        );
      prisma.competition.upsert.mockResolvedValueOnce(mockCompetition as any);
      prisma.event.findMany.mockResolvedValue([]);

      await service.syncFFDCompetitions();
      const downloader =
        eventsDeductionService.deduceForCompetitions.mock.calls[0][1];

      await expect(
        downloader("https://api.ffd.fr/uploads/c.pdf"),
      ).resolves.toEqual(pdf);
    });
  });

  describe("sync-triggered notifications", () => {
    const runSyncOnce = () => {
      const item = makeFFDItem({ "@id": "/api/competitions/1" });
      httpService.get
        .mockReturnValueOnce(makeListResponse([item]))
        .mockReturnValueOnce(of(makeDetailResponse(item)));
      prisma.competition.upsert.mockResolvedValue(mockCompetition as any);
      prisma.event.findMany.mockResolvedValue([]);
      prisma.event.createMany.mockResolvedValue({ count: 4 });
      return service.syncFFDCompetitions();
    };

    it("notifies eligible licensees for a NEWLY created competition", async () => {
      // findUnique(null) → competition did not exist → treated as new
      prisma.competition.findUnique.mockResolvedValue(null);
      prisma.competition.findMany.mockImplementation(
        (args?: Prisma.CompetitionFindManyArgs) => {
          // new-competition dispatch loads events; results dispatch loads ids
          if (args?.select?.events) {
            return Promise.resolve([
              {
                id: mockCompetition.id,
                title: "Comp 1",
                location: "Paris",
                date: new Date("2026-06-01"),
                events: [{ category: "Latin", level: null, ageGroup: "Adult" }],
              },
            ]) as any;
          }
          return Promise.resolve([]) as any;
        },
      );

      await runSyncOnce();

      expect(
        eventNotificationService.notifyNewCompetition,
      ).toHaveBeenCalledTimes(1);
      expect(
        eventNotificationService.notifyNewCompetition,
      ).toHaveBeenCalledWith(
        expect.objectContaining({ id: mockCompetition.id }),
      );
    });

    it("does NOT notify new-competition for an already-existing competition", async () => {
      prisma.competition.findUnique.mockResolvedValue(mockCompetition as any);

      await runSyncOnce();

      expect(
        eventNotificationService.notifyNewCompetition,
      ).not.toHaveBeenCalled();
    });

    it("notifies participants when a synced competition has results", async () => {
      prisma.competition.findUnique.mockResolvedValue(mockCompetition as any);
      prisma.competition.findMany.mockImplementation(
        (args?: Prisma.CompetitionFindManyArgs) => {
          // results dispatch: competitions that have at least one result row
          if (args?.where?.events?.some?.results) {
            return Promise.resolve([{ id: mockCompetition.id }]) as any;
          }
          return Promise.resolve([]) as any;
        },
      );

      await runSyncOnce();

      expect(
        eventNotificationService.notifyResultsPublished,
      ).toHaveBeenCalledWith(mockCompetition.id);
    });

    it("does NOT notify results when the competition has none", async () => {
      prisma.competition.findUnique.mockResolvedValue(mockCompetition as any);
      prisma.competition.findMany.mockResolvedValue([]);

      await runSyncOnce();

      expect(
        eventNotificationService.notifyResultsPublished,
      ).not.toHaveBeenCalled();
    });
  });
});
