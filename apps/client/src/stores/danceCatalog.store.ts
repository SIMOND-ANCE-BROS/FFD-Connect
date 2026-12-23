import AsyncStorage from "@react-native-async-storage/async-storage";
import type { DanceTempo } from "@ffd-connect/shared";
import { useEffect, useMemo } from "react";
import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";
import {
  ClubDisciplinesApi,
  type DanceDomainCatalogItemDto,
} from "../services/api/club-disciplines-api";
import { createLogger } from "../utils/logger";
import {
  dancesOf,
  tempoUnitOf,
  toDanceGroups,
  type DanceGroup,
  type TempoUnit,
} from "../utils/danceCatalog";

const logger = createLogger("DanceCatalogStore");

export const DANCE_CATALOG_STORAGE_KEY = "dance-catalog";
/** Reference data, cached one hour by the server too. */
const FRESH_MS = 60 * 60 * 1000;

interface DanceCatalogState {
  /** Dances by discipline; empty until the first successful load. */
  groups: DanceGroup[];
  /** Reads the catalog unless it is fresh; a failure keeps the local copy. */
  load: () => Promise<void>;
}

let loadedAt = 0;
let loading: Promise<void> | null = null;

/**
 * Dances of the server's catalog (ADR-0026, #1028), kept on the device so the
 * library and the player work offline. Public reference data: it is not tied
 * to an account and survives a logout.
 */
export const useDanceCatalogStore = create<DanceCatalogState>()(
  persist(
    (set) => ({
      groups: [],
      load: () => {
        if (Date.now() - loadedAt < FRESH_MS) return Promise.resolve();
        loading ??= ClubDisciplinesApi.getCatalog()
          .then((domains: DanceDomainCatalogItemDto[]) => {
            const groups = toDanceGroups(domains);
            // A server older than #1028 sends no dance: keep the local copy.
            if (groups.length === 0) return;
            loadedAt = Date.now();
            set({ groups });
          })
          .catch((error: unknown) => {
            logger.warn("Dances not loaded", error);
          })
          .finally(() => {
            loading = null;
          });
        return loading;
      },
    }),
    {
      name: DANCE_CATALOG_STORAGE_KEY,
      storage: createJSONStorage(() => AsyncStorage),
      partialize: ({ groups }) => ({ groups }),
    },
  ),
);

/** Dances by discipline, refreshed when the screen opens. */
export function useDanceGroups(): DanceGroup[] {
  useEffect(() => {
    void useDanceCatalogStore.getState().load();
  }, []);
  return useDanceCatalogStore((s) => s.groups);
}

/** All the dances of the local copy. */
export const knownDances = (): DanceTempo[] =>
  dancesOf(useDanceCatalogStore.getState().groups);

/** Unit in which the tempo of a track of this style is shown. */
export function useTempoUnit(style: string | null | undefined): TempoUnit {
  const groups = useDanceCatalogStore((s) => s.groups);
  return useMemo(() => tempoUnitOf(style, groups), [style, groups]);
}
