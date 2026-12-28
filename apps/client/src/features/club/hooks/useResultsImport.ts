import { useCallback, useEffect, useRef, useState } from "react";
import type { ImportResultsReportDto } from "../../../api/generated/types.gen";
import { pickResultsArchive } from "../services/pickResultsArchive";
import {
  importCompetitionResults,
  importTopTurnierArchive,
  isResultsCsvTooLarge,
  type ResultsArchive,
  type ResultsImportLineError,
} from "../services/resultsImportApi";
import type { TopTurnierEvent } from "../utils/topTurnierEvents";

export interface ResultsImportFailure {
  message: string;
  errors: ResultsImportLineError[];
}

/** Where the results come from: a TopTurnier archive (#786) or a CSV (#690). */
export type ResultsSource = "archive" | "csv";

/**
 * State of the results import screen (#690, #786): « Vérifier » runs a dry
 * run, « Importer » is only offered once the very same text or archive passed
 * the check. Changing either, or the source, discards the previous check,
 * failure and report.
 */
export function useResultsImport(competitionId: string) {
  const [source, setSourceState] = useState<ResultsSource>("archive");
  const [csv, setCsvState] = useState("");
  const [archive, setArchive] = useState<ResultsArchive | null>(null);
  const [checked, setChecked] = useState<string | ResultsArchive | null>(null);
  const [preview, setPreview] = useState<ImportResultsReportDto | null>(null);
  const [report, setReport] = useState<ImportResultsReportDto | null>(null);
  const [events, setEvents] = useState<TopTurnierEvent[]>([]);
  const [failure, setFailure] = useState<ResultsImportFailure | null>(null);
  const [busy, setBusy] = useState<"checking" | "importing" | null>(null);
  const mounted = useRef(true);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const reset = useCallback(() => {
    setChecked(null);
    setPreview(null);
    setReport(null);
    setEvents([]);
    setFailure(null);
  }, []);

  const setSource = useCallback(
    (next: ResultsSource) => {
      setSourceState(next);
      reset();
    },
    [reset],
  );

  const setCsv = useCallback(
    (text: string) => {
      setCsvState(text);
      reset();
    },
    [reset],
  );

  const pickArchive = useCallback(async () => {
    const picked = await pickResultsArchive();
    if (!picked || !mounted.current) return;
    setArchive(picked);
    reset();
  }, [reset]);

  /** What « Vérifier » and « Importer » send, null when there is nothing. */
  const input = source === "archive" ? archive : csv.trim() === "" ? null : csv;

  const run = useCallback(
    async (dryRun: boolean) => {
      if (input === null) return;
      reset();
      setBusy(dryRun ? "checking" : "importing");
      const outcome =
        typeof input === "string"
          ? await importCompetitionResults(competitionId, input, { dryRun })
          : await importTopTurnierArchive(competitionId, input, { dryRun });
      if (!mounted.current) return;
      setBusy(null);
      setEvents(outcome.events);
      if (!outcome.ok) {
        setFailure({ message: outcome.message, errors: outcome.errors });
      } else if (dryRun) {
        setPreview(outcome.report);
        setChecked(input);
      } else {
        setReport(outcome.report);
      }
    },
    [competitionId, input, reset],
  );

  const check = useCallback(() => run(true), [run]);

  const canImport = input !== null && checked === input && busy === null;

  const confirmImport = useCallback(async () => {
    if (canImport) await run(false);
  }, [canImport, run]);

  return {
    source,
    setSource,
    csv,
    setCsv,
    archive,
    pickArchive,
    check,
    confirmImport,
    preview,
    report,
    events,
    failure,
    busy,
    tooLarge: isResultsCsvTooLarge(csv),
    canCheck: input !== null && busy === null,
    canImport,
  };
}
