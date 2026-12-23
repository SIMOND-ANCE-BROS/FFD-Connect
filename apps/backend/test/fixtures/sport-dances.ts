import type { DanceTempo } from "@ffd-connect/shared";
import { readFileSync } from "fs";
import { join } from "path";

/**
 * The ten dances of sport dance, as inserted by the migration
 * 20261223120000_dances (checked by test/disciplines.integration-spec.ts).
 */
export const SPORT_DANCES = JSON.parse(
  readFileSync(join(__dirname, "dances.json"), "utf8"),
) as readonly DanceTempo[];
