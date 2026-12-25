import { ForbiddenException } from "@nestjs/common";

type OriginCallback = (err: Error | null, allow?: boolean) => void;

/**
 * `origin` option of the HTTP CORS setup: lets the allowed origins through, and
 * requests without an origin (mobile app, curl).
 *
 * An unknown origin is refused with a 403, not a bare Error: that answered 500
 * and sent every passing bot to Sentry as a server failure.
 */
export function corsOriginCheck(allowedOrigins: readonly string[]) {
  return (origin: string | undefined, callback: OriginCallback): void => {
    if (!origin || allowedOrigins.includes(origin)) {
      callback(null, true);
    } else {
      callback(new ForbiddenException("Not allowed by CORS"));
    }
  };
}
