import { useEffect, useRef } from 'react';
import { useNavigate } from 'react-router';

const FROM_DECISION = { fromDecision: true } as const;

/** Whether the page was opened by the decision taken on the previous request. */
export const cameFromDecision = (state: unknown): boolean =>
  typeof state === 'object' && state !== null && 'fromDecision' in state;

/**
 * After a decision, opens the longest-waiting request of the same queue
 * (#1419), or the home page once the queue is empty. `readIds` returns the
 * first pending ids; `pathOf` the page of one of them. When the queue cannot
 * be read, or the admin already left, nothing moves.
 */
export function useOpenNextRequest(
  currentId: string,
  readIds: () => Promise<string[]>,
  pathOf: (id: string) => string,
): () => Promise<void> {
  const navigate = useNavigate();
  const shownId = useRef<string | null>(null);
  useEffect(() => {
    shownId.current = currentId;
    return () => {
      shownId.current = null;
    };
  }, [currentId]);

  return async () => {
    const ids = await readIds().catch(() => null);
    if (!ids || shownId.current !== currentId) return;
    // The list may have been read before the decision was visible in it.
    const next = ids.find((id) => id !== currentId);
    if (next) navigate(pathOf(next), { state: FROM_DECISION });
    else navigate('/');
  };
}
