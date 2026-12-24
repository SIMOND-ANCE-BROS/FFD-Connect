import type { ThrottlerModuleOptions } from "@nestjs/throttler";

/** Global rate limit, and the message of every 429 of the API. */
export const THROTTLER_OPTIONS = {
  throttlers: [
    {
      ttl: 60000, // 1 minute
      limit: 100, // 100 requests per minute
    },
  ],
  // Shown as is by the apps (login, sign-up…): never the library's default.
  errorMessage: "Trop de demandes. Réessayez dans quelques minutes.",
} satisfies ThrottlerModuleOptions;
