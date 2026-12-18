import { prepareTestDatabaseWithPrisma } from "./prepare-test-db";
import { TestDatabasePreparationError } from "./prepare-test-db.utils";

describe("prepareTestDatabaseWithPrisma", () => {
  const original = process.env.DATABASE_URL;

  afterEach(() => {
    if (original === undefined) delete process.env.DATABASE_URL;
    else process.env.DATABASE_URL = original;
  });

  // #572: a fresh checkout has no .env.test; the integration globalSetup must
  // stop at once and say how to get one, instead of running Prisma blind.
  it("fails fast, pointing at .env.test.example, when DATABASE_URL is missing", () => {
    delete process.env.DATABASE_URL;

    expect(() => prepareTestDatabaseWithPrisma()).toThrow(
      TestDatabasePreparationError,
    );
    expect(() => prepareTestDatabaseWithPrisma()).toThrow(
      /DATABASE_URL is not set.*\.env\.test\.example/,
    );
  });
});
