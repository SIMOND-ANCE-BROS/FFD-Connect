import { useEffect, useRef } from 'react';
import { useNavigate } from 'react-router';
import { useSession } from '../session/sessionStore';

const FROM_DECISION = { fromDecision: true } as const;

/** Whether the page was opened by the decision taken on the previous request. */
export const cameFromDecision = (state: unknown): boolean =>
  typeof state === 'object' && state !== null && 'fromDecision' in state;

/** Rows of the queue read to find the next request. */
export const NEXT_REQUESTS_READ = 20;

interface QueuedRequest {
  id: string;
  submittedAt: string | null;
  user: { id: string };
}

/**
 * The request to open after `current`, in a queue sorted oldest first: the one
 * that follows it, so a request left for later does not come back after each
 * decision, else the oldest. Never the admin's own: the API refuses that decision.
 */
export function nextRequestId(
  queue: readonly QueuedRequest[],
  current: Pick<QueuedRequest, 'id' | 'submittedAt'>,
  adminId: string | undefined,
): string | null {
  // The list may have been read before the decision was visible in it.
  const open = queue.filter((r) => r.id !== current.id && r.user.id !== adminId);
  const time = (r: Pick<QueuedRequest, 'submittedAt'>) => Date.parse(r.submittedAt ?? '') || 0;
  return (open.find((r) => time(r) >= time(current)) ?? open[0])?.id ?? null;
}

/**
 * After a decision, opens the next request of the same queue (#1419), or the
 * home page once nothing is left. `readQueue` returns the pending requests,
 * oldest first; `pathOf` the page of one of them. When the queue cannot be
 * read, or the admin already left, nothing moves.
 */
export function useOpenNextRequest(
  readQueue: () => Promise<QueuedRequest[]>,
  pathOf: (id: string) => string,
): (current: Pick<QueuedRequest, 'id' | 'submittedAt'>) => Promise<void> {
  const navigate = useNavigate();
  const adminId = useSession((s) => s.user?.id);
  const mounted = useRef(false);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  return async (current) => {
    const queue = await readQueue().catch(() => null);
    if (!queue || !mounted.current) return;
    const next = nextRequestId(queue, current, adminId);
    if (next) navigate(pathOf(next), { state: FROM_DECISION });
    else navigate('/');
  };
}
