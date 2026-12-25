import { ForbiddenException, Logger } from "@nestjs/common";

const logger = new Logger("Cors");
/** The header is chosen by the caller: never log it whole. */
const MAX_LOGGED_ORIGIN = 100;

type OriginCallback = (err: Error | null, allow?: boolean) => void;

/**
 * `origin` option of the HTTP CORS setup: lets the allowed origins through, and
 * requests without an origin (mobile app, curl).
 *
 * An unknown origin is refused with a 403, not a bare Error: that answered 500
 * and sent every passing bot to Sentry as a server failure. The origin is
 * logged, so that one of our sites missing from CORS_ORIGINS can be told apart.
 */
export function corsOriginCheck(allowedOrigins: readonly string[]) {
  return (origin: string | undefined, callback: OriginCallback): void => {
    if (!origin || allowedOrigins.includes(origin)) {
      callback(null, true);
    } else {
      logger.warn(
        `Origin refused: ${JSON.stringify(origin.slice(0, MAX_LOGGED_ORIGIN))}`,
      );
      callback(new ForbiddenException("Not allowed by CORS"));
    }
  };
}
