import * as fs from "fs";
import * as path from "path";

/** A row of `_prisma_migrations`, reduced to what decides the boot path. */
export interface AppliedMigrationRow {
  migration_name: string;
  finished_at: Date | null;
  rolled_back_at: Date | null;
}

/**
 * True only when `prisma migrate deploy` would have nothing to do: every
 * migration shipped in the image is finished in the database, and none is left
 * in a failed state (which `migrate deploy` must keep reporting as P3009).
 *
 * Migrations known to the database but not to the image are fine: that is an
 * older image running after a rollback (ADR-0017).
 */
export function isSchemaUpToDate(
  shipped: readonly string[],
  rows: readonly AppliedMigrationRow[],
): boolean {
  if (shipped.length === 0) return false;
  const active = rows.filter((row) => row.rolled_back_at === null);
  if (active.some((row) => row.finished_at === null)) return false;
  const finished = new Set(active.map((row) => row.migration_name));
  return shipped.every((name) => finished.has(name));
}

/**
 * Names of the migrations shipped with the running code, read from disk (the
 * process runs from the backend directory, in the image as in development).
 */
export function readShippedMigrations(): string[] {
  return fs
    .readdirSync(path.resolve("prisma/schema/migrations"), {
      withFileTypes: true,
    })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name);
}
