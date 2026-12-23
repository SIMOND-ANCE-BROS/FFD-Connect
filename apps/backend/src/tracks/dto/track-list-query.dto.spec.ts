import { plainToInstance } from "class-transformer";
import { validate } from "class-validator";
import { TrackListQueryDto } from "./track-list-query.dto";

const errorsFor = (query: Record<string, string>) =>
  validate(plainToInstance(TrackListQueryDto, query));

describe("TrackListQueryDto", () => {
  it("accepts a page of 1000 tracks (#967)", async () => {
    expect(await errorsFor({ skip: "30", take: "1000" })).toHaveLength(0);
  });

  it("still bounds the page", async () => {
    expect(await errorsFor({ take: "1001" })).toHaveLength(1);
    expect(await errorsFor({ take: "0" })).toHaveLength(1);
    expect(await errorsFor({ skip: "-1" })).toHaveLength(1);
  });
});
