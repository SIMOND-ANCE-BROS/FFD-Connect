import { PrismaClient } from "@prisma/client";
import { mockDeep, DeepMockProxy } from "jest-mock-extended";
import {
  registrationEventBibSelect,
  registrationEventHolderSelect,
  registrationPartnerNameSelect,
  partnerCoupleResultSelect,
  userNameSelect,
} from "../utils/prisma-selects";
import {
  buildPartnerNameScrubOps,
  MAX_PARTNER_SCRUB_ROWS,
} from "./partner-name-scrub";

describe("buildPartnerNameScrubOps", () => {
  let prisma: DeepMockProxy<PrismaClient>;
  let logger: { warn: jest.Mock };
  const marker = (op: string) => ({ op }) as never;

  // Typed unknown[]: the ops are PrismaPromises, never awaited by the tests.
  const scrub = () => buildPartnerNameScrubOps(prisma, "deleted", logger);
  const run = async (): Promise<unknown[]> => (await scrub()).ops;

  beforeEach(() => {
    prisma = mockDeep<PrismaClient>();
    logger = { warn: jest.fn() };
    prisma.user.findUnique.mockResolvedValue({
      id: "deleted",
      firstName: "Alex",
      lastName: "MARTIN",
    } as never);
    prisma.registration.findMany.mockResolvedValue([]);
    prisma.result.findMany.mockResolvedValue([]);
    prisma.partnership.findMany.mockResolvedValue([]);
    prisma.registration.updateMany.mockReturnValue(marker("legacyReg"));
    prisma.result.updateMany.mockReturnValue(marker("result"));
  });

  it("does nothing when the user no longer exists", async () => {
    prisma.user.findUnique.mockResolvedValue(null);
    await expect(run()).resolves.toEqual([]);
    expect(prisma.registration.findMany).not.toHaveBeenCalled();
  });

  it("reads the user's couples with shared, bounded selects", async () => {
    await run();
    expect(prisma.user.findUnique).toHaveBeenCalledWith({
      where: { id: "deleted" },
      select: userNameSelect,
    });
    expect(prisma.registration.findMany).toHaveBeenCalledWith({
      where: { userId: "deleted" },
      select: registrationEventBibSelect,
      take: MAX_PARTNER_SCRUB_ROWS,
    });
    expect(prisma.registration.findMany).toHaveBeenCalledWith({
      where: { partnerUserId: "deleted" },
      select: registrationEventHolderSelect,
      take: MAX_PARTNER_SCRUB_ROWS,
    });
  });

  it("returns no op without any couple, looking up only the imported results naming the user as second member (#652)", async () => {
    await expect(run()).resolves.toEqual([]);
    expect(prisma.registration.findMany).toHaveBeenCalledTimes(2);
    expect(prisma.result.findMany).toHaveBeenCalledWith({
      where: { userId: { not: "deleted" }, OR: [{ partnerUserId: "deleted" }] },
      select: partnerCoupleResultSelect,
      take: MAX_PARTNER_SCRUB_ROWS,
    });
  });

  it("scrubs the user's half of an imported couple label found by partnerUserId (#652)", async () => {
    prisma.result.findMany.mockResolvedValue([
      {
        id: "r9",
        userId: "holder",
        details: { participant: "Sam PETIT / Alex MARTIN", bib: "7" },
        event: { competitionId: "c9" },
      },
    ] as never);

    const scrubbed = await scrub();

    expect(prisma.result.updateMany).toHaveBeenCalledWith({
      where: { id: "r9", userId: "holder" },
      data: {
        details: { participant: "Sam PETIT / Partenaire supprimé", bib: "7" },
      },
    });
    expect(scrubbed.competitionIds).toEqual(["c9"]);
  });

  it("clears a name typed by hand by someone who danced with the user", async () => {
    prisma.partnership.findMany.mockResolvedValue([
      { user1Id: "deleted", user2Id: "sam" },
      { user1Id: "lou", user2Id: "deleted" },
      { user1Id: "sam", user2Id: "deleted" },
    ] as never);
    prisma.registration.findMany
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([
        { id: "typed", partnerName: "alex martin" },
        { id: "someone-else", partnerName: "Noa ROUX" },
      ] as never);
    await expect(run()).resolves.toEqual([marker("legacyReg")]);
    expect(prisma.registration.findMany).toHaveBeenLastCalledWith({
      where: {
        userId: { not: "deleted" },
        partnerUserId: null,
        partnerName: { not: null },
        OR: [{ userId: { in: ["sam", "lou"] } }],
      },
      select: registrationPartnerNameSelect,
      take: MAX_PARTNER_SCRUB_ROWS,
    });
    expect(prisma.registration.updateMany).toHaveBeenCalledWith({
      where: { id: { in: ["typed"] }, partnerUserId: null },
      data: { partnerName: null },
    });
  });

  it("ignores own registrations without a usable bib", async () => {
    prisma.registration.findMany
      .mockResolvedValueOnce([
        { eventId: "e1", bibNumber: 0 },
        { eventId: "e2", bibNumber: null },
      ] as never)
      .mockResolvedValueOnce([]);
    await expect(run()).resolves.toEqual([]);
    // No bib filter: only the second-member link (#652) is looked up.
    expect(prisma.result.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          userId: { not: "deleted" },
          OR: [{ partnerUserId: "deleted" }],
        },
      }),
    );
  });

  it("clears partnerName on the legacy partner registration of the same couple, confirmed by name", async () => {
    prisma.registration.findMany
      .mockResolvedValueOnce([{ eventId: "e1", bibNumber: 12 }] as never)
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([
        { id: "reg-partner", partnerName: "MARTIN Alex" },
        { id: "reg-other", partnerName: "Lou BLANC" },
      ] as never);

    const ops = await run();

    expect(prisma.registration.findMany).toHaveBeenNthCalledWith(3, {
      where: {
        userId: { not: "deleted" },
        partnerUserId: null,
        partnerName: { not: null },
        OR: [{ eventId: "e1", bibNumber: 12 }],
      },
      select: registrationPartnerNameSelect,
      take: MAX_PARTNER_SCRUB_ROWS,
    });
    expect(prisma.registration.updateMany).toHaveBeenCalledWith({
      where: { id: { in: ["reg-partner"] }, partnerUserId: null },
      data: { partnerName: null },
    });
    expect(ops).toEqual([marker("legacyReg")]);
  });

  it("writes no registration op when no legacy row names the user", async () => {
    prisma.registration.findMany
      .mockResolvedValueOnce([{ eventId: "e1", bibNumber: 12 }] as never)
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([
        { id: "reg-other", partnerName: "Lou BLANC" },
      ] as never);
    await run();
    expect(prisma.registration.updateMany).not.toHaveBeenCalled();
  });

  it("finds couple results by event + bib and by the partner's registration", async () => {
    prisma.registration.findMany
      .mockResolvedValueOnce([{ eventId: "e1", bibNumber: 12 }] as never)
      .mockResolvedValueOnce([{ eventId: "e2", userId: "partner" }] as never)
      .mockResolvedValueOnce([]);

    await run();

    expect(prisma.result.findMany).toHaveBeenCalledWith({
      where: {
        userId: { not: "deleted" },
        OR: [
          { eventId: "e1", details: { path: ["bib"], equals: "12" } },
          { eventId: "e1", details: { path: ["bib"], equals: 12 } },
          { eventId: "e2", userId: "partner" },
          { partnerUserId: "deleted" },
        ],
      },
      select: partnerCoupleResultSelect,
      take: MAX_PARTNER_SCRUB_ROWS,
    });
  });

  it("replaces only the user's half of the couple label, keeping the other details", async () => {
    prisma.registration.findMany
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([{ eventId: "e2", userId: "partner" }] as never);
    prisma.result.findMany.mockResolvedValue([
      {
        id: "r1",
        userId: "partner",
        details: { participant: "Sam PETIT / Alex MARTIN", bib: "7" },
        event: { competitionId: "c1" },
      },
      {
        id: "r2",
        userId: "partner",
        details: { participant: "Sam PETIT / Lou BLANC" },
        event: { competitionId: "c2" },
      },
      {
        id: "r3",
        userId: "partner",
        details: null,
        event: { competitionId: "c3" },
      },
    ] as never);

    const { ops, competitionIds } = await scrub();

    // Never a throwing `update`: a guarded `updateMany` (#395 follow-up).
    expect(prisma.result.update).not.toHaveBeenCalled();
    expect(prisma.result.updateMany).toHaveBeenCalledTimes(1);
    expect(prisma.result.updateMany).toHaveBeenCalledWith({
      // Guarded on the partner's userId: a row that changed owner or was
      // deleted between the read and the transaction is left alone.
      where: { id: "r1", userId: "partner" },
      data: {
        details: { participant: "Sam PETIT / Partenaire supprimé", bib: "7" },
      },
    });
    expect(ops).toEqual([marker("result")]);
    // Only the competition whose result was rewritten needs a cache flush.
    expect(competitionIds).toEqual(["c1"]);
  });

  it("returns no competition when nothing is rewritten", async () => {
    await expect(scrub()).resolves.toEqual({ ops: [], competitionIds: [] });
  });

  it("warns (without identifiers) when a read hits the cap", async () => {
    const full = Array.from({ length: MAX_PARTNER_SCRUB_ROWS }, () => ({
      eventId: "e1",
      bibNumber: null,
    }));
    prisma.registration.findMany
      .mockResolvedValueOnce(full as never)
      .mockResolvedValueOnce([]);

    await run();

    expect(logger.warn).toHaveBeenCalledTimes(1);
    expect(logger.warn.mock.calls[0][0]).not.toContain("deleted");
  });

  it("does not warn under the cap", async () => {
    await run();
    expect(logger.warn).not.toHaveBeenCalled();
  });
});
