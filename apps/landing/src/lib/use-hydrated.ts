import { useSyncExternalStore } from 'react';

const neverChanges = () => () => {};

/** False in the pre-rendered HTML and while React adopts it, true afterwards. */
export function useHydrated(): boolean {
  return useSyncExternalStore(
    neverChanges,
    () => true,
    () => false,
  );
}
