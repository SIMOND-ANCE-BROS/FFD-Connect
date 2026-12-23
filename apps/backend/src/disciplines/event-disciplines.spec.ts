import type { PrismaClient } from "@prisma/client";
import { mockDeep, type DeepMockProxy } from "jest-mock-extended";
import { eventDisciplineCode, withDisciplineIds } from "./event-disciplines";

describe("event disciplines (#1024)", () => {
  let prisma: DeepMockProxy<PrismaClient>;

  beforeEach(() => {
    prisma = mockDeep<PrismaClient>();
  });

  it.each([
    ["Latin", "LATIN"],
    [" latines ", "LATIN"],
    ["Standards", "STANDARD"],
    ["10  danses", "TEN_DANCE"],
    ["Solo Team", null],
    ["", null],
    [null, null],
  ])("maps the category %p to %p", (category, code) => {
    expect(eventDisciplineCode(category)).toBe(code);
  });

  it("adds the discipline of each event, null when there is none", async () => {
    prisma.discipline.findMany.mockResolvedValue([
      { id: "d-latin", code: "LATIN" },
    ] as never);

    await expect(
      withDisciplineIds(prisma, [
        { category: "Latin", ageGroup: "Adult" },
        { category: "Standard", ageGroup: "Adult" },
        { category: "Solo Team", ageGroup: "Senior" },
        { category: "Latine", ageGroup: "Senior" },
      ]),
    ).resolves.toEqual([
      { category: "Latin", ageGroup: "Adult", disciplineId: "d-latin" },
      // Missing from the catalog: the event is still written.
      { category: "Standard", ageGroup: "Adult", disciplineId: null },
      { category: "Solo Team", ageGroup: "Senior", disciplineId: null },
      { category: "Latine", ageGroup: "Senior", disciplineId: "d-latin" },
    ]);
    expect(prisma.discipline.findMany).toHaveBeenCalledTimes(1);
    expect(prisma.discipline.findMany).toHaveBeenCalledWith({
      where: { code: { in: ["LATIN", "STANDARD"] } },
      select: { id: true, code: true },
      take: 2,
    });
  });

  it("reads nothing when no category names a discipline", async () => {
    await expect(
      withDisciplineIds(prisma, [{ category: "Solo Team" }]),
    ).resolves.toEqual([{ category: "Solo Team", disciplineId: null }]);
    expect(prisma.discipline.findMany).not.toHaveBeenCalled();
  });
});
