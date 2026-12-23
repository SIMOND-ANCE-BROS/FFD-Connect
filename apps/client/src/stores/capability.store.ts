import type { DanceCapability } from "@ffd-connect/shared";
import { create } from "zustand";
import { ClubDisciplinesApi } from "../services/api/club-disciplines-api";
import { onSessionEnd } from "../services/sessionCleanup";
import { createLogger } from "../utils/logger";
import {
  currentSessionGeneration,
  isSameSession,
} from "../utils/sessionGeneration";
import { useAuthStore } from "./auth.store";

const logger = createLogger("CapabilityStore");

/** `null` = not known (loading, offline, guest, older backend). */
export type KnownCapabilities = readonly DanceCapability[] | null;

interface CapabilityState {
  capabilities: KnownCapabilities;
  /** Reads the account's capabilities; a failure keeps the current ones. */
  load: () => Promise<void>;
}

export const useCapabilityStore = create<CapabilityState>((set) => ({
  capabilities: null,
  load: async () => {
    const auth = useAuthStore.getState();
    if (!auth.isLoggedIn || auth.isGuest) return;
    const startedIn = currentSessionGeneration();
    try {
      const capabilities = await ClubDisciplinesApi.getMyCapabilities();
      // Never another account's screens after an identity change (#892).
      if (isSameSession(startedIn)) set({ capabilities });
    } catch (error) {
      logger.warn("Capabilities not loaded", error);
    }
  },
}));

onSessionEnd(() => useCapabilityStore.setState({ capabilities: null }));

/**
 * The one test of what to show (ADR-0026, #1026): a capability, never a
 * discipline code. Nothing is hidden while the capabilities are unknown, so
 * the app keeps its current screens offline and on an older backend.
 */
export function hasCapability(
  capabilities: KnownCapabilities,
  capability: DanceCapability,
): boolean {
  return capabilities === null || capabilities.includes(capability);
}

/** Whether the connected account uses this feature. */
export const useHasCapability = (capability: DanceCapability): boolean =>
  useCapabilityStore((s) => hasCapability(s.capabilities, capability));

/**
 * Loads the capabilities now and at every identity switch (login, both ends
 * of a support access). Started once by the app root; returns the
 * unsubscribe.
 */
export function watchCapabilities(): () => void {
  void useCapabilityStore.getState().load();
  return useAuthStore.subscribe((state, previous) => {
    if (
      state.isLoggedIn !== previous.isLoggedIn ||
      state.isGuest !== previous.isGuest ||
      state.impersonating !== previous.impersonating ||
      state.impersonatedName !== previous.impersonatedName
    ) {
      void useCapabilityStore.getState().load();
    }
  });
}
