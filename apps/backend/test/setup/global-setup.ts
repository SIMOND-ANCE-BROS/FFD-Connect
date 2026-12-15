import * as dotenv from "dotenv";
import * as path from "path";
import { prepareTestDatabaseWithPrisma } from "../../scripts/prepare-test-db";

export default function globalSetup() {
  // Load test environment variables only if not already set (CI injects them directly).
  // Local runs: copy .env.test.example to .env.test (see test/README.md).
  if (!process.env.DATABASE_URL) {
    dotenv.config({
      path: path.resolve(__dirname, "../../.env.test"),
      quiet: true,
    });
  }

  // Real migration chain (`prisma migrate deploy`), not `db push` (#272).
  // Runs once per jest invocation; a no-op when the database is up to date.
  // Fails fast with an explicit message when DATABASE_URL is still missing.
  prepareTestDatabaseWithPrisma();
}
