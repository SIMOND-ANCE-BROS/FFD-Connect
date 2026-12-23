import { plainToInstance } from "class-transformer";
import { validate } from "class-validator";
import { CompetitionListQueryDto } from "./competition-list-query.dto";

const parse = async (query: Record<string, string>) => {
  const dto = plainToInstance(CompetitionListQueryDto, query);
  const errors = await validate(dto, {
    whitelist: true,
    forbidNonWhitelisted: true,
  });
  return { dto, invalid: errors.map((error) => error.property) };
};

describe("CompetitionListQueryDto", () => {
  it("accepts the query of older app versions (pagination only)", async () => {
    const { dto, invalid } = await parse({ skip: "10", take: "10" });
    expect(invalid).toEqual([]);
    expect(dto).toMatchObject({ skip: 10, take: 10 });
    expect(dto.period).toBeUndefined();
    expect(dto.registered).toBeUndefined();
  });

  it.each([
    ["true", true],
    ["false", false],
  ])("reads registered=%s", async (registered, expected) => {
    const { dto, invalid } = await parse({ period: "PAST", registered });
    expect(invalid).toEqual([]);
    expect(dto).toMatchObject({ period: "PAST", registered: expected });
  });

  it("refuses unknown values", async () => {
    const { invalid } = await parse({ period: "ALL", registered: "yes" });
    expect(invalid.sort()).toEqual(["period", "registered"]);
  });
});
