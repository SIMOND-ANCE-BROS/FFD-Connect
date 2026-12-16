import { INestApplication, ValidationPipe } from "@nestjs/common";
import { getQueueToken } from "@nestjs/bullmq";
import {
  ThrottlerGuard,
  ThrottlerStorage,
  ThrottlerStorageService,
} from "@nestjs/throttler";
import { TestingModuleBuilder } from "@nestjs/testing";
import { SessionCleanupService } from "./../src/auth/session-cleanup.service";
import { ResultsNotificationScheduler } from "./../src/competitions/services/results-notification.scheduler";
import { API_GLOBAL_PREFIX } from "./../src/common/api-prefix";
import { HEALTH_PREFIX_EXCLUDE } from "./../src/health/health.controller";
import { ThrottlerUserGuard } from "./../src/common/guards/throttler-user.guard";
import { MetricsService } from "./../src/common/metrics/metrics.service";
import { SyncProcessor } from "./../src/competitions/sync.processor";
import { UPLOADS_FALLBACK_PREFIX_EXCLUDE } from "./../src/tracks/uploads-fallback.controller";
import { UsageRetentionService } from "./../src/analytics/usage-retention.service";
import { HealthDataRetentionService } from "./../src/licenses/health-data-retention.service";
import { InactiveAccountPurgeService } from "./../src/users/inactive-account-purge.service";

/**
 * Configure l'application de test avec la même configuration que main.ts
 * (ValidationPipe, etc.) pour que les tests E2E reflètent le comportement réel.
 */

export async function configureTestApp(app: INestApplication): Promise<void> {
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
    }),
  );
  app.setGlobalPrefix(API_GLOBAL_PREFIX, {
    exclude: [...HEALTH_PREFIX_EXCLUDE, UPLOADS_FALLBACK_PREFIX_EXCLUDE],
  });
}

const mockQueue = {
  add: jest.fn(),
  getJobCounts: jest.fn().mockResolvedValue({}),
  close: jest.fn(),
};

/**
 * Retention and purge passes that query the database when the app boots
 * (#1113). Only their boot trigger is switched off: the services stay real,
 * so a spec can still call their methods (e.g. `aggregatedUntil`). Their
 * hourly `@Cron` never fires during a test run.
 */
const BOOT_PASS_SERVICES = [
  UsageRetentionService,
  HealthDataRetentionService,
  InactiveAccountPurgeService,
];

function disableBootPasses(): void {
  for (const service of BOOT_PASS_SERVICES) {
    jest
      .spyOn(service.prototype, "onModuleInit")
      .mockImplementation(() => undefined);
  }
}

/**
 * Applies standard overrides to prevent background services and
 * open handles from interfering with e2e tests.
 * BullMQ uses real Redis (available in CI) — we only mock the queues
 * and background services that would cause side effects.
 */
export function applyE2EOverrides(
  builder: TestingModuleBuilder,
): TestingModuleBuilder {
  disableBootPasses();
  return (
    builder
      .overrideProvider(SessionCleanupService)
      .useValue({
        onModuleInit: jest.fn(),
        cleanupExpiredSessions: jest.fn(),
        manualCleanup: jest.fn(),
      })
      // Results notification pass (#713): no boot pass against the test DB.
      .overrideProvider(ResultsNotificationScheduler)
      .useValue({
        onModuleInit: jest.fn(),
        handleCron: jest.fn(),
        runPass: jest.fn(),
      })
      .overrideProvider(MetricsService)
      .useValue({
        onModuleInit: jest.fn(),
        recordHttpMetric: jest.fn(),
        recordDatabaseMetric: jest.fn(),
      })
      .overrideProvider(SyncProcessor)
      .useValue({ process: jest.fn() })
      .overrideProvider(getQueueToken("ffd-sync"))
      .useValue(mockQueue)
      .overrideGuard(ThrottlerGuard)
      .useValue({ canActivate: () => true })
      .overrideGuard(ThrottlerUserGuard)
      .useValue({ canActivate: () => true })
      .overrideProvider(ThrottlerStorageService)
      .useValue({
        increment: jest.fn().mockResolvedValue({
          totalHits: 1,
          timeToExpire: 60000,
          isBlocked: false,
          timeToBlockExpire: 0,
        }),
      })
      .overrideProvider(ThrottlerStorage)
      .useValue({
        increment: jest.fn().mockResolvedValue({
          totalHits: 1,
          timeToExpire: 60000,
          isBlocked: false,
          timeToBlockExpire: 0,
        }),
      })
  );
}
