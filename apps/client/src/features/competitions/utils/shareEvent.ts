import { Alert } from "react-native";
import { ShareAdapter } from "../../../utils/platform-adapters";
import { formatParisRange } from "./competitionCard";

/** Public facts only: nothing about the dancers goes into the message. */
export interface SharedEvent {
  title: string;
  startsAt: string;
  endsAt?: string | null;
  place?: string | null;
  url?: string | null;
}

export function shareMessage(event: SharedEvent): string {
  return [
    event.title,
    formatParisRange(event.startsAt, event.endsAt),
    event.place,
    event.url,
  ]
    .filter(Boolean)
    .join("\n");
}

/** Opens the phone's share sheet (#1460). Closing it is not an error. */
export async function shareEvent(event: SharedEvent): Promise<void> {
  try {
    await ShareAdapter.open({
      title: event.title,
      message: shareMessage(event),
    });
  } catch (error) {
    // The web version rejects when the person closes the sheet.
    if (error instanceof Error && error.name === "AbortError") return;
    Alert.alert("Erreur", "Impossible d'ouvrir le partage.");
  }
}
