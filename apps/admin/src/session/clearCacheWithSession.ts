import type { QueryClient } from '@tanstack/react-query';
import { useSession } from './sessionStore';

/**
 * Forgets every API answer when the admin leaves (sign-out here or in another
 * tab, expired session) or changes: they hold personal data, which would
 * otherwise stay in the tab for the next person. Returns the unsubscribe.
 */
export function clearCacheWithSession(queryClient: QueryClient): () => void {
  return useSession.subscribe((state, previous) => {
    if (previous.user && previous.user.id !== state.user?.id) queryClient.clear();
  });
}
