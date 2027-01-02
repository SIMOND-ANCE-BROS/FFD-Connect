import * as crypto from "crypto";

/**
 * Challenges of the restore keys (#1557, ADR-0031). Stateless: the server
 * signs them, so an anonymous request stores nothing. Layout, in bytes:
 * issue date (8) + random (16) + HMAC (32). The HMAC covers the purpose, so a
 * challenge issued to sign in never registers a key, nor one account's
 * challenge another account's key.
 */
export const RESTORE_CHALLENGE_TTL_MS = 5 * 60_000;

/** `"session"`, or `"register:<user id>"`. */
export type RestoreChallengePurpose = "session" | `register:${string}`;

const DATE_BYTES = 8;
const BODY_BYTES = DATE_BYTES + 16;
const MAC_BYTES = 32;

function macOf(
  secret: string,
  purpose: RestoreChallengePurpose,
  body: Buffer,
): Buffer {
  // A key of its own: the JWT secret itself only ever signs JWTs.
  const key = crypto
    .createHmac("sha256", secret)
    .update("ffd:restore-key-challenge:v1")
    .digest();
  return crypto
    .createHmac("sha256", key)
    .update(purpose)
    .update("\0")
    .update(body)
    .digest();
}

export function issueRestoreChallenge(
  secret: string,
  purpose: RestoreChallengePurpose,
  now = Date.now(),
): Uint8Array<ArrayBuffer> {
  const body = crypto.randomBytes(BODY_BYTES);
  body.writeBigUInt64BE(BigInt(now), 0);
  return new Uint8Array(Buffer.concat([body, macOf(secret, purpose, body)]));
}

/** What a challenge looks like once in the phone's answer. */
const ENCODED = new RegExp(
  `^[\\w-]{${Math.ceil(((BODY_BYTES + MAC_BYTES) * 4) / 3)}}$`,
);

/**
 * Issue date of a genuine, unexpired challenge (base64url), else null. The
 * WebAuthn library hands over whatever JSON value the phone's answer holds:
 * the type is checked first, `Buffer.from({ length: 1e9 })` would allocate it.
 */
export function readRestoreChallenge(
  secret: string,
  purpose: RestoreChallengePurpose,
  challenge: unknown,
  now = Date.now(),
): Date | null {
  if (typeof challenge !== "string" || !ENCODED.test(challenge)) return null;
  const bytes = Buffer.from(challenge, "base64url");
  const body = bytes.subarray(0, BODY_BYTES);
  if (
    !crypto.timingSafeEqual(
      bytes.subarray(BODY_BYTES),
      macOf(secret, purpose, body),
    )
  ) {
    return null;
  }
  const issuedAt = Number(body.readBigUInt64BE(0));
  return now - issuedAt > RESTORE_CHALLENGE_TTL_MS ? null : new Date(issuedAt);
}
