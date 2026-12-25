/**
 * What became of each event of a TopTurnier export (#786), as reported by the
 * API: in the report, or in the body of a refusal.
 */

const STATUS_LABELS = {
  MATCHED: "reconnue",
  UNMATCHED: "non reconnue, ignorée",
  AMBIGUOUS: "plusieurs épreuves possibles, ignorée",
  CONFLICT: "en conflit avec une autre épreuve, ignorée",
  NO_RESULTS: "sans classement, ignorée",
  INVALID: "illisible",
} as const;

export interface TopTurnierEvent {
  folder: string;
  label: string;
  status: keyof typeof STATUS_LABELS;
  eventName: string | null;
  exact: boolean | null;
  message: string | null;
}

function isEvent(value: unknown): value is TopTurnierEvent {
  if (typeof value !== "object" || value === null) return false;
  const { folder, label, status } = value as Record<string, unknown>;
  return (
    typeof folder === "string" &&
    typeof label === "string" &&
    typeof status === "string" &&
    status in STATUS_LABELS
  );
}

/** Events of a report or of a refusal body (`events`), else []. */
export function eventMappings(body: unknown): TopTurnierEvent[] {
  if (typeof body !== "object" || body === null) return [];
  const { events } = body as { events?: unknown };
  return Array.isArray(events) ? events.filter(isEvent) : [];
}

/** « 3 épreuves reconnues sur 7 » */
export function eventsSummary(events: readonly TopTurnierEvent[]): string {
  const matched = events.filter((e) => e.status === "MATCHED").length;
  const s = matched > 1 ? "s" : "";
  return `${matched} épreuve${s} reconnue${s} sur ${events.length}`;
}

/** « Nat, Adults Avancé Latin : reconnue, Latines Adultes Avancé » */
export function eventLine(event: TopTurnierEvent): string {
  const parts = [
    STATUS_LABELS[event.status],
    event.eventName,
    event.exact === false ? "classes d'âge réunies, vérifiez l'épreuve" : null,
    event.message,
  ].filter(Boolean);
  return `${event.label} : ${parts.join(", ")}`;
}
