import { ApiPropertyOptional, OmitType } from "@nestjs/swagger";
import { Type } from "class-transformer";
import { IsInt, IsOptional, Max, Min } from "class-validator";
import { PaginationParamsDto } from "../../common/dto/pagination-params.dto";

/**
 * The app loads the whole music catalogue (about 10 000 tracks, #967). With
 * the usual cap of 100 that takes as many requests as the rate limit allows
 * in a minute, so the end of the catalogue was refused (429).
 */
export const MAX_LIBRARY_TAKE = 1000;

export class TrackListQueryDto extends OmitType(PaginationParamsDto, [
  "take",
] as const) {
  @ApiPropertyOptional({
    description: "Number of items to take",
    minimum: 1,
    maximum: MAX_LIBRARY_TAKE,
    default: 10,
  })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(MAX_LIBRARY_TAKE)
  take?: number = 10;
}
