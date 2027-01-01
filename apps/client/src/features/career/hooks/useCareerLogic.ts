import { useCallback, useEffect, useRef, useState } from "react";
import { refreshSession } from "../../../api/sessionRefresh";
import { useAuthRepository } from "../../auth/context/AuthContext";
import { useErrorHandler } from "../../../hooks/useErrorHandler";
import {
  BackendService,
  CareerPartnership,
  CareerRegistration,
  CareerResult,
} from "../../../services/BackendService";
import type {
  CareerResponse,
  CareerLevelProgress,
  CareerSelection,
} from "../../../services/api/career-api";
import { useSavedCareer } from "./useSavedCareer";
import { HttpError } from "../../../utils/httpInterceptor";
import { syncCompetitionEveReminders } from "../../../utils/competitionEveReminder";
import {
  currentSessionGeneration,
  isSameSession,
} from "../../../utils/sessionGeneration";

type ReadCareer = (authToken: string) => Promise<CareerResponse>;

/**
 * `httpGet` has no 401 handling of its own. The backend sleeps for about as
 * long as an access token lives, so the first load after a pause often meets
 * both: refresh the session once and read again, for the same identity only.
 */
async function readWithFreshSession(
  read: ReadCareer,
  authToken: string,
): Promise<CareerResponse> {
  const startedIn = currentSessionGeneration();
  try {
    return await read(authToken);
  } catch (error) {
    if (!(error instanceof HttpError) || error.statusCode !== 401) throw error;
    const newToken = await refreshSession();
    if (!newToken || !isSameSession(startedIn)) throw error;
    return read(newToken);
  }
}

const readMyCareer: ReadCareer = (authToken) =>
  BackendService.getMyCareer(authToken);

/**
 * The dancer's own career (Career tab). Without network after a restart, the
 * copy kept on the phone stands for it, without the partners (#1542).
 */
export function useCareerLogic() {
  const { saved, save } = useSavedCareer();
  const readAndSave = useCallback<ReadCareer>(
    async (authToken) => {
      const startedIn = currentSessionGeneration();
      const career = await readMyCareer(authToken);
      // Never into the cache of the next account.
      if (isSameSession(startedIn)) save(career);
      return career;
    },
    [save],
  );
  const career = useCareerLoader(readAndSave);
  const { registrations, loading, loadError, hasData } = career;

  // Reminder the day before each competition (#1459): follows what the server
  // just said, never an unknown list.
  useEffect(() => {
    if (loading || loadError) return;
    void syncCompetitionEveReminders(registrations);
  }, [registrations, loading, loadError]);

  const shown = loadError && !hasData ? saved : null;
  return {
    ...career,
    registrations: shown?.registrations ?? registrations,
    results: shown?.results ?? career.results,
    /** When the copy on screen was read, null when the server just answered. */
    savedAt: shown?.savedAt ?? null,
  };
}

/**
 * Loads a career and says whether it is known. `read` must be stable between
 * renders: a new one starts a new load.
 */
export function useCareerLoader(read: ReadCareer) {
  const auth = useAuthRepository();
  const { withErrorHandling } = useErrorHandler();
  const [partnerships, setPartnerships] = useState<CareerPartnership[]>([]);
  const [registrations, setRegistrations] = useState<CareerRegistration[]>([]);
  const [results, setResults] = useState<CareerResult[]>([]);
  const [selection, setSelection] = useState<CareerSelection | null>(null);
  const [levelProgress, setLevelProgress] =
    useState<CareerLevelProgress | null>(null);
  const [loading, setLoading] = useState(true);
  // Pull-to-refresh only. Kept apart from `loading` so the RefreshControl
  // spinner never shows on top of the screen's own first-load loader (two
  // stacked spinners on the Career tab, beta feedback).
  const [refreshing, setRefreshing] = useState(false);
  // Flips once the first load settles (data, empty career or error). Later
  // loads (pull-to-refresh) never bring the full-screen loader back, even on
  // an empty career: the RefreshControl spinner is enough.
  const [hasLoadedOnce, setHasLoadedOnce] = useState(false);
  // The last load failed: the lists are unknown, not empty.
  const [loadError, setLoadError] = useState(false);
  // A career was read since the screen opened: a later failure keeps it.
  const [hasData, setHasData] = useState(false);

  // Only the most recent load may write the state: an older one, still waiting
  // for the backend to wake, must not flag an error over fresh data.
  const latestLoad = useRef(0);

  const load = useCallback(async () => {
    const thisLoad = ++latestLoad.current;
    const isLatest = () => latestLoad.current === thisLoad;
    const config = await auth.getAuthConfig();
    if (!isLatest()) return;
    if (!config.authToken || !config.isLoggedIn) {
      setPartnerships([]);
      setRegistrations([]);
      setResults([]);
      setSelection(null);
      setLevelProgress(null);
      setHasData(false);
      // Logged in without a readable token: unknown, not empty.
      setLoadError(config.isLoggedIn);
      setLoading(false);
      setHasLoadedOnce(true);
      return;
    }
    setLoading(true);
    let loaded = false;
    await withErrorHandling(
      async () => {
        const data = await readWithFreshSession(read, config.authToken!);
        if (!isLatest()) return;
        setPartnerships(data.partnerships);
        setRegistrations(data.registrations);
        setResults(data.results);
        setSelection(data.selection ?? null);
        setLevelProgress(data.levelProgress ?? null);
        setHasData(true);
        loaded = true;
      },
      {
        userMessage: "Impossible de charger la carrière",
        showAlert: false,
        logError: true,
      },
    );
    if (!isLatest()) return;
    setLoadError(!loaded);
    setLoading(false);
    setHasLoadedOnce(true);
  }, [auth, read, withErrorHandling]);

  useEffect(() => {
    load().catch(() => {});
  }, [load]);

  const refresh = useCallback(async () => {
    setRefreshing(true);
    try {
      await load();
    } finally {
      setRefreshing(false);
    }
  }, [load]);

  return {
    partnerships,
    registrations,
    results,
    /** Path to the French championship, own career only. */
    selection,
    /** What is left before the next level, own career only. */
    levelProgress,
    loading,
    /** Full-screen loader: only until the first load settles. */
    isFirstLoad: loading && !hasLoadedOnce,
    refreshing,
    loadError,
    hasData,
    refresh,
  };
}
