import {
  buildEventNameMatcher,
  ResultImportEventRef,
} from "../results-import/results-event-matcher";

/**
 * The name the extranet gives to one of our events: its programme
 * (`eventsDescription`) holds one name per line. Null when no line, or more
 * than one, designates the event: never guessed.
 */
export function federationEventName(
  programme: string | null,
  events: readonly ResultImportEventRef[],
  eventId: string,
): string | null {
  const match = buildEventNameMatcher(events);
  const names = (programme ?? "")
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => {
      if (!line) return false;
      const found = match(line);
      return found.kind === "match" && found.eventId === eventId;
    });
  return names.length === 1 ? names[0] : null;
}
