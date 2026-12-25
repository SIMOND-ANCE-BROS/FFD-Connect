/**
 * Fast "is the schema already up to date?" check, run by docker-entrypoint.sh
 * at every container start, i.e. at every scale-from-zero wake.
 *
 * `prisma migrate deploy` with nothing to apply costs several seconds on the
 * 0.5 vCPU of the container (CLI + schema engine start). One SELECT answers the
 * same question. The deploy pipeline has already migrated the database
 * (ADR-0025), so this is the normal case. Not run when MIGRATE_ON_BOOT=false.
 *
 * Exit code 0: nothing to apply, the CLI can be skipped. Any other outcome
 * (pending or failed migration, no table yet, database unreachable) exits 1 and
 * the entrypoint runs `prisma migrate deploy` exactly as before.
 */
import { Client } from "pg";
import {
  type AppliedMigrationRow,
  isSchemaUpToDate,
  readShippedMigrations,
} from "../src/health/schema-state.util";

const TIMEOUT_MS = 5000;

async function main(): Promise<boolean> {
  const client = new Client({
    connectionString: process.env.DATABASE_URL,
    connectionTimeoutMillis: TIMEOUT_MS,
    query_timeout: TIMEOUT_MS,
  });
  try {
    await client.connect();
    const { rows } = await client.query<AppliedMigrationRow>(
      "SELECT migration_name, finished_at, rolled_back_at FROM _prisma_migrations",
    );
    return isSchemaUpToDate(readShippedMigrations(), rows);
  } finally {
    await client.end().catch(() => undefined);
  }
}

main()
  .then((upToDate) => process.exit(upToDate ? 0 : 1))
  .catch((error: unknown) => {
    // Code only: a connection error message can carry the database host.
    const code = (error as { code?: unknown } | null)?.code;
    console.warn(
      `Schema check inconclusive (${typeof code === "string" ? code : "unknown error"})`,
    );
    process.exit(1);
  });
