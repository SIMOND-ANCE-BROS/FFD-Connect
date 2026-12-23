import { BadRequestException, NotFoundException } from "@nestjs/common";
import { PrismaClient } from "@prisma/client";
import { DeepMockProxy, mockDeep } from "jest-mock-extended";
import {
  readClubDisciplines,
  replaceClubDisciplines,
} from "./club-disciplines";

const row = (code: string, domain: string, capabilities: string[]) => ({
  code,
  label: `Label ${code}`,
  domain: { code: domain, label: domain, capabilities },
});

describe("club disciplines (#1025)", () => {
  let db: DeepMockProxy<PrismaClient>;

  beforeEach(() => {
    db = mockDeep<PrismaClient>();
  });

  describe("readClubDisciplines", () => {
    it("unites the known capabilities of the domains, without duplicates", async () => {
      db.discipline.findMany.mockResolvedValueOnce([
        row("LATIN", "LATINES_STANDARDS", ["COUPLE", "PASSPORT"]),
        row("ROCK", "ROCK_SWING", ["COUPLE", "TEAM", "NOT_A_CAPABILITY"]),
      ] as never);

      await expect(readClubDisciplines(db, "c1")).resolves.toEqual({
        disciplines: [
          {
            code: "LATIN",
            label: "Label LATIN",
            domainCode: "LATINES_STANDARDS",
          },
          { code: "ROCK", label: "Label ROCK", domainCode: "ROCK_SWING" },
        ],
        capabilities: ["COUPLE", "PASSPORT", "TEAM"],
        declared: true,
      });
      expect(db.discipline.findMany).toHaveBeenCalledTimes(1);
    });

    it("falls back to sport dance for a club that declared nothing", async () => {
      db.discipline.findMany
        .mockResolvedValueOnce([])
        .mockResolvedValueOnce([
          row("LATIN", "LATINES_STANDARDS", ["COUPLE"]),
        ] as never);

      const result = await readClubDisciplines(db, "c1");
      expect(result.declared).toBe(false);
      expect(result.disciplines.map((d) => d.code)).toEqual(["LATIN"]);
      expect(db.discipline.findMany).toHaveBeenLastCalledWith(
        expect.objectContaining({
          where: { active: true, domain: { code: "LATINES_STANDARDS" } },
        }),
      );
    });
  });

  describe("replaceClubDisciplines", () => {
    beforeEach(() => {
      db.club.findUnique.mockResolvedValue({ id: "c1" } as never);
    });

    it("drops the others, adds the new ones and reports both lists", async () => {
      db.discipline.findMany
        .mockResolvedValueOnce([
          { id: "d-std", code: "STANDARD" },
          { id: "d-lat", code: "LATIN" },
        ] as never)
        .mockResolvedValueOnce([
          { id: "d-lat", code: "LATIN" },
          { id: "d-ten", code: "TEN_DANCE" },
        ] as never);

      await expect(
        replaceClubDisciplines(db, "c1", ["TEN_DANCE", "LATIN", "LATIN"]),
      ).resolves.toEqual({
        before: ["LATIN", "STANDARD"],
        after: ["LATIN", "TEN_DANCE"],
      });
      expect(db.clubDiscipline.deleteMany).toHaveBeenCalledWith({
        where: { clubId: "c1", disciplineId: { notIn: ["d-lat", "d-ten"] } },
      });
      expect(db.clubDiscipline.createMany).toHaveBeenCalledWith({
        data: [
          { clubId: "c1", disciplineId: "d-lat" },
          { clubId: "c1", disciplineId: "d-ten" },
        ],
        skipDuplicates: true,
      });
    });

    it("refuses an unknown or inactive discipline and writes nothing", async () => {
      db.discipline.findMany
        .mockResolvedValueOnce([])
        .mockResolvedValueOnce([{ id: "d-lat", code: "LATIN" }] as never);

      const attempt = replaceClubDisciplines(db, "c1", ["LATIN", "NOPE"]);
      await expect(attempt).rejects.toThrow(BadRequestException);
      await expect(attempt).rejects.toThrow("NOPE");
      expect(db.clubDiscipline.deleteMany).not.toHaveBeenCalled();
      expect(db.clubDiscipline.createMany).not.toHaveBeenCalled();
    });

    it("answers 404 for an unknown club", async () => {
      db.club.findUnique.mockResolvedValue(null);
      await expect(
        replaceClubDisciplines(db, "nope", ["LATIN"]),
      ).rejects.toThrow(NotFoundException);
    });
  });
});
