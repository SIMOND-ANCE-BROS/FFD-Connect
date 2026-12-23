import {
  BadRequestException,
  ConflictException,
  NotFoundException,
} from "@nestjs/common";
import { Prisma, PrismaClient } from "@prisma/client";
import { DeepMockProxy, mockDeep } from "jest-mock-extended";
import type { RequestWithUser } from "../auth/interfaces/jwt-payload.interface";
import { PrismaService } from "../prisma/prisma.service";
import { AdminAuditService } from "./admin-audit.service";
import { AdminCommitteesController } from "./admin-committees.controller";
import { AdminCommitteesService } from "./admin-committees.service";

const COMMITTEES = [
  {
    id: "bzh",
    name: "Bretagne",
    parentId: null,
    _count: { clubs: 0, organizedCompetitions: 0 },
  },
  {
    id: "35",
    name: "Ille-et-Vilaine",
    parentId: "bzh",
    _count: { clubs: 2, organizedCompetitions: 1 },
  },
  {
    id: "idf",
    name: "Île-de-France",
    parentId: null,
    _count: { clubs: 0, organizedCompetitions: 0 },
  },
];

describe("Admin committees (#649)", () => {
  let prisma: DeepMockProxy<PrismaClient>;
  let audit: { record: jest.Mock };
  let controller: AdminCommitteesController;
  const req = { user: { userId: "admin-1" } } as RequestWithUser;

  beforeEach(() => {
    prisma = mockDeep<PrismaClient>();
    prisma.$transaction.mockImplementation(((fn: (tx: unknown) => unknown) =>
      fn(prisma)) as never);
    prisma.committee.findMany.mockResolvedValue(COMMITTEES as never);
    prisma.committee.create.mockResolvedValue({ id: "new" } as never);
    prisma.club.count.mockResolvedValue(4);
    audit = { record: jest.fn() };
    controller = new AdminCommitteesController(
      new AdminCommitteesService(
        prisma as unknown as PrismaService,
        audit as unknown as AdminAuditService,
      ),
    );
  });

  const lastAudit = () => audit.record.mock.calls[0][1];

  it("lists committees with their clubs, and the clubs left to attach", async () => {
    const list = await controller.list();
    expect(list.unattachedClubCount).toBe(4);
    expect(list.committees[1]).toEqual({
      id: "35",
      name: "Ille-et-Vilaine",
      parentId: "bzh",
      clubCount: 2,
      competitionCount: 1,
    });
  });

  it("reads every club with its committee, bounded", async () => {
    prisma.club.findMany.mockResolvedValue([]);
    await expect(controller.clubs()).resolves.toEqual([]);
    expect(prisma.club.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ take: 1000 }),
    );
  });

  it("creates a departmental committee under a region", async () => {
    await controller.create({ name: "Morbihan", parentId: "bzh" }, req);
    expect(prisma.committee.create).toHaveBeenCalledWith(
      expect.objectContaining({ data: { name: "Morbihan", parentId: "bzh" } }),
    );
    expect(lastAudit()).toMatchObject({
      action: "COMMITTEE_CREATE",
      targetId: "new",
      after: { committeeName: "Morbihan", parentCommittee: "Bretagne" },
    });
  });

  it("creates a regional committee without a parent", async () => {
    await controller.create({ name: "Occitanie" }, req);
    expect(prisma.committee.create).toHaveBeenCalledWith(
      expect.objectContaining({ data: { name: "Occitanie", parentId: null } }),
    );
  });

  it("refuses a name already taken, whatever the case and accents", async () => {
    await expect(
      controller.create({ name: "ile-de-france" }, req),
    ).rejects.toThrow(ConflictException);
    await expect(
      controller.update("bzh", { name: "ILE-DE-FRANCE" }, req),
    ).rejects.toThrow(ConflictException);
  });

  it("answers 409 when the same name was created meanwhile", async () => {
    prisma.committee.create.mockRejectedValue(
      new Prisma.PrismaClientKnownRequestError("dup", {
        code: "P2002",
        clientVersion: "7",
      }),
    );
    await expect(controller.create({ name: "Corse" }, req)).rejects.toThrow(
      ConflictException,
    );
  });

  it("lets other database errors through", async () => {
    prisma.committee.create.mockRejectedValue(new Error("down"));
    await expect(controller.create({ name: "Corse" }, req)).rejects.toThrow(
      "down",
    );
  });

  it("refuses a third level, itself as parent, or an unknown parent", async () => {
    await expect(
      controller.create({ name: "Rennes", parentId: "35" }, req),
    ).rejects.toThrow(BadRequestException);
    await expect(
      controller.update("idf", { parentId: "idf" }, req),
    ).rejects.toThrow(BadRequestException);
    await expect(
      controller.create({ name: "Rennes", parentId: "nope" }, req),
    ).rejects.toThrow(NotFoundException);
    // Bretagne has departmental committees: it has to stay regional.
    await expect(
      controller.update("bzh", { parentId: "idf" }, req),
    ).rejects.toThrow(ConflictException);
  });

  it("stops at the maximum number of committees", async () => {
    prisma.committee.findMany.mockResolvedValue(
      Array.from({ length: 300 }, (_, i) => ({
        ...COMMITTEES[0],
        id: `c${i}`,
        name: `Comité ${i}`,
      })) as never,
    );
    await expect(controller.create({ name: "Corse" }, req)).rejects.toThrow(
      "Nombre maximum",
    );
  });

  it("renames without touching the parent", async () => {
    await controller.update("35", { name: "Ille et Vilaine" }, req);
    expect(prisma.committee.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: { name: "Ille et Vilaine", parentId: "bzh" },
      }),
    );
    expect(lastAudit()).toMatchObject({
      before: { committeeName: "Ille-et-Vilaine" },
      after: { committeeName: "Ille et Vilaine" },
    });
    expect(lastAudit().after).not.toHaveProperty("parentCommittee");
  });

  it("turns a departmental committee into a regional one, naming it in the log", async () => {
    await controller.update("35", { parentId: null }, req);
    expect(lastAudit()).toMatchObject({
      before: { committeeName: "Ille-et-Vilaine", parentCommittee: "Bretagne" },
      after: { committeeName: "Ille-et-Vilaine", parentCommittee: null },
    });
  });

  it("writes nothing when the save is identical", async () => {
    await controller.update("35", { name: "Ille-et-Vilaine" }, req);
    expect(prisma.committee.update).not.toHaveBeenCalled();
    expect(audit.record).not.toHaveBeenCalled();
  });

  it("deletes only a committee without clubs nor departments", async () => {
    await expect(controller.delete("35", req)).rejects.toThrow(
      ConflictException,
    );
    await expect(controller.delete("bzh", req)).rejects.toThrow(
      ConflictException,
    );
    await controller.delete("idf", req);
    expect(prisma.committee.delete).toHaveBeenCalledTimes(1);
    expect(lastAudit()).toMatchObject({
      action: "COMMITTEE_DELETE",
      before: { committeeName: "Île-de-France" },
    });
  });

  it("sets the clubs of a committee: attached, moved, detached", async () => {
    prisma.club.findMany.mockResolvedValue([
      { id: "new", name: "Nouveau", committeeId: null },
      { id: "moved", name: "Déplacé", committeeId: "35" },
      { id: "kept", name: "Gardé", committeeId: "idf" },
      { id: "gone", name: "Parti", committeeId: "idf" },
    ] as never);
    await controller.setClubs(
      "idf",
      { clubIds: ["new", "moved", "kept"] },
      req,
    );
    expect(prisma.club.updateMany).toHaveBeenNthCalledWith(1, {
      where: { id: { in: ["new", "moved"] } },
      data: { committeeId: "idf" },
    });
    expect(prisma.club.updateMany).toHaveBeenNthCalledWith(2, {
      where: { id: { in: ["gone"] }, committeeId: "idf" },
      data: { committeeId: null },
    });
    expect(lastAudit().after).toEqual({
      committeeName: "Île-de-France",
      clubsAdded: ["Nouveau", "Déplacé"],
      clubsRemoved: ["Parti"],
    });
  });

  it("refuses an unknown club and an unknown committee", async () => {
    prisma.club.findMany.mockResolvedValue([]);
    await expect(
      controller.setClubs("idf", { clubIds: ["nope"] }, req),
    ).rejects.toThrow("Club introuvable");
    await expect(
      controller.setClubs("nope", { clubIds: [] }, req),
    ).rejects.toThrow("Comité introuvable");
  });

  describe("organising committee of a competition", () => {
    const organizedBy = (organizerCommittee: unknown) =>
      prisma.competition.findUnique.mockResolvedValue({
        organizerCommittee,
      } as never);

    it("reads it, and answers 404 for an unknown competition", async () => {
      organizedBy({ id: "bzh", name: "Bretagne" });
      await expect(controller.competitionCommittee("c")).resolves.toEqual({
        committeeId: "bzh",
      });
      prisma.competition.findUnique.mockResolvedValue(null);
      await expect(controller.competitionCommittee("c")).rejects.toThrow(
        "Compétition introuvable",
      );
    });

    it("sets then removes it, with the names in the journal", async () => {
      organizedBy(null);
      await controller.setCompetitionCommittee("c", { committeeId: "35" }, req);
      expect(lastAudit()).toMatchObject({
        action: "COMPETITION_COMMITTEE_UPDATE",
        targetType: "COMPETITION",
        targetId: "c",
        before: { committeeName: null },
        after: { committeeName: "Ille-et-Vilaine" },
      });
      organizedBy({ id: "35", name: "Ille-et-Vilaine" });
      await controller.setCompetitionCommittee("c", { committeeId: null }, req);
      expect(prisma.competition.update).toHaveBeenLastCalledWith(
        expect.objectContaining({ data: { organizerCommitteeId: null } }),
      );
    });

    it("writes nothing when unchanged, and refuses an unknown committee", async () => {
      organizedBy({ id: "bzh", name: "Bretagne" });
      await controller.setCompetitionCommittee(
        "c",
        { committeeId: "bzh" },
        req,
      );
      await expect(
        controller.setCompetitionCommittee("c", { committeeId: "nope" }, req),
      ).rejects.toThrow("Comité introuvable");
      expect(prisma.competition.update).not.toHaveBeenCalled();
    });
  });
});
