/**
 * Environment of the mocked e2e suite (`test/jest-e2e.json`, #572).
 *
 * These specs replace Prisma (or the services that use it) with mocks: they
 * need no database, no `.env.test` and no Redis. Specs that do use the real
 * database are named `*-db.e2e-spec.ts` (or `*-integration.e2e-spec.ts`) and
 * run in the integration suite (`test/jest-integration.json`).
 *
 * The app still validates its environment at boot (src/config/env.validation.ts),
 * so it gets placeholder values here. DATABASE_URL is always replaced by an
 * unreachable address, even when the shell or CI sets one: every query then
 * fails with `Can't reach database server` (P1001) instead of passing only
 * where a database happens to run. A spec whose assertions depend on a query
 * fails; a query whose error the app catches (a background pass, a best-effort
 * write) only logs that message. The boot passes that query the database are
 * switched off in `applyE2EOverrides` (test/test-app.factory.ts, #1113), so a
 * clean run logs none: a new one points to a spec reaching the database.
 */
process.env.DATABASE_URL = "postgresql://e2e:e2e@127.0.0.1:1/no-database";
process.env.JWT_SECRET ??= "e2e-placeholder-jwt-secret-min-32-chars";
