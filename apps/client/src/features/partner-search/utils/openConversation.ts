/**
 * The conversation on screen (#8). A push about it refreshes it instead of
 * interrupting the person with an alert saying what they are looking at.
 */
let open: { matchId: string; refresh: () => void } | null = null;

export function registerOpenConversation(
  matchId: string,
  refresh: () => void,
): () => void {
  const entry = { matchId, refresh };
  open = entry;
  return () => {
    if (open === entry) open = null;
  };
}

/** True when the push is about the conversation on screen, now refreshed. */
export function refreshOpenConversation(data: unknown): boolean {
  if (typeof data !== "object" || data === null || !open) return false;
  const { type, matchId } = data as Record<string, unknown>;
  if (type !== "PARTNER_SEARCH" || matchId !== open.matchId) return false;
  open.refresh();
  return true;
}
