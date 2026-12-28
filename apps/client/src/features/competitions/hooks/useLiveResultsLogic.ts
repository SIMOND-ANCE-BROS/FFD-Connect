import { formatDiscipline } from "@ffd-connect/shared";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useIsOnline } from "../../../hooks/useIsOnline";
import { eventAgeLabel } from "../../../utils/ageGroup";
import { createLogger } from "../../../utils/logger";
import {
  Event,
  Result,
  useCompetitionRepository,
} from "../context/CompetitionContext";
import { compareEvents, eventVariantLabel } from "../utils/eventGroups";

const logger = createLogger("useLiveResultsLogic");

/** Refresh of a competition under way. */
const LIVE_REFRESH_MS = 30_000;

/** One round of one event. */
export type ResultSection = {
  key: string;
  /** The event, or the round when every result is of the same event. */
  title: string;
  /** « Finale · 8 classés » (without the round when it is the title). */
  subtitle: string;
  data: Result[];
};

interface UseLiveResultsLogicProps {
  competitionId: string;
  /** Results of this event only. */
  eventId?: string;
  /** Under way: refreshed on its own. A past competition is read once. */
  live?: boolean;
}

const getRoundPriority = (round: string) => {
  const r = round.toLowerCase();
  if (r.includes("demi")) return 1;
  if (r.includes("quart")) return 2;
  if (r.includes("8e")) return 3;
  if (r.includes("16e")) return 4;
  if (r.includes("final")) return 0;
  return 5;
};

/** « Latines · Senior IV · Avancé ». Older servers give no level nor kind. */
export function resultEventLabel(event: Event): string {
  return [
    formatDiscipline(event.category),
    eventAgeLabel(event),
    eventVariantLabel(event),
    event.eventType === "SOLO" && "Solo",
  ]
    .filter((part): part is string => !!part)
    .join(" · ");
}

function rankedCount(data: Result[]): string {
  return data.length > 1 ? `${data.length} classés` : "1 classé";
}

/** One section per event and round: events in programme order, final first. */
export function toResultSections(results: Result[]): ResultSection[] {
  const byEventAndRound = new Map<string, Result[]>();
  for (const result of results) {
    const key = JSON.stringify([result.eventId, result.round]);
    const rows = byEventAndRound.get(key);
    if (rows) rows.push(result);
    else byEventAndRound.set(key, [result]);
  }
  const oneEvent = new Set(results.map((r) => r.eventId)).size <= 1;

  return [...byEventAndRound]
    .map(([key, rows]) => ({ key, rows, first: rows[0] }))
    .sort(
      ({ first: a }, { first: b }) =>
        (a.event && b.event ? compareEvents(a.event, b.event) : 0) ||
        // Two events with the same label never interleave their rounds.
        String(a.eventId).localeCompare(String(b.eventId)) ||
        getRoundPriority(a.round) - getRoundPriority(b.round),
    )
    .map(({ key, rows, first }) => {
      const label =
        !oneEvent && first.event ? resultEventLabel(first.event) : null;
      return {
        key,
        title: label ?? first.round,
        subtitle: label
          ? `${first.round} · ${rankedCount(rows)}`
          : rankedCount(rows),
        data: [...rows].sort((a, b) => a.ranking - b.ranking),
      };
    });
}

export const useLiveResultsLogic = ({
  competitionId,
  eventId,
  live = false,
}: UseLiveResultsLogicProps) => {
  const { getResults } = useCompetitionRepository();
  const [results, setResults] = useState<Result[]>([]);
  const [refreshing, setRefreshing] = useState(false);
  const [loadFailed, setLoadFailed] = useState(false);
  const loadFailedRef = useRef(false);
  loadFailedRef.current = loadFailed;
  const isOnline = useIsOnline();

  const loadResults = useCallback(async () => {
    setRefreshing(true);
    try {
      setResults(await getResults(competitionId));
      setLoadFailed(false);
    } catch (e) {
      logger.error("Failed to load results", e);
      setLoadFailed(true);
    } finally {
      setRefreshing(false);
    }
  }, [competitionId, getResults]);

  useEffect(() => {
    loadResults().catch(() => {});
  }, [loadResults]);

  // Opened without network: read again as soon as the connection is back.
  useEffect(() => {
    if (isOnline && loadFailedRef.current) loadResults().catch(() => {});
  }, [isOnline, loadResults]);

  useEffect(() => {
    // Every request keeps the scale-to-zero backend awake: only while live.
    if (!live) return;
    const interval = setInterval(() => {
      loadResults().catch(() => {});
    }, LIVE_REFRESH_MS);
    return () => clearInterval(interval);
  }, [loadResults, live]);

  const shown = useMemo(
    () => (eventId ? results.filter((r) => r.eventId === eventId) : results),
    [results, eventId],
  );
  const sections = useMemo(() => toResultSections(shown), [shown]);

  // The label names THE event being shown: only when there is a single one.
  const oneEvent = new Set(shown.map((r) => r.eventId)).size === 1;
  const firstEvent = oneEvent ? shown[0].event : undefined;
  const eventLabel = firstEvent ? resultEventLabel(firstEvent) : "";

  return {
    state: {
      sections,
      refreshing,
      eventLabel,
      /** The last read failed: no result shown does not mean none exists. */
      loadFailed,
    },
    actions: {
      loadResults,
    },
  };
};
