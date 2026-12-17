/**
 * Payload of a JWT, read WITHOUT verifying it: only to name a local key or the
 * account a local entry belongs to, never to trust anything sent to the
 * server. Undefined when unreadable.
 */
function claimsOf(
  token: string | undefined,
): Record<string, unknown> | undefined {
  try {
    const payload = token?.split(".")[1];
    if (!payload) return undefined;
    const base64 = payload.replace(/-/g, "+").replace(/_/g, "/");
    const claims: unknown = JSON.parse(atob(base64));
    return typeof claims === "object" && claims !== null
      ? (claims as Record<string, unknown>)
      : undefined;
  } catch {
    return undefined;
  }
}

function stringClaim(
  token: string | undefined,
  name: string,
): string | undefined {
  const value = claimsOf(token)?.[name];
  return typeof value === "string" && value.length > 0 ? value : undefined;
}

/** `sub` of a JWT (see claimsOf: unverified). Undefined when unreadable. */
export function subjectOf(token: string | undefined): string | undefined {
  return stringClaim(token, "sub");
}

/**
 * Support access marker of a JWT (#914): the `impersonatedBy` claim the
 * backend puts on a support access token, undefined on a regular session.
 * Unverified, like subjectOf: only tells local data of a support access apart
 * from the target account's own.
 */
export function supportActorOf(token: string | undefined): string | undefined {
  return stringClaim(token, "impersonatedBy");
}
