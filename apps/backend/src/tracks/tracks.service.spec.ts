import {
  BadRequestException,
  ConflictException,
  HttpException,
  NotFoundException,
} from "@nestjs/common";
import { Test, TestingModule } from "@nestjs/testing";
import { type Track, TrackCorrectionStatus, TrackStatus } from "@prisma/client";
import {
  createMockPrismaService,
  MockPrismaService,
} from "../../test/mocks/prisma.mock";
import {
  HIDDEN_TRACK_CASES,
  TrackRow,
  useTrackTable,
} from "../../test/mocks/track-where.mock";
import { AdminAuditService } from "../admin/admin-audit.service";
import { PrismaService } from "../prisma/prisma.service";
import { idOnlySelect, trackAuditSelect } from "../utils/prisma-selects";
import { SPORT_DANCES } from "../../test/fixtures/sport-dances";
import { TrackFilesService } from "./track-files.service";
import {
  LIBRARY_TOTAL_TTL_MS,
  TRACK_HAS_PENDING_CORRECTIONS_MESSAGE,
  TracksService,
} from "./tracks.service";

describe("TracksService", () => {
  let service: TracksService;
  let prisma: MockPrismaService;
  let files: { remove: jest.Mock };
  let audit: { record: jest.Mock };

  beforeEach(async () => {
    jest.clearAllMocks();
    prisma = createMockPrismaService();
    // Interactive transaction: the callback gets the same mocked client.
    prisma.$transaction.mockImplementation(((fn: (tx: unknown) => unknown) =>
      fn(prisma)) as never);
    prisma.dance.findMany.mockResolvedValue(SPORT_DANCES as never);
    files = { remove: jest.fn().mockResolvedValue(undefined) };
    audit = { record: jest.fn().mockResolvedValue(undefined) };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        TracksService,
        { provide: PrismaService, useValue: prisma },
        { provide: TrackFilesService, useValue: files },
        { provide: AdminAuditService, useValue: audit },
      ],
    }).compile();

    service = module.get<TracksService>(TracksService);
  });

  describe("findAll", () => {
    const page = (length: number) =>
      Array.from({ length }, (_, i) => ({ id: `${i}` })) as Track[];

    it("returns tracks from prisma (status: READY filter applied)", async () => {
      const mockResult = [{ id: "1", title: "Test", createdAt: new Date() }];
      // @ts-expect-error - testing partial return
      prisma.track.findMany.mockResolvedValue(mockResult);
      prisma.track.count.mockResolvedValue(1);

      const result = await service.findAll();

      expect(result.data).toEqual(mockResult);
      expect(prisma.track.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({
            AND: expect.arrayContaining([
              expect.objectContaining({ status: TrackStatus.READY }),
            ]),
          }),
        }),
      );
    });

    it("orders pages totally so none repeats or misses a track (#967)", async () => {
      prisma.track.findMany.mockResolvedValue([]);
      prisma.track.count.mockResolvedValue(0);

      await service.findAll();

      expect(prisma.track.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        }),
      );
    });

    it("counts the library once a minute, not on every page", async () => {
      jest.useFakeTimers();
      try {
        prisma.track.findMany.mockResolvedValue(page(10));
        prisma.track.count.mockResolvedValue(17);
        const [first, second] = await Promise.all([
          service.findAll(),
          service.findAll(),
        ]);
        expect([first.meta.total, second.meta.total]).toEqual([17, 17]);
        expect(prisma.track.count).toHaveBeenCalledTimes(1);

        jest.advanceTimersByTime(LIBRARY_TOTAL_TTL_MS);
        prisma.track.count.mockResolvedValue(18);
        expect((await service.findAll()).meta.total).toBe(18);
      } finally {
        jest.useRealTimers();
      }
    });

    it("counts again after a failed count", async () => {
      prisma.track.findMany.mockResolvedValue(page(10));
      prisma.track.count.mockRejectedValueOnce(new Error("down"));
      await expect(service.findAll()).rejects.toThrow("down");
      prisma.track.count.mockResolvedValue(13);
      expect((await service.findAll()).meta.total).toBe(13);
    });

    it.each([
      // A track left since the count: the short page is the last one.
      { counted: 21, skip: 10, read: 9, total: 19, hasMore: false },
      { counted: 11, skip: 10, read: 0, total: 10, hasMore: false },
      // Tracks added since the count.
      { counted: 15, skip: 10, read: 10, total: 20, hasMore: false },
      { counted: 30, skip: 10, read: 10, total: 30, hasMore: true },
    ])(
      "corrects an old count with the page read ($counted, $read read)",
      async ({ counted, skip, read, total, hasMore }) => {
        prisma.track.count.mockResolvedValue(counted);
        prisma.track.findMany.mockResolvedValue(page(read));
        const { meta } = await service.findAll({ skip, take: 10 });
        expect(meta).toEqual({ total, skip, take: 10, hasMore });
      },
    );

    it("excludes blacklisted tracks via the library filter", async () => {
      prisma.track.findMany.mockResolvedValue([]);
      prisma.track.count.mockResolvedValue(0);

      await service.findAll();

      expect(prisma.track.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({
            AND: expect.arrayContaining([{ blacklisted: false }]),
          }),
        }),
      );
    });

    it("always returns the real title and never selects titleMasked (#560)", async () => {
      const track = { id: "1", title: "Real Title" };
      // @ts-expect-error - testing partial return
      prisma.track.findMany.mockResolvedValue([track]);
      prisma.track.count.mockResolvedValue(1);

      const result = await service.findAll();

      expect(result.data[0]).toEqual(
        expect.objectContaining({ title: "Real Title" }),
      );
      const { select } = prisma.track.findMany.mock.calls[0][0] as {
        select: Record<string, boolean>;
      };
      expect(select.titleMasked).toBeUndefined();
    });
  });

  describe("findAmbiance", () => {
    it("queries READY, non-blacklisted tracks whose style OR artist is Ambiance (case-insensitive), bounded by take", async () => {
      prisma.track.findMany.mockResolvedValue([]);

      await service.findAmbiance();

      expect(prisma.track.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: {
            AND: [
              {
                OR: [
                  { style: { equals: "Ambiance", mode: "insensitive" } },
                  { artist: { equals: "Ambiance", mode: "insensitive" } },
                ],
              },
              { status: TrackStatus.READY },
              { blacklisted: false },
            ],
          },
          orderBy: { createdAt: "desc" },
          take: 50,
          select: expect.objectContaining({
            id: true,
            title: true,
            artist: true,
            filename: true,
            style: true,
            bpm: true,
            blacklisted: true,
          }),
        }),
      );
      expect(TracksService.AMBIANCE_TAKE).toBe(50);
    });

    it("does not select internal fields (status/jobId)", async () => {
      prisma.track.findMany.mockResolvedValue([]);

      await service.findAmbiance();

      const { select } = prisma.track.findMany.mock.calls[0][0] as {
        select: Record<string, boolean>;
      };
      expect(select.status).toBeUndefined();
      expect(select.jobId).toBeUndefined();
    });

    it("returns the tracks with their real titles", async () => {
      const tracks = [
        { id: "a1", title: "Lounge", artist: "Ambiance" },
        { id: "a2", title: "Secret", style: "ambiance" },
      ];
      // @ts-expect-error - testing partial return
      prisma.track.findMany.mockResolvedValue(tracks);

      const result = await service.findAmbiance();

      expect(result).toEqual([
        expect.objectContaining({ id: "a1", title: "Lounge" }),
        expect.objectContaining({ id: "a2", title: "Secret" }),
      ]);
    });
  });

  describe("findOne", () => {
    const visibleTrack: TrackRow = {
      id: "track-1",
      title: "Test",
      artist: "Artist",
      style: "Rumba",
      status: TrackStatus.READY,
      blacklisted: false,
    };

    it("returns a library track to a non-admin", async () => {
      useTrackTable(prisma, [visibleTrack]);

      await expect(service.findOne("track-1", false)).resolves.toEqual(
        visibleTrack,
      );
    });

    it("returns a library track whose style is null", async () => {
      const noStyle = { ...visibleTrack, style: null };
      useTrackTable(prisma, [noStyle]);

      await expect(service.findOne("track-1", false)).resolves.toEqual(noStyle);
    });

    it("throws NotFoundException when not found", async () => {
      useTrackTable(prisma, []);

      await expect(service.findOne("nonexistent")).rejects.toThrow(
        new NotFoundException("Track nonexistent not found"),
      );
    });

    it.each(HIDDEN_TRACK_CASES)(
      "gives a non-admin the missing-track 404 for a %s track",
      async (_label, override) => {
        useTrackTable(prisma, [{ ...visibleTrack, ...override }]);

        await expect(service.findOne("track-1", false)).rejects.toThrow(
          new NotFoundException("Track track-1 not found"),
        );
      },
    );

    it("defaults to the non-admin rules when the role is not given", async () => {
      useTrackTable(prisma, [{ ...visibleTrack, blacklisted: true }]);

      await expect(service.findOne("track-1")).rejects.toThrow(
        NotFoundException,
      );
    });

    it.each(HIDDEN_TRACK_CASES)(
      "still returns a %s track to an admin",
      async (_label, override) => {
        const track = { ...visibleTrack, ...override };
        useTrackTable(prisma, [track]);

        await expect(service.findOne("track-1", true)).resolves.toEqual(track);
      },
    );

    it("queries by id only for an admin", async () => {
      useTrackTable(prisma, [visibleTrack]);

      await service.findOne("track-1", true);

      expect(prisma.track.findFirst).toHaveBeenCalledWith(
        expect.objectContaining({ where: { id: "track-1" } }),
      );
    });
  });

  describe("updateTrack", () => {
    it("reads and writes through the given transaction client", async () => {
      const tx = createMockPrismaService();
      tx.track.findUnique.mockResolvedValue(
        // @ts-expect-error - testing partial return
        { submittedById: null, rawBpm: 0 },
      );
      // @ts-expect-error - testing partial return
      tx.track.update.mockResolvedValue({});

      await service.updateTrack("t1", "admin", true, { title: "New" }, tx);

      expect(tx.track.update).toHaveBeenCalledWith({
        where: { id: "t1" },
        data: { title: "New" },
        select: trackAuditSelect,
      });
      expect(prisma.$transaction).not.toHaveBeenCalled();
      expect(prisma.track.findUnique).not.toHaveBeenCalled();
      expect(prisma.track.update).not.toHaveBeenCalled();
    });

    it("throws NotFoundException when the track is missing", async () => {
      prisma.track.findUnique.mockResolvedValue(null);

      await expect(
        service.updateTrack("missing", "user-1", false, { title: "X" }),
      ).rejects.toThrow(NotFoundException);
    });

    it("forbids a non-admin from editing someone else's track", async () => {
      prisma.track.findUnique.mockResolvedValue(
        // @ts-expect-error - testing partial return
        { submittedById: "owner", rawBpm: 0 },
      );

      await expect(
        service.updateTrack("t1", "intruder", false, { title: "X" }),
      ).rejects.toThrow(HttpException);
      expect(prisma.track.update).not.toHaveBeenCalled();
    });

    it("lets an admin edit a track owned by someone else", async () => {
      prisma.track.findUnique.mockResolvedValue(
        // @ts-expect-error - testing partial return
        { submittedById: "owner", rawBpm: 0 },
      );
      // @ts-expect-error - testing partial return
      prisma.track.update.mockResolvedValue({});

      await service.updateTrack("t1", "admin", true, { title: "New" });

      expect(prisma.track.update).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: "t1" },
          data: { title: "New" },
        }),
      );
    });

    it("recomputes MPM from rawBpm when a dance is chosen without a manual tempo", async () => {
      prisma.track.findUnique.mockResolvedValue(
        // @ts-expect-error - testing partial return
        { submittedById: "user-1", rawBpm: 104 },
      );
      // @ts-expect-error - testing partial return
      prisma.track.update.mockResolvedValue({});

      await service.updateTrack("t1", "user-1", false, { style: "Rumba" });

      expect(prisma.track.update).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({ style: "Rumba", bpm: 26 }),
        }),
      );
    });

    it("respects a manual bpm override and skips the MPM recompute", async () => {
      prisma.track.findUnique.mockResolvedValue(
        // @ts-expect-error - testing partial return
        { submittedById: "user-1", rawBpm: 104 },
      );
      // @ts-expect-error - testing partial return
      prisma.track.update.mockResolvedValue({});

      await service.updateTrack("t1", "user-1", false, {
        style: "Rumba",
        bpm: 52,
      });

      expect(prisma.track.update).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({ bpm: 52 }),
        }),
      );
    });

    it("does nothing when the patch is empty", async () => {
      prisma.track.findUnique.mockResolvedValue(
        // @ts-expect-error - testing partial return
        { submittedById: "user-1", rawBpm: 0 },
      );

      await service.updateTrack("t1", "user-1", false, {});

      expect(prisma.track.update).not.toHaveBeenCalled();
    });

    it("lets an admin set the blacklisted moderation flag", async () => {
      prisma.track.findUnique.mockResolvedValue(
        // @ts-expect-error - testing partial return
        { submittedById: "owner", rawBpm: 0 },
      );
      // @ts-expect-error - testing partial return
      prisma.track.update.mockResolvedValue({});

      await service.updateTrack("t1", "admin", true, {
        blacklisted: true,
      });

      expect(prisma.track.update).toHaveBeenCalledWith(
        expect.objectContaining({
          data: { blacklisted: true },
        }),
      );
    });

    it("ignores moderation flags coming from a non-admin (defense in depth)", async () => {
      prisma.track.findUnique.mockResolvedValue(
        // @ts-expect-error - testing partial return
        { submittedById: "user-1", rawBpm: 0 },
      );

      await service.updateTrack("t1", "user-1", false, {
        blacklisted: true,
      });

      // No editable field was provided → nothing to update.
      expect(prisma.track.update).not.toHaveBeenCalled();
    });

    it("admin sets paso clash timecodes, sorted + deduplicated", async () => {
      prisma.track.findUnique.mockResolvedValue(
        // @ts-expect-error - testing partial return
        { submittedById: "user-1", rawBpm: 0 },
      );
      // @ts-expect-error - testing partial return
      prisma.track.update.mockResolvedValue({});

      await service.updateTrack("t1", "admin", true, {
        clashTimecodes: [40, 12.5, 40, 68.3],
      });

      expect(prisma.track.update).toHaveBeenCalledWith(
        expect.objectContaining({
          data: { clashTimecodes: [12.5, 40, 68.3] },
        }),
      );
    });

    it("rejects more than 3 paso clashes (after dedup), without writing", async () => {
      prisma.track.findUnique.mockResolvedValue(
        // @ts-expect-error - testing partial return
        { submittedById: "user-1", rawBpm: 0 },
      );

      await expect(
        service.updateTrack("t1", "admin", true, {
          clashTimecodes: [12.5, 40, 68.3, 100],
        }),
      ).rejects.toThrow(BadRequestException);
      expect(prisma.track.update).not.toHaveBeenCalled();
    });

    it("ignores clash timecodes from a non-admin", async () => {
      prisma.track.findUnique.mockResolvedValue(
        // @ts-expect-error - testing partial return
        { submittedById: "user-1", rawBpm: 0 },
      );

      await service.updateTrack("t1", "user-1", false, {
        clashTimecodes: [10, 20],
      });

      expect(prisma.track.update).not.toHaveBeenCalled();
    });

    it("audits the fields really applied, read back in the same transaction", async () => {
      prisma.track.findUnique.mockResolvedValue({
        submittedById: null,
        rawBpm: 104,
        title: "Old",
        artist: "A",
        style: "Tango",
        bpm: 33,
        blacklisted: false,
        clashTimecodes: [],
        status: TrackStatus.READY,
      } as never);
      prisma.track.update.mockResolvedValue({
        title: "Old",
        artist: "A",
        style: "Rumba",
        bpm: 26,
        blacklisted: true,
        clashTimecodes: [],
        status: TrackStatus.READY,
      } as never);

      await service.updateTrack("t1", "admin-1", true, {
        style: "Rumba",
        blacklisted: true,
      });

      expect(prisma.$transaction).toHaveBeenCalledTimes(1);
      expect(prisma.track.update).toHaveBeenCalledWith({
        where: { id: "t1" },
        data: { style: "Rumba", blacklisted: true, bpm: 26 },
        select: trackAuditSelect,
      });
      expect(audit.record).toHaveBeenCalledTimes(1);
      expect(audit.record).toHaveBeenCalledWith(prisma, {
        actorId: "admin-1",
        action: "TRACK_UPDATE",
        targetType: "TRACK",
        targetId: "t1",
        before: { style: "Tango", bpm: 33, blacklisted: false },
        after: { style: "Rumba", bpm: 26, blacklisted: true },
      });
    });

    it("writes no audit row when nothing changed", async () => {
      const row = {
        title: "Same",
        artist: "A",
        style: null,
        bpm: 0,
        blacklisted: false,
        clashTimecodes: [],
        status: TrackStatus.READY,
      };
      prisma.track.findUnique.mockResolvedValue({
        submittedById: null,
        rawBpm: 0,
        ...row,
      } as never);
      prisma.track.update.mockResolvedValue(row as never);

      await service.updateTrack("t1", "admin-1", true, { title: "Same" });

      expect(prisma.track.update).toHaveBeenCalled();
      expect(audit.record).not.toHaveBeenCalled();
    });

    it("writes no audit row when the update fails", async () => {
      prisma.track.findUnique.mockResolvedValue({
        submittedById: null,
        rawBpm: 0,
      } as never);
      prisma.track.update.mockRejectedValue(new Error("db down"));

      await expect(
        service.updateTrack("t1", "admin-1", true, { title: "X" }),
      ).rejects.toThrow("db down");
      expect(audit.record).not.toHaveBeenCalled();
    });

    it("audits through the caller's transaction when one is given", async () => {
      const tx = createMockPrismaService();
      tx.track.findUnique.mockResolvedValue({
        submittedById: null,
        rawBpm: 0,
        title: "Old",
      } as never);
      tx.track.update.mockResolvedValue({ title: "New" } as never);

      await service.updateTrack("t1", "admin-1", true, { title: "New" }, tx);

      expect(audit.record).toHaveBeenCalledWith(
        tx,
        expect.objectContaining({
          action: "TRACK_UPDATE",
          before: { title: "Old" },
          after: { title: "New" },
        }),
      );
      expect(prisma.$transaction).not.toHaveBeenCalled();
    });

    it("skips its own audit row when the caller audits (correction approval)", async () => {
      const tx = createMockPrismaService();
      tx.track.findUnique.mockResolvedValue({
        submittedById: null,
        rawBpm: 0,
        title: "Old",
      } as never);
      tx.track.update.mockResolvedValue({ title: "New" } as never);

      await service.updateTrack("t1", "admin-1", true, { title: "New" }, tx, {
        skipAudit: true,
      });

      expect(tx.track.update).toHaveBeenCalled();
      expect(audit.record).not.toHaveBeenCalled();
    });

    it("publishes an ERROR track once an admin sets its MPM", async () => {
      prisma.track.findUnique.mockResolvedValue({
        submittedById: null,
        rawBpm: 0,
        bpm: 0,
        status: TrackStatus.ERROR,
      } as never);
      prisma.track.update.mockResolvedValue({
        bpm: 52,
        status: TrackStatus.READY,
      } as never);

      await service.updateTrack("t1", "admin-1", true, { bpm: 52 });

      expect(prisma.track.update).toHaveBeenCalledWith(
        expect.objectContaining({
          data: { bpm: 52, status: TrackStatus.READY },
        }),
      );
      expect(audit.record).toHaveBeenCalledWith(
        prisma,
        expect.objectContaining({
          before: { bpm: 0, status: TrackStatus.ERROR },
          after: { bpm: 52, status: TrackStatus.READY },
        }),
      );
    });

    it("keeps an ERROR track out of the library without a tempo, and never promotes another status", async () => {
      prisma.track.update.mockResolvedValue({} as never);
      prisma.track.findUnique.mockResolvedValueOnce({
        submittedById: null,
        rawBpm: 0,
        status: TrackStatus.ERROR,
      } as never);
      await service.updateTrack("t1", "admin-1", true, { title: "X", bpm: 0 });
      expect(prisma.track.update).toHaveBeenLastCalledWith(
        expect.objectContaining({ data: { title: "X", bpm: 0 } }),
      );

      prisma.track.findUnique.mockResolvedValueOnce({
        submittedById: null,
        rawBpm: 0,
        status: TrackStatus.PENDING,
      } as never);
      await service.updateTrack("t1", "admin-1", true, { bpm: 52 });
      expect(prisma.track.update).toHaveBeenLastCalledWith(
        expect.objectContaining({ data: { bpm: 52 } }),
      );
    });
  });

  describe("bpmForPatch", () => {
    const bpmForPatch = (
      rawBpm: number,
      patch: { bpm?: number; style?: string },
      currentStyle?: string,
    ) => service.bpmForPatch(rawBpm, patch, currentStyle, SPORT_DANCES);

    it("returns an explicit MPM through the BPM guard of the new dance", () => {
      expect(bpmForPatch(120, { bpm: 30, style: "Rumba" })).toBe(30);
    });

    it("converts an explicit BPM typed as an MPM (#338)", () => {
      expect(bpmForPatch(0, { bpm: 87 }, "Valse Lente")).toBe(29);
      // No new dance in the patch: the track's current dance applies.
    });

    it("recomputes the MPM from the raw BPM when only the dance changes", () => {
      expect(bpmForPatch(100, { style: "Rumba" })).toBe(25);
    });

    it("clears the MPM (0) when the new dance is unknown, never the raw BPM (#338)", () => {
      expect(bpmForPatch(100, { style: "LATIN" })).toBe(0);
    });

    it("leaves the tempo untouched without raw BPM or dance", () => {
      expect(bpmForPatch(0, { style: "Rumba" })).toBeUndefined();
      expect(bpmForPatch(100, {})).toBeUndefined();
      expect(bpmForPatch(100, { style: "" })).toBeUndefined();
    });
  });

  describe("deleteTrack", () => {
    const row = {
      title: "Rumba",
      artist: "Orchestre",
      sourceKey: "apple:1",
      filename: "a.mp3",
      artwork: "a.jpg",
    };

    it("throws NotFoundException when the track is missing", async () => {
      prisma.track.findUnique.mockResolvedValue(null);

      await expect(service.deleteTrack("missing", "admin-1")).rejects.toThrow(
        NotFoundException,
      );
      expect(prisma.track.delete).not.toHaveBeenCalled();
      expect(audit.record).not.toHaveBeenCalled();
    });

    it("refuses (409) while correction proposals are pending, and keeps the files", async () => {
      prisma.track.findUnique.mockResolvedValue(row as never);
      prisma.trackCorrection.count.mockResolvedValue(2);

      const error = await service
        .deleteTrack("t1", "admin-1")
        .catch((e: unknown) => e);

      expect(error).toBeInstanceOf(ConflictException);
      expect((error as ConflictException).getResponse()).toEqual({
        message: TRACK_HAS_PENDING_CORRECTIONS_MESSAGE,
        pendingCorrections: 2,
      });
      expect(prisma.trackCorrection.count).toHaveBeenCalledWith({
        where: { trackId: "t1", status: TrackCorrectionStatus.PENDING },
      });
      expect(prisma.track.delete).not.toHaveBeenCalled();
      expect(audit.record).not.toHaveBeenCalled();
      expect(files.remove).not.toHaveBeenCalled();
    });

    it("deletes the row with its audit row in one transaction, then both files", async () => {
      prisma.track.findUnique.mockResolvedValue(row as never);
      prisma.trackCorrection.count.mockResolvedValue(0);
      prisma.track.count.mockResolvedValue(0);
      prisma.track.delete.mockResolvedValue({ id: "t1" } as never);

      await service.deleteTrack("t1", "admin-1");

      expect(prisma.$transaction).toHaveBeenCalledTimes(1);
      expect(prisma.track.delete).toHaveBeenCalledWith({
        where: { id: "t1" },
        select: idOnlySelect,
      });
      expect(audit.record).toHaveBeenCalledWith(prisma, {
        actorId: "admin-1",
        action: "TRACK_DELETE",
        targetType: "TRACK",
        targetId: "t1",
        before: {
          title: "Rumba",
          artist: "Orchestre",
          sourceKey: "apple:1",
          filename: "a.mp3",
        },
      });
      expect(files.remove).toHaveBeenCalledWith(["a.mp3", "a.jpg"]);
    });

    it("removes only the audio file of a track without artwork", async () => {
      prisma.track.findUnique.mockResolvedValue({
        ...row,
        artwork: null,
      } as never);
      prisma.trackCorrection.count.mockResolvedValue(0);
      prisma.track.count.mockResolvedValue(0);
      prisma.track.delete.mockResolvedValue({ id: "t1" } as never);

      await service.deleteTrack("t1", "admin-1");

      expect(files.remove).toHaveBeenCalledWith(["a.mp3"]);
      expect(prisma.track.count).toHaveBeenCalledTimes(1);
    });

    it("keeps an artwork another track still uses, and removes the unshared audio", async () => {
      prisma.track.findUnique.mockResolvedValue(row as never);
      prisma.trackCorrection.count.mockResolvedValue(0);
      prisma.track.delete.mockResolvedValue({ id: "t1" } as never);
      prisma.track.count.mockImplementation((async (args: {
        where: { artwork?: string; filename?: string };
      }) => (args.where.artwork === "a.jpg" ? 1 : 0)) as never);

      await service.deleteTrack("t1", "admin-1");

      // Counted inside the transaction, after the row is gone: the remaining tracks.
      expect(prisma.track.count).toHaveBeenCalledWith({
        where: { artwork: "a.jpg" },
      });
      expect(prisma.track.count).toHaveBeenCalledWith({
        where: { filename: "a.mp3" },
      });
      expect(files.remove).toHaveBeenCalledWith(["a.mp3"]);
    });

    it("keeps an audio file another track still uses", async () => {
      prisma.track.findUnique.mockResolvedValue(row as never);
      prisma.trackCorrection.count.mockResolvedValue(0);
      prisma.track.delete.mockResolvedValue({ id: "t1" } as never);
      prisma.track.count.mockImplementation((async (args: {
        where: { artwork?: string; filename?: string };
      }) => (args.where.filename === "a.mp3" ? 2 : 0)) as never);

      await service.deleteTrack("t1", "admin-1");

      expect(files.remove).toHaveBeenCalledWith(["a.jpg"]);
    });

    it("leaves the files and writes no audit row when the deletion fails", async () => {
      prisma.track.findUnique.mockResolvedValue(row as never);
      prisma.trackCorrection.count.mockResolvedValue(0);
      prisma.track.delete.mockRejectedValue(new Error("db down"));

      await expect(service.deleteTrack("t1", "admin-1")).rejects.toThrow(
        "db down",
      );
      expect(audit.record).not.toHaveBeenCalled();
      expect(files.remove).not.toHaveBeenCalled();
    });
  });
});
