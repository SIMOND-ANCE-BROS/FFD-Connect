/**
 * `sub` of a JWT, read WITHOUT verifying it: only to name a local key or the
 * account a local entry belongs to, never to trust anything sent to the
 * server. Undefined when unreadable.
 */
export function subjectOf(token: string | undefined): string | undefined {
  try {
    const payload = token?.split(".")[1];
    if (!payload) return undefined;
    const base64 = payload.replace(/-/g, "+").replace(/_/g, "/");
    const { sub } = JSON.parse(atob(base64)) as { sub?: unknown };
    return typeof sub === "string" && sub.length > 0 ? sub : undefined;
  } catch {
    return undefined;
  }
}
