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
import { AdminDisciplinesController } from "./admin-disciplines.controller";
import { AdminDisciplinesService } from "./admin-disciplines.service";

const discipline = (code: string, position: number, over = {}) => ({
  id: code.toLowerCase(),
  code,
  label: code,
  position,
  active: true,
  aliases: [code.toLowerCase()],
  _count: { clubs: 0, users: 0, events: 0 },
  ...over,
});

const CATALOG = [
  {
    id: "sport",
    code: "LATINES_STANDARDS",
    label: "Latines & standards",
    position: 1,
    capabilities: ["COUPLE", "FUTURE"],
    disciplines: [
      discipline("LATIN", 1),
      discipline("STANDARD", 2, { active: false }),
    ],
  },
  {
    id: "rock",
    code: "ROCK",
    label: "Rock",
    position: 2,
    capabilities: [],
    disciplines: [
      discipline("BOOGIE", 1, { _count: { clubs: 1, users: 0, events: 0 } }),
      discipline("LINDY", 2),
    ],
  },
  {
    id: "empty",
    code: "EMPTY",
    label: "Vide",
    position: 5,
    capabilities: [],
    disciplines: [],
  },
];

describe("Admin discipline catalog (#1027)", () => {
  let prisma: DeepMockProxy<PrismaClient>;
  let audit: { record: jest.Mock };
  let controller: AdminDisciplinesController;
  const req = { user: { userId: "admin-1" } } as RequestWithUser;

  beforeEach(() => {
    prisma = mockDeep<PrismaClient>();
    prisma.$transaction.mockImplementation(((fn: (tx: unknown) => unknown) =>
      fn(prisma)) as never);
    prisma.danceDomain.findMany.mockResolvedValue(CATALOG as never);
    prisma.danceDomain.create.mockResolvedValue({ id: "new" } as never);
    prisma.discipline.create.mockResolvedValue({ id: "new" } as never);
    audit = { record: jest.fn() };
    controller = new AdminDisciplinesController(
      new AdminDisciplinesService(
        prisma as unknown as PrismaService,
        audit as unknown as AdminAuditService,
      ),
    );
  });

  it("serves inactive disciplines, usage, and known capabilities only", async () => {
    const { domains } = await controller.getCatalog();
    expect(domains[0].capabilities).toEqual(["COUPLE"]);
    expect(domains[0].disciplines[1].active).toBe(false);
    expect(domains[1].disciplines[0]).toMatchObject({
      code: "BOOGIE",
      clubCount: 1,
      userCount: 0,
    });
  });

  describe("domains", () => {
    it("creates one last, with a code derived from its label", async () => {
      await controller.createDomain(
        {
          label: "Danses du monde",
          capabilities: ["TEAM", "COUPLE"],
        },
        req,
      );
      const data = {
        code: "DANSES_DU_MONDE",
        label: "Danses du monde",
        capabilities: ["COUPLE", "TEAM"],
      };
      expect(prisma.danceDomain.create).toHaveBeenCalledWith(
        expect.objectContaining({ data: { ...data, position: 6 } }),
      );
      expect(audit.record).toHaveBeenCalledWith(prisma, {
        actorId: "admin-1",
        action: "DANCE_DOMAIN_CREATE",
        targetType: "DANCE_DOMAIN",
        targetId: "new",
        before: { code: null, label: null, capabilities: null },
        after: data,
      });
    });

    it.each([
      ["rock", ConflictException],
      ["Empty", ConflictException],
      ["★★", BadRequestException],
    ])("refuses the label %s", async (label, error) => {
      await expect(
        controller.createDomain({ label, capabilities: [] }, req),
      ).rejects.toThrow(error);
      expect(prisma.danceDomain.create).not.toHaveBeenCalled();
    });

    it("refuses one beyond the size the catalog can serve", async () => {
      prisma.danceDomain.findMany.mockResolvedValue(
        Array.from({ length: 50 }, () => CATALOG[2]) as never,
      );
      await expect(
        controller.createDomain({ label: "Encore", capabilities: [] }, req),
      ).rejects.toThrow(ConflictException);
    });

    it("keeps a capability this version does not know", async () => {
      await controller.updateDomain("sport", { capabilities: ["TEAM"] }, req);
      expect(prisma.danceDomain.update).toHaveBeenCalledWith(
        expect.objectContaining({
          data: { capabilities: ["TEAM", "FUTURE"] },
        }),
      );
    });

    it("moves one, renumbers the others and audits one row", async () => {
      await controller.updateDomain("empty", { position: 1 }, req);
      const ranks = prisma.danceDomain.update.mock.calls
        .filter(([args]) => "position" in args.data)
        .map(([args]) => [args.where.id, args.data.position]);
      expect(ranks).toEqual([
        ["empty", 1],
        ["sport", 2],
        ["rock", 3],
      ]);
      expect(audit.record).toHaveBeenCalledTimes(1);
      expect(audit.record).toHaveBeenCalledWith(
        prisma,
        expect.objectContaining({
          before: { code: "EMPTY", position: 3 },
          after: { code: "EMPTY", position: 1 },
        }),
      );
    });

    it("audits nothing for an identical save", async () => {
      await controller.updateDomain("rock", { label: "Rock" }, req);
      expect(audit.record).not.toHaveBeenCalled();
    });

    it("refuses the label of another domain and an unknown id", async () => {
      await expect(
        controller.updateDomain("rock", { label: "vide" }, req),
      ).rejects.toThrow(ConflictException);
      await expect(
        controller.updateDomain("nope", { label: "Autre" }, req),
      ).rejects.toThrow(NotFoundException);
    });

    it("deletes an empty one only, never the default one", async () => {
      await expect(controller.deleteDomain("rock", req)).rejects.toThrow(
        ConflictException,
      );
      await expect(controller.deleteDomain("sport", req)).rejects.toThrow(
        ConflictException,
      );
      expect(prisma.danceDomain.delete).not.toHaveBeenCalled();
      await controller.deleteDomain("empty", req);
      expect(prisma.danceDomain.delete).toHaveBeenCalledTimes(1);
      expect(audit.record).toHaveBeenCalledWith(
        prisma,
        expect.objectContaining({ action: "DANCE_DOMAIN_DELETE" }),
      );
    });
  });

  describe("disciplines", () => {
    it("creates one with normalized aliases, its label included", async () => {
      await controller.createDiscipline(
        { domainId: "rock", label: "Rock sauté", aliases: ["Le Rock Sauté"] },
        req,
      );
      expect(prisma.discipline.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: {
            code: "ROCK_SAUTE",
            label: "Rock sauté",
            aliases: ["rocksaute", "lerocksaute"],
            domainId: "rock",
            position: 3,
          },
        }),
      );
    });

    it("refuses an alias of another discipline, naming it", async () => {
      await expect(
        controller.createDiscipline(
          { domainId: "rock", label: "Swing", aliases: ["Standard"] },
          req,
        ),
      ).rejects.toThrow("« standard » désigne déjà la discipline « STANDARD »");
    });

    it("refuses one beyond the size a domain can serve", async () => {
      prisma.danceDomain.findMany.mockResolvedValue([
        {
          ...CATALOG[1],
          disciplines: Array.from({ length: 100 }, () => discipline("X", 1)),
        },
      ] as never);
      await expect(
        controller.createDiscipline(
          { domainId: "rock", label: "Swing", aliases: [] },
          req,
        ),
      ).rejects.toThrow(ConflictException);
    });

    it("keeps the former name as an alias when renamed", async () => {
      await controller.updateDiscipline(
        "lindy",
        { label: "Lindy hop", position: 1 },
        req,
      );
      expect(prisma.discipline.update).toHaveBeenCalledWith(
        expect.objectContaining({
          data: { label: "Lindy hop", aliases: ["lindy", "lindyhop"] },
        }),
      );
      expect(prisma.discipline.update).toHaveBeenLastCalledWith(
        expect.objectContaining({
          where: { id: "boogie" },
          data: { position: 2 },
        }),
      );
    });

    it("deactivates a used one, but not the last of the default domain", async () => {
      await controller.updateDiscipline("boogie", { active: false }, req);
      expect(audit.record).toHaveBeenCalledWith(
        prisma,
        expect.objectContaining({
          action: "DISCIPLINE_UPDATE",
          before: { code: "BOOGIE", active: true },
          after: { code: "BOOGIE", active: false },
        }),
      );
      await expect(
        controller.updateDiscipline("latin", { active: false }, req),
      ).rejects.toThrow(ConflictException);
    });

    it("deletes only one that nothing uses, outside the default domain", async () => {
      for (const id of ["boogie", "standard"]) {
        await expect(controller.deleteDiscipline(id, req)).rejects.toThrow(
          ConflictException,
        );
      }
      await expect(controller.deleteDiscipline("nope", req)).rejects.toThrow(
        NotFoundException,
      );
      expect(prisma.discipline.delete).not.toHaveBeenCalled();
      await controller.deleteDiscipline("lindy", req);
      expect(prisma.discipline.delete).toHaveBeenCalledTimes(1);
    });

    it("refuses to delete a discipline used by an event (#1024)", async () => {
      prisma.danceDomain.findMany.mockResolvedValue([
        {
          ...CATALOG[1],
          disciplines: [
            discipline("LINDY", 1, {
              _count: { clubs: 0, users: 0, events: 1 },
            }),
          ],
        },
      ] as never);
      await expect(controller.deleteDiscipline("lindy", req)).rejects.toThrow(
        ConflictException,
      );
      expect(prisma.discipline.delete).not.toHaveBeenCalled();
    });

    it("answers 409 when it gets used during the delete", async () => {
      prisma.discipline.delete.mockRejectedValueOnce(
        new Prisma.PrismaClientKnownRequestError("fk", {
          code: "P2003",
          clientVersion: "7",
        }),
      );
      await expect(controller.deleteDiscipline("lindy", req)).rejects.toThrow(
        ConflictException,
      );
      prisma.discipline.delete.mockRejectedValueOnce(new Error("db down"));
      await expect(controller.deleteDiscipline("lindy", req)).rejects.toThrow(
        "db down",
      );
    });
  });
});
