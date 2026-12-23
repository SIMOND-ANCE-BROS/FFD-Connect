import { PartnerRequestStatus } from "@prisma/client";
import { DAY_MS } from "../common/retention/configured-days";
import { PrismaService } from "../prisma/prisma.service";
import { idOnlySelect } from "../utils/prisma-selects";
import {
  CLOSED_PARTNER_REQUEST_RETENTION_DAYS,
  OPEN_PARTNER_REQUEST_RETENTION_DAYS,
  PARTNER_REQUEST_MAX_BATCHES_PER_PASS,
  PARTNER_REQUEST_PURGE_BATCH,
  PartnerRequestRetentionService,
} from "./partner-request-retention.service";
import { PARTNER_REQUEST_COOLDOWN_DAYS } from "./partner-request.service";

const NOW = new Date("2026-12-23T12:00:00Z");
const ids = (n: number) =>
  Array.from({ length: n }, (_, i) => ({ id: `r${i}` }));

describe("PartnerRequestRetentionService (#1135)", () => {
  const partnerRequest = { findMany: jest.fn(), deleteMany: jest.fn() };
  const service = new PartnerRequestRetentionService({
    partnerRequest,
  } as unknown as PrismaService);

  beforeEach(() => {
    jest.resetAllMocks();
    partnerRequest.findMany.mockResolvedValue([]);
    partnerRequest.deleteMany.mockImplementation(
      (args: { where: { id: { in: string[] } } }) =>
        Promise.resolve({ count: args.where.id.in.length }),
    );
  });

  it("keeps closed requests 30 days and open ones 90 days", async () => {
    partnerRequest.findMany.mockResolvedValueOnce(ids(2));
    const open = [
      PartnerRequestStatus.PENDING_PARTNER,
      PartnerRequestStatus.PENDING_CLUB,
    ];
    const OR = [
      {
        status: { notIn: open },
        updatedAt: { lt: new Date(NOW.getTime() - 30 * DAY_MS) },
      },
      {
        status: { in: open },
        updatedAt: { lt: new Date(NOW.getTime() - 90 * DAY_MS) },
      },
    ];

    await expect(service.purge(NOW)).resolves.toBe(2);

    expect(CLOSED_PARTNER_REQUEST_RETENTION_DAYS).toBe(30);
    expect(OPEN_PARTNER_REQUEST_RETENTION_DAYS).toBe(90);
    expect(partnerRequest.findMany).toHaveBeenCalledWith({
      where: { OR },
      orderBy: { updatedAt: "asc" },
      select: idOnlySelect,
      take: PARTNER_REQUEST_PURGE_BATCH,
    });
    // Condition repeated: a request answered in between is kept.
    expect(partnerRequest.deleteMany).toHaveBeenCalledWith({
      where: { id: { in: ["r0", "r1"] }, OR },
    });
  });

  it("never deletes a refusal before the end of its cooldown", () => {
    expect(CLOSED_PARTNER_REQUEST_RETENTION_DAYS).toBeGreaterThanOrEqual(
      PARTNER_REQUEST_COOLDOWN_DAYS,
    );
  });

  it("deletes nothing when nothing has expired", async () => {
    await expect(service.purge()).resolves.toBe(0);
    expect(partnerRequest.deleteMany).not.toHaveBeenCalled();
  });

  it("bounds each pass", async () => {
    partnerRequest.findMany.mockResolvedValue(ids(PARTNER_REQUEST_PURGE_BATCH));
    await expect(service.purge(NOW)).resolves.toBe(
      PARTNER_REQUEST_PURGE_BATCH * PARTNER_REQUEST_MAX_BATCHES_PER_PASS,
    );
    expect(partnerRequest.findMany).toHaveBeenCalledTimes(
      PARTNER_REQUEST_MAX_BATCHES_PER_PASS,
    );
  });
});
