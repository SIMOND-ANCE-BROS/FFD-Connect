// expo-calendar 57 moved the classic *Async API (requestCalendarPermissionsAsync,
// createEventInCalendarAsync) to the /legacy entry point;
// the root export is now a new class-based API. PermissionStatus is no longer
// re-exported by expo-calendar and must come from `expo`.
import * as Calendar from "expo-calendar/legacy";
import { PermissionStatus } from "expo";
import { Alert, Platform } from "react-native";
import type { FederalEventDto } from "../../../services/api/federal-events-api";
import { PARIS_TIME_ZONE, parisDayIndex } from "../../../utils/parisDay";
import { formatVenueAddress } from "./venueAddress";

/** Champs de la compétition nécessaires à la création d'événement calendrier. */
export interface CalendarCompetitionDetails {
  title: string;
  date: string;
  address?: string | null;
  zipCode?: string | null;
  city?: string | null;
  location?: string;
  description?: string | null;
}

/** Durée par défaut de l'événement quand la compétition n'a pas d'heure de fin. */
const DEFAULT_DURATION_MS = 8 * 60 * 60 * 1000;

const MS_PER_DAY = 24 * 60 * 60 * 1000;

interface CalendarEntry {
  title: string;
  startDate: Date;
  endDate: Date;
  allDay?: boolean;
  location?: string;
  notes?: string;
  /** Absent for whole days, which have no time zone. */
  timeZone?: string;
}

/**
 * Ajoute la compétition au calendrier de l'utilisateur (#298) : +8h par défaut.
 * Extrait de CompetitionDetailScreen pour être testable unitairement.
 */
export async function addCompetitionToCalendar(
  details: CalendarCompetitionDetails,
): Promise<void> {
  const startDate = new Date(details.date);
  await addToCalendar({
    title: details.title,
    startDate,
    endDate: new Date(startDate.getTime() + DEFAULT_DURATION_MS),
    location: details.address ? formatVenueAddress(details) : details.location,
    notes: details.description ?? undefined,
    timeZone: PARIS_TIME_ZONE,
  });
}

/**
 * Adds an event of the federal calendar (#1460), as whole days: the app only
 * shows its dates. The days are those of Paris, whatever the phone's zone.
 */
export async function addFederalEventToCalendar(
  event: Pick<
    FederalEventDto,
    "title" | "startsAt" | "endsAt" | "city" | "organizer" | "url"
  >,
): Promise<void> {
  const first = parisDayIndex(new Date(event.startsAt));
  const last = Math.max(
    first,
    event.endsAt ? parisDayIndex(new Date(event.endsAt)) : first,
  );
  await addToCalendar({
    title: event.title,
    ...wholeDays(first, last),
    allDay: true,
    location: event.city ?? undefined,
    notes: [event.organizer, event.url].filter(Boolean).join("\n") || undefined,
  });
}

/**
 * Bounds of an all-day entry, from day indexes: noon on the first and last
 * days, on the phone's own clock. Calendar apps keep the day of each bound, so
 * midnight in UTC fell on the day before overseas.
 */
function wholeDays(
  first: number,
  last: number,
): Pick<CalendarEntry, "startDate" | "endDate"> {
  const localNoon = (day: number) => {
    const utc = new Date(day * MS_PER_DAY);
    return new Date(
      utc.getUTCFullYear(),
      utc.getUTCMonth(),
      utc.getUTCDate(),
      12,
    );
  };
  return { startDate: localNoon(first), endDate: localNoon(last) };
}

/** iOS 17 opened the phone's own screen to apps without calendar access. */
const needsCalendarAccess = () =>
  Platform.OS === "ios" && parseInt(String(Platform.Version), 10) < 17;

/**
 * Opens the phone's own "new event" screen, filled in (#1504): the person
 * checks and saves, and the app never reads their calendar. Only iOS says how
 * the screen was closed, so only iOS gets a confirmation.
 */
async function addToCalendar(entry: CalendarEntry): Promise<void> {
  try {
    if (needsCalendarAccess()) {
      const { status } = await Calendar.requestCalendarPermissionsAsync();
      if (status !== PermissionStatus.GRANTED) {
        Alert.alert(
          "Permission requise",
          "L'accès au calendrier est nécessaire pour ajouter cet événement.",
        );
        return;
      }
    }
    const { action } = await Calendar.createEventInCalendarAsync(entry);
    if (action === Calendar.CalendarDialogResultActions.saved) {
      Alert.alert("Succès", "Ajouté au calendrier");
    }
  } catch {
    Alert.alert("Erreur", "Impossible d'ouvrir le calendrier.");
  }
}
