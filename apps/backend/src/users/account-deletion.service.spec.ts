import { ConfigService } from "@nestjs/config";
import { Logger } from "@nestjs/common";
import { Test } from "@nestjs/testing";
import { PrismaClient } from "@prisma/client";
import { mockDeep, DeepMockProxy } from "jest-mock-extended";
import { CompetitionCacheService } from "../competitions/services/competition-cache.service";
import { HealthDataAccessLogService } from "../health-data-access/health-data-access-log.service";
import { PrismaService } from "../prisma/prisma.service";
import { GoogleWalletPassService } from "../licenses/wallet/google-wallet-pass.service";
import { RenewalDocumentFileCleaner } from "../storage/renewal-document-file-cleaner.service";
import { resultAnonymizationSelect } from "../utils/prisma-selects";
import {
  anonymizeResultDetails,
  DELETED_USER_ID,
  MAX_RESULTS_TO_ANONYMIZE,
} from "./account-deletion.core";
import { AccountDeletionService } from "./account-deletion.service";

describe("AccountDeletionService", () => {
  let service: AccountDeletionService;
  let prisma: DeepMockProxy<PrismaClient>;
  let files: { deleteFiles: jest.Mock };
  let cache: { invalidateResults: jest.Mock };
  let healthAccess: { recordOp: jest.Mock };
  let googleWallet: { findLicenseToErase: jest.Mock; erasePass: jest.Mock };

  beforeEach(async () => {
    prisma = mockDeep<PrismaClient>();
    prisma.$transaction.mockResolvedValue([] as never);
    prisma.licenseRenewalDocument.findMany.mockResolvedValue([]);
    prisma.partnerSearchPhoto.findMany.mockResolvedValue([]);
    prisma.result.findMany.mockResolvedValue([]);
    prisma.registration.findMany.mockResolvedValue([]);
    prisma.partnership.findMany.mockResolvedValue([]);
    prisma.notification.findMany.mockResolvedValue([]);
    files = { deleteFiles: jest.fn().mockResolvedValue(new Set()) };
    cache = { invalidateResults: jest.fn().mockResolvedValue(undefined) };
    healthAccess = { recordOp: jest.fn().mockReturnValue({ op: "healthLog" }) };
    googleWallet = {
      findLicenseToErase: jest.fn().mockResolvedValue(null),
      erasePass: jest.fn().mockResolvedValue(undefined),
    };
    const moduleRef = await Test.createTestingModule({
      providers: [
        AccountDeletionService,
        { provide: PrismaService, useValue: prisma },
        { provide: RenewalDocumentFileCleaner, useValue: files },
        { provide: CompetitionCacheService, useValue: cache },
        { provide: HealthDataAccessLogService, useValue: healthAccess },
        { provide: GoogleWalletPassService, useValue: googleWallet },
        // No pseudonymisation key outside production: development key (#652).
        { provide: ConfigService, useValue: { get: jest.fn() } },
      ],
    }).compile();
    service = moduleRef.get(AccountDeletionService);
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it("empties the Google Wallet pass once the account is gone (#1414)", async () => {
    googleWallet.findLicenseToErase.mockResolvedValue("lic-1");
    await service.deleteAccount("u1");
    expect(googleWallet.erasePass).toHaveBeenCalledWith("lic-1");
    const [read] = googleWallet.findLicenseToErase.mock.invocationCallOrder;
    const [deleted] = prisma.$transaction.mock.invocationCallOrder;
    const [erased] = googleWallet.erasePass.mock.invocationCallOrder;
    expect(read).toBeLessThan(deleted);
    expect(deleted).toBeLessThan(erased);
  });

  it("leaves the pass alone when the deletion fails", async () => {
    googleWallet.findLicenseToErase.mockResolvedValue("lic-1");
    prisma.$transaction.mockRejectedValue(new Error("db"));
    await expect(service.deleteAccount("u1")).rejects.toThrow("db");
    expect(googleWallet.erasePass).not.toHaveBeenCalled();
  });

  const opsOf = () =>
    (
      prisma.$transaction.mock.calls[0][0] as unknown as Array<
        { op?: string } | undefined
      >
    )
      .map((o) => o?.op)
      .filter(Boolean);

  it("runs the caller's operations after the user deletion, in the same transaction", async () => {
    const marker = (op: string) => ({ op }) as never;
    prisma.adminAuditLog.updateMany.mockReturnValue(marker("auditAnon"));
    prisma.user.delete.mockReturnValue(marker("user"));

    await service.deleteAccount("u1", [marker("adminAudit")]);

    expect(prisma.$transaction).toHaveBeenCalledTimes(1);
    expect(opsOf()).toEqual(["auditAnon", "user", "adminAudit"]);
  });

  it("checks no password: authorising the deletion is the caller's job", async () => {
    await service.deleteAccount("u1");
    // The only user read is the name lookup of the partner-name scrub (#395).
    expect(prisma.user.findUnique).not.toHaveBeenCalledWith(
      expect.objectContaining({
        select: expect.objectContaining({ password: true }),
      }),
    );
    expect(prisma.user.delete).toHaveBeenCalledWith({ where: { id: "u1" } });
  });

  it("rewrites the organisers' notifications that name the user, in the same transaction, before the user row goes (#423)", async () => {
    const marker = (op: string) => ({ op }) as never;
    // Partner-name scrub: no name, so it reads nothing (#395).
    prisma.user.findUnique.mockResolvedValue(null);
    prisma.registration.findMany.mockResolvedValue([{ id: "reg1" }] as never);
    prisma.notification.findMany.mockResolvedValue([
      {
        id: "n1",
        body: 'Alex MARTIN s\'est inscrit à "Open" - Latines Adulte.',
        data: { type: "club_member_auto_registered", registrationId: "reg1" },
      },
    ] as never);
    prisma.notification.updateMany.mockReturnValue(marker("organiserNotif"));
    prisma.notification.deleteMany.mockReturnValue(marker("ownNotifs"));
    prisma.user.delete.mockReturnValue(marker("user"));

    await service.deleteAccount("u1");

    expect(opsOf()).toEqual(["ownNotifs", "organiserNotif", "user"]);
    expect(prisma.notification.updateMany).toHaveBeenCalledWith({
      where: { id: "n1", userId: { not: "u1" } },
      data: {
        body: 'Membre supprimé s\'est inscrit à "Open" - Latines Adulte.',
      },
    });
    expect(
      prisma.notification.findMany.mock.invocationCallOrder[0],
    ).toBeLessThan(prisma.$transaction.mock.invocationCallOrder[0]);
  });

  it("scrubs the partner-name copies in the same transaction, before the user row goes (#395)", async () => {
    const marker = (op: string) => ({ op }) as never;
    prisma.user.findUnique.mockResolvedValue({
      id: "u1",
      firstName: "Alex",
      lastName: "MARTIN",
    } as never);
    prisma.registration.findMany
      .mockResolvedValueOnce([{ eventId: "e1", bibNumber: 12 }] as never)
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([
        { id: "reg-partner", partnerName: "Alex MARTIN" },
      ] as never);
    // Two result reads: the partner's couple result (scrub, userId: { not })
    // and the user's own results (#382) — none here.
    prisma.result.findMany.mockImplementation(
      (args) =>
        Promise.resolve(
          args?.where?.userId === "u1"
            ? []
            : [
                {
                  id: "r1",
                  userId: "partner",
                  details: { participant: "Sam PETIT / Alex MARTIN" },
                  event: { competitionId: "c9" },
                },
              ],
        ) as never,
    );
    prisma.registration.updateMany.mockReturnValue(marker("partnerReg"));
    // Couple-result scrub (details only) vs the user's own results sweep
    // (userId -> tombstone): both are guarded updateMany calls.
    prisma.result.updateMany.mockImplementation((args) =>
      marker(
        args && "partnerUserId" in (args.where ?? {})
          ? "partnerResultLink"
          : args && "userId" in (args.data ?? {})
            ? "resultSweep"
            : "coupleResult",
      ),
    );
    prisma.user.delete.mockReturnValue(marker("user"));

    await service.deleteAccount("u1");

    // partnerReg twice: the partnerUserId-linked rows, then the legacy ones.
    // The imported results' second-member link goes after the label scrub
    // that found them through it (#652).
    expect(opsOf()).toEqual([
      "resultSweep",
      "partnerReg",
      "partnerReg",
      "coupleResult",
      "partnerResultLink",
      "user",
    ]);
    expect(
      prisma.registration.findMany.mock.invocationCallOrder[0],
    ).toBeLessThan(prisma.$transaction.mock.invocationCallOrder[0]);
    // The rewritten couple result's competition gets its cache flushed.
    expect(cache.invalidateResults).toHaveBeenCalledWith("c9");
  });

  it("purges the renewal files after the transaction", async () => {
    prisma.licenseRenewalDocument.findMany.mockResolvedValue([
      { filePath: "doc.pdf" },
    ] as never);
    await service.deleteAccount("u1");
    expect(files.deleteFiles).toHaveBeenCalledWith(
      ["doc.pdf"],
      "account-deletion",
    );
    expect(prisma.$transaction.mock.invocationCallOrder[0]).toBeLessThan(
      files.deleteFiles.mock.invocationCallOrder[0],
    );
  });

  it("erases the partner search photos still stored (#8)", async () => {
    prisma.partnerSearchPhoto.findMany.mockResolvedValue([
      { filePath: "photo.jpg" },
      { filePath: null },
    ] as never);
    await service.deleteAccount("u1");
    expect(files.deleteFiles).toHaveBeenCalledWith(
      ["photo.jpg"],
      "account-deletion",
    );
  });

  describe("health-data access journal (#63)", () => {
    const documents = [
      { id: "med-1", type: "MEDICAL_CERTIFICATE", filePath: "a.pdf" },
      { id: "lic-1", type: "LICENSE_CERTIFICATE", filePath: "b.pdf" },
    ];

    it("traces each medical certificate deleted by the holder, last in the transaction", async () => {
      prisma.licenseRenewalDocument.findMany.mockResolvedValue(
        documents as never,
      );
      const marker = (op: string) => ({ op }) as never;
      prisma.user.delete.mockReturnValue(marker("user"));

      await service.deleteAccount("u1");

      // A licence certificate is not health data: not traced.
      expect(healthAccess.recordOp).toHaveBeenCalledWith([
        {
          subjectUserId: "u1",
          actorUserId: "u1",
          actorRole: "OWNER",
          action: "DELETE",
          resourceType: "MEDICAL_CERTIFICATE",
          resourceId: "med-1",
          route: "DELETE /users/me",
        },
      ]);
      expect(opsOf().slice(-2)).toEqual(["user", "healthLog"]);
    });

    it("names the administrator on the admin path", async () => {
      prisma.licenseRenewalDocument.findMany.mockResolvedValue(
        documents as never,
      );

      await service.deleteAccount("u1", [], {
        actorUserId: "admin-1",
        actorRole: "ADMIN",
        route: "DELETE /admin/users/:id",
      });

      expect(healthAccess.recordOp).toHaveBeenCalledWith([
        expect.objectContaining({
          subjectUserId: "u1",
          actorUserId: "admin-1",
          actorRole: "ADMIN",
          route: "DELETE /admin/users/:id",
        }),
      ]);
    });

    it("writes nothing without a medical certificate", async () => {
      prisma.licenseRenewalDocument.findMany.mockResolvedValue([
        documents[1],
      ] as never);
      await service.deleteAccount("u1");
      expect(healthAccess.recordOp).not.toHaveBeenCalled();
    });
  });

  describe("competition results (#382)", () => {
    const rows = [
      {
        id: "r1",
        details: {
          participant: "Couple label",
          bib: "12",
          club: "Some club",
          totalParticipants: 8,
        },
        event: { competitionId: "c1" },
      },
      { id: "r2", details: null, event: { competitionId: "c1" } },
      { id: "r3", details: { marks: [1, 2] }, event: { competitionId: "c2" } },
    ];

    it("reads the user's results before the transaction, with the shared bounded select", async () => {
      await service.deleteAccount("u1");
      expect(prisma.result.findMany).toHaveBeenCalledWith({
        where: { userId: "u1" },
        select: resultAnonymizationSelect,
        take: MAX_RESULTS_TO_ANONYMIZE,
      });
      expect(prisma.result.findMany.mock.invocationCallOrder[0]).toBeLessThan(
        prisma.$transaction.mock.invocationCallOrder[0],
      );
      expect(prisma.result.delete).not.toHaveBeenCalled();
      expect(prisma.result.deleteMany).not.toHaveBeenCalled();
    });

    it("keeps each ranking row but drops the user link and the identifying details", async () => {
      prisma.result.findMany.mockResolvedValue(rows as never);

      await service.deleteAccount("u1");

      // 3 guarded per-row updates + the sweep + the second-member unlink
      // (#652); never a throwing `update`.
      expect(prisma.result.update).not.toHaveBeenCalled();
      expect(prisma.result.updateMany).toHaveBeenCalledTimes(5);
      expect(prisma.result.updateMany).toHaveBeenCalledWith({
        where: { partnerUserId: "u1" },
        data: { partnerUserId: null },
      });
      expect(prisma.result.updateMany).toHaveBeenCalledWith({
        where: { id: "r1", userId: "u1" },
        data: { userId: DELETED_USER_ID, details: { totalParticipants: 8 } },
      });
      expect(prisma.result.updateMany).toHaveBeenCalledWith({
        where: { id: "r2", userId: "u1" },
        data: { userId: DELETED_USER_ID, details: {} },
      });
      expect(prisma.result.updateMany).toHaveBeenCalledWith({
        where: { id: "r3", userId: "u1" },
        data: { userId: DELETED_USER_ID, details: { marks: [1, 2] } },
      });
    });

    it("never rewrites a row whose owner changed between the read and the transaction (#412)", async () => {
      prisma.result.findMany.mockResolvedValue([rows[0]] as never);

      await service.deleteAccount("u1");

      // Every result write is scoped to the deleted user's id: a row
      // re-imported under another account matches no `where` and stays as is.
      for (const [args] of prisma.result.updateMany.mock.calls) {
        const where = (args.where ?? {}) as {
          userId?: unknown;
          partnerUserId?: unknown;
        };
        expect(where.partnerUserId ?? where.userId).toBe("u1");
      }
    });

    it("sweeps any row left with the user id (beyond the cap or created meanwhile)", async () => {
      await service.deleteAccount("u1");
      expect(prisma.result.updateMany).toHaveBeenCalledWith({
        where: { userId: "u1" },
        data: { userId: DELETED_USER_ID, details: {} },
      });
    });

    it("anonymises the results in the same transaction, before the user row goes", async () => {
      prisma.result.findMany.mockResolvedValue([rows[0]] as never);
      const marker = (op: string) => ({ op }) as never;
      prisma.result.updateMany.mockImplementation((args) =>
        marker(
          args && "id" in (args.where ?? {})
            ? "resultRow"
            : args && "partnerUserId" in (args.where ?? {})
              ? "partnerResultLink"
              : "resultSweep",
        ),
      );
      prisma.user.delete.mockReturnValue(marker("user"));

      await service.deleteAccount("u1");

      expect(prisma.$transaction).toHaveBeenCalledTimes(1);
      expect(opsOf()).toEqual([
        "resultRow",
        "resultSweep",
        "partnerResultLink",
        "user",
      ]);
    });

    it("invalidates the results cache once per competition, after the transaction", async () => {
      prisma.result.findMany.mockResolvedValue(rows as never);

      await service.deleteAccount("u1");

      expect(cache.invalidateResults).toHaveBeenCalledTimes(2);
      expect(cache.invalidateResults).toHaveBeenCalledWith("c1");
      expect(cache.invalidateResults).toHaveBeenCalledWith("c2");
      expect(prisma.$transaction.mock.invocationCallOrder[0]).toBeLessThan(
        cache.invalidateResults.mock.invocationCallOrder[0],
      );
    });

    it("does not fail the deletion when the cache invalidation fails", async () => {
      prisma.result.findMany.mockResolvedValue(rows as never);
      cache.invalidateResults.mockRejectedValue(new Error("redis down"));
      const warn = jest
        .spyOn(Logger.prototype, "warn")
        .mockImplementation(() => undefined);

      await expect(service.deleteAccount("u1")).resolves.toBeUndefined();

      expect(warn).toHaveBeenCalledWith(
        expect.stringContaining("2 results cache invalidation(s) failed"),
      );
    });

    it("touches no cache when the user has no result", async () => {
      const warn = jest.spyOn(Logger.prototype, "warn");
      await service.deleteAccount("u1");
      expect(cache.invalidateResults).not.toHaveBeenCalled();
      expect(warn).not.toHaveBeenCalled();
    });
  });
});

describe("anonymizeResultDetails", () => {
  it("keeps only the non-identifying keys", () => {
    expect(
      anonymizeResultDetails({
        participant: "Couple label",
        name: "Someone",
        bib: 7,
        club: "Some club",
        unknownKey: "anything",
        totalParticipants: 12,
        status: "FINAL",
        marks: { a: 1 },
      }),
    ).toEqual({ totalParticipants: 12, status: "FINAL", marks: { a: 1 } });
  });

  it("drops null values of kept keys", () => {
    expect(anonymizeResultDetails({ totalParticipants: null })).toEqual({});
  });

  it.each([null, "text", 3, [1, 2]])(
    "returns an empty object for non-object details (%p)",
    (details) => {
      expect(anonymizeResultDetails(details)).toEqual({});
    },
  );
});
