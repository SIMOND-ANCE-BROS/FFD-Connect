// Side-effect: configures the generated OpenAPI client (baseUrl + auth + refresh).
import "../../../api/client";
import { competitionsControllerImportResults } from "../../../api/generated/sdk.gen";
import type {
  ImportResultsReportDto,
  TopTurnierImportReportDto,
} from "../../../api/generated/types.gen";
import { getAccessToken } from "../../../api/tokenStore";
import { BACKEND_URL } from "../../../config";
import { appendFile } from "../../../services/api/appendFile";
import { eventMappings, type TopTurnierEvent } from "../utils/topTurnierEvents";

/**
 * Import of a competition's published results by its organising club, from a
 * CSV text (#690) or from the zip archive of a TopTurnier export (#786):
 * POST /competitions/:id/results/import[/topturnier]?dryRun=true|false.
 * Waking a sleeping backend is handled globally (backendWake): no retry here.
 */

/** Largest CSV the server accepts (characters), same limit as the DTO. */
export const MAX_RESULTS_CSV_LENGTH = 80_000;

/** Largest archive the server accepts (`TOPTURNIER_MAX_ARCHIVE_BYTES`). */
export const MAX_ARCHIVE_BYTES = 10 * 1024 * 1024;

/** The picked zip archive of a TopTurnier export. */
export interface ResultsArchive {
  uri: string;
  name: string;
  size: number;
}

/** One rejected line of the file, as reported by the server (French). */
export interface ResultsImportLineError {
  line: number;
  message: string;
}

export type ResultsImportFailureKind =
  | "invalid"
  | "tooLarge"
  | "forbidden"
  | "notFound"
  | "unavailable"
  | "network"
  | "unknown";

export type ResultsImportOutcome =
  | {
      ok: true;
      report: ImportResultsReportDto | TopTurnierImportReportDto;
      /** What became of each TopTurnier event (archive only, else empty). */
      events: TopTurnierEvent[];
    }
  | {
      ok: false;
      kind: ResultsImportFailureKind;
      /** French, meant for the club. */
      message: string;
      /** Rejected lines (only for `invalid`). */
      errors: ResultsImportLineError[];
      events: TopTurnierEvent[];
    };

const MESSAGES: Record<Exclude<ResultsImportFailureKind, "invalid">, string> = {
  tooLarge:
    "Le fichier dépasse 80 000 caractères. Découpez-le par épreuve et importez chaque partie séparément.",
  forbidden:
    "Vous ne pouvez pas importer les résultats de cette compétition : seul le club organisateur le peut, et pas depuis une session « connecté en tant que ».",
  notFound: "Cette compétition est introuvable.",
  unavailable:
    "L'import des résultats n'est pas disponible pour le moment. Réessayez plus tard.",
  network:
    "Impossible de joindre le serveur. Vérifiez votre connexion et réessayez.",
  unknown: "L'import a échoué. Réessayez dans quelques instants.",
};

const ARCHIVE_TOO_LARGE =
  "L'archive dépasse 10 Mo. Envoyez l'export en plusieurs archives, avec une partie des dossiers d'épreuve à chaque fois.";

const failure = (
  kind: ResultsImportFailureKind,
  message: string = kind === "invalid" ? "" : MESSAGES[kind],
  errors: ResultsImportLineError[] = [],
  events: TopTurnierEvent[] = [],
): ResultsImportOutcome => ({ ok: false, kind, message, errors, events });

/** True when the text exceeds what the server accepts in one import. */
export function isResultsCsvTooLarge(csv: string): boolean {
  return csv.length > MAX_RESULTS_CSV_LENGTH;
}

function isLineError(value: unknown): value is ResultsImportLineError {
  if (typeof value !== "object" || value === null) return false;
  const { line, message } = value as { line?: unknown; message?: unknown };
  return typeof line === "number" && typeof message === "string";
}

/** `{ message, errors: [{ line, message }] }` of a 400 (refused file). */
function parseInvalidFile(error: unknown): {
  message: string | null;
  errors: ResultsImportLineError[];
} {
  if (typeof error !== "object" || error === null) {
    return { message: null, errors: [] };
  }
  const { message, errors } = error as { message?: unknown; errors?: unknown };
  const text =
    typeof message === "string"
      ? message
      : Array.isArray(message) && typeof message[0] === "string"
        ? message[0]
        : null;
  return {
    message: text,
    errors: Array.isArray(errors) ? errors.filter(isLineError) : [],
  };
}

interface ImportResponse {
  data?: ImportResultsReportDto | TopTurnierImportReportDto;
  error?: unknown;
  response?: { status: number };
}

/**
 * Runs a check or an import. Never throws: every failure comes back as a
 * French message the screen can show.
 */
async function outcomeOf(
  call: () => Promise<ImportResponse>,
  tooLargeMessage?: string,
): Promise<ResultsImportOutcome> {
  let result: ImportResponse;
  try {
    result = await call();
  } catch {
    return failure("network");
  }

  const { data, error, response } = result;
  if (!error && data) {
    return { ok: true, report: data, events: eventMappings(data) };
  }

  switch (response?.status) {
    case 400: {
      const parsed = parseInvalidFile(error);
      return failure(
        "invalid",
        parsed.message ?? "Le fichier contient des erreurs.",
        parsed.errors,
        eventMappings(error),
      );
    }
    case 403:
      return failure("forbidden");
    case 404:
      return failure("notFound");
    case 413:
      return failure("tooLarge", tooLargeMessage);
    case 503:
      return failure("unavailable");
    case undefined:
      return failure("network");
    default:
      return failure("unknown");
  }
}

/** Checks (`dryRun: true`, nothing written) or imports the CSV. */
export async function importCompetitionResults(
  competitionId: string,
  csv: string,
  { dryRun }: { dryRun: boolean },
): Promise<ResultsImportOutcome> {
  if (isResultsCsvTooLarge(csv)) return failure("tooLarge");
  return outcomeOf(() =>
    competitionsControllerImportResults({
      path: { id: competitionId },
      query: { dryRun },
      body: { csv },
    }),
  );
}

/**
 * Same with the archive. Written by hand: the generated client turns a React
 * Native file into JSON text instead of a file part.
 */
export async function importTopTurnierArchive(
  competitionId: string,
  archive: ResultsArchive,
  { dryRun }: { dryRun: boolean },
): Promise<ResultsImportOutcome> {
  if (archive.size > MAX_ARCHIVE_BYTES) {
    return failure("tooLarge", ARCHIVE_TOO_LARGE);
  }
  return outcomeOf(async () => {
    const form = new FormData();
    await appendFile(form, "file", archive.uri, archive.name);
    const token = await getAccessToken();
    const response = await fetch(
      `${BACKEND_URL}/competitions/${encodeURIComponent(competitionId)}/results/import/topturnier?dryRun=${dryRun}`,
      {
        method: "POST",
        headers: { Authorization: `Bearer ${token ?? ""}` },
        body: form,
      },
    );
    const body: unknown = await response.json().catch(() => null);
    return response.ok
      ? { data: body as TopTurnierImportReportDto, response }
      : { error: body ?? {}, response };
  }, ARCHIVE_TOO_LARGE);
}
