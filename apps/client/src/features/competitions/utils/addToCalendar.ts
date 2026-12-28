// expo-calendar 57 moved the classic *Async API (requestCalendarPermissionsAsync,
// getCalendarsAsync, createEventAsync, EntityTypes) to the /legacy entry point;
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

const MS_PER_MINUTE = 60 * 1000;
const MS_PER_DAY = 24 * 60 * 60 * 1000;

interface CalendarEntry {
  title: string;
  startDate: Date;
  endDate: Date;
  allDay?: boolean;
  location?: string;
  notes?: string;
  timeZone: string;
}

/**
 * Ajoute la compétition au calendrier de l'utilisateur (#298) : +8h par défaut.
 * Extrait de CompetitionDetailScreen pour être testable unitairement.
 */
export async function addCompetitionToCalendar(
  details: CalendarCompetitionDetails,
): Promise<void> {
  const startDate = new Date(details.date);
  await addToCalendar(
    {
      title: details.title,
      startDate,
      endDate: new Date(startDate.getTime() + DEFAULT_DURATION_MS),
      location: details.address
        ? formatVenueAddress(details)
        : details.location,
      notes: details.description ?? undefined,
      timeZone: PARIS_TIME_ZONE,
    },
    "Cette compétition est déjà dans votre calendrier.",
  );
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
  await addToCalendar(
    {
      title: event.title,
      ...wholeDays(first, last),
      allDay: true,
      location: event.city ?? undefined,
      notes:
        [event.organizer, event.url].filter(Boolean).join("\n") || undefined,
    },
    "Cet événement est déjà dans votre calendrier.",
  );
}

/**
 * Bounds of an all-day entry, from day indexes. Android wants UTC midnights
 * and the day after the last one; iOS wants the phone's own days, last one
 * included.
 */
function wholeDays(
  first: number,
  last: number,
): Pick<CalendarEntry, "startDate" | "endDate" | "timeZone"> {
  if (Platform.OS === "android") {
    return {
      startDate: new Date(first * MS_PER_DAY),
      endDate: new Date((last + 1) * MS_PER_DAY),
      timeZone: "UTC",
    };
  }
  const localMidnight = (day: number) => {
    const utc = new Date(day * MS_PER_DAY);
    return new Date(utc.getUTCFullYear(), utc.getUTCMonth(), utc.getUTCDate());
  };
  return {
    startDate: localMidnight(first),
    endDate: localMidnight(last),
    timeZone: PARIS_TIME_ZONE,
  };
}

/**
 * Gère permission, choix du calendrier par défaut (modifiable), création de
 * l'événement et le feedback utilisateur via Alert.
 */
async function addToCalendar(
  entry: CalendarEntry,
  alreadyAddedMessage: string,
): Promise<void> {
  try {
    const { status } = await Calendar.requestCalendarPermissionsAsync();
    if (status !== PermissionStatus.GRANTED) {
      Alert.alert(
        "Permission requise",
        "L'accès au calendrier est nécessaire pour ajouter cet événement.",
      );
      return;
    }

    const calendars = await Calendar.getCalendarsAsync(
      Calendar.EntityTypes.EVENT,
    );
    const defaultCalendar =
      calendars.find(
        (cal) =>
          cal.allowsModifications &&
          (Platform.OS === "ios"
            ? cal.source.name === "Default"
            : cal.isPrimary),
      ) ?? calendars.find((cal) => cal.allowsModifications);

    if (!defaultCalendar) {
      Alert.alert("Erreur", "Aucun calendrier disponible.");
      return;
    }

    // Anti-doublon : si un événement de même titre existe déjà autour de la même
    // heure dans ce calendrier, on ne recrée pas (sinon chaque tap empile un
    // doublon). Android only returns the entries that END inside the window
    // (#1460): it must reach the end of ours, which can last several days.
    const existingEvents = await Calendar.getEventsAsync(
      [defaultCalendar.id],
      new Date(entry.startDate.getTime() - MS_PER_MINUTE),
      new Date(
        Math.max(
          entry.endDate.getTime(),
          entry.startDate.getTime() + DEFAULT_DURATION_MS,
        ) + MS_PER_MINUTE,
      ),
    );
    const alreadyAdded = existingEvents.some(
      (event) =>
        event.title === entry.title &&
        Math.abs(
          new Date(event.startDate).getTime() - entry.startDate.getTime(),
        ) < MS_PER_MINUTE,
    );
    if (alreadyAdded) {
      Alert.alert("Déjà ajouté", alreadyAddedMessage);
      return;
    }

    await Calendar.createEventAsync(defaultCalendar.id, entry);

    Alert.alert("Succès", "Ajouté au calendrier");
  } catch {
    Alert.alert("Erreur", "Impossible d'ajouter au calendrier.");
  }
}
