import { Type } from "class-transformer";
import {
  ArrayMaxSize,
  Equals,
  IsArray,
  IsIn,
  Matches,
  ValidateNested,
} from "class-validator";

/** Name of the job that follows one change of the linked extranet. */
export const FEDERATION_CHANGE_JOB = "federation-change";

/** Calendar, entries, results: what the linked extranet says has changed. */
export const FEDERATION_CHANGES = [
  "calendrier",
  "inscriptions",
  "resultats",
] as const;

export class FederationChangeDto {
  /** The extranet's own identifier of the competition. */
  @Matches(/^[A-Za-z0-9_-]{1,40}$/)
  competition!: string;

  @IsIn(FEDERATION_CHANGES)
  what!: (typeof FEDERATION_CHANGES)[number];
}

export class FederationChangesDto {
  @Equals(1)
  version!: number;

  @IsArray()
  @ArrayMaxSize(500)
  @ValidateNested({ each: true })
  @Type(() => FederationChangeDto)
  changed!: FederationChangeDto[];
}

const FFD_ID_PREFIX = "/federal_actions/";

/** `Competition.ffdId` of a competition of the extranet. */
export function ffdIdOf(competition: string): string {
  return `${FFD_ID_PREFIX}${competition}`;
}

/** The reverse: null for a competition that does not come from it. */
export function federationIdOf(ffdId: string | null): string | null {
  return ffdId?.startsWith(FFD_ID_PREFIX)
    ? ffdId.slice(FFD_ID_PREFIX.length)
    : null;
}
