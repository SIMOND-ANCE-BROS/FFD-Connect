import * as Notifications from "expo-notifications";
import { createLogger } from "./logger";
import { PARIS_TIME_ZONE, parisDayIndex } from "./parisDay";
import { currentSessionGeneration, isSameSession } from "./sessionGeneration";

const log = createLogger("competitionEveReminder");

/** One reminder per competition: planning it again replaces it. */
const EVE_ID_PREFIX = "competition_eve_";

const MS_PER_DAY = 86_400_000;
const MS_PER_HOUR = 3_600_000;

/** 18:00 in Paris, the day before. */
const REMINDER_HOUR = 18;

export interface ReminderCompetition {
  id: string;
  title: string;
  date: string;
  location?: string | null;
  /** Competition status: a cancelled one gets no reminder. */
  status?: string;
}

/** One registration of the signed-in dancer. */
export interface ReminderRegistration {
  /** Registration status: only a confirmed one gets a reminder. */
  status?: string;
  competition: ReminderCompetition;
}

const eveId = (competitionId: string) => `${EVE_ID_PREFIX}${competitionId}`;

const parisHour = (instant: Date): number =>
  Number(
    instant.toLocaleString("en-GB", {
      timeZone: PARIS_TIME_ZONE,
      hour: "2-digit",
      hourCycle: "h23",
    }),
  );

/** 18:00 Paris time the day before `date`; null when the date is unreadable. */
export function eveReminderDate(date: string): Date | null {
  const day = parisDayIndex(new Date(date));
  if (!Number.isFinite(day)) return null;
  const eve = (day - 1) * MS_PER_DAY;
  // Paris is one hour ahead of UTC in winter, two in summer.
  for (const offset of [1, 2]) {
    const instant = new Date(eve + (REMINDER_HOUR - offset) * MS_PER_HOUR);
    if (parisHour(instant) === REMINDER_HOUR) return instant;
  }
  return null;
}

/** Competitions to remind, by reminder id. */
function remindersOf(
  registrations: readonly ReminderRegistration[],
): Map<string, { competition: ReminderCompetition; at: Date }> {
  const now = Date.now();
  const reminders = new Map<
    string,
    { competition: ReminderCompetition; at: Date }
  >();
  for (const { status, competition } of registrations) {
    if (status !== "CONFIRMED" || competition.status === "CANCELLED") continue;
    if (!competition.id) continue;
    const at = eveReminderDate(competition.date);
    if (at && at.getTime() > now) {
      reminders.set(eveId(competition.id), { competition, at });
    }
  }
  return reminders;
}

/** Reminders left out because notifications were not allowed yet. */
let waiting: { session: number; retry: () => Promise<void> }[] = [];

/**
 * To call once notifications are allowed: right after the first sign-in, the
 * career is read before the dancer has answered the system's question (#1459).
 */
export async function planWaitingEveReminders(): Promise<void> {
  const left = waiting;
  waiting = [];
  for (const { session, retry } of left) {
    if (isSameSession(session)) await retry();
  }
}

async function plan(
  registrations: readonly ReminderRegistration[],
  isStale: (reminderId: string) => boolean,
): Promise<void> {
  // The reminders planned here belong to this account only: a logout clears
  // them (`clearAllDeadlineReminders`), and must not be undone by a late run.
  const session = currentSessionGeneration();
  try {
    const wanted = remindersOf(registrations);
    const planned = await Notifications.getAllScheduledNotificationsAsync();
    for (const { identifier } of planned) {
      if (
        identifier.startsWith(EVE_ID_PREFIX) &&
        !wanted.has(identifier) &&
        isStale(identifier)
      ) {
        await Notifications.cancelScheduledNotificationAsync(identifier);
      }
    }
    if (wanted.size === 0) return;

    // Never asks for the permission: nobody requested a reminder just now.
    const { status } = await Notifications.getPermissionsAsync();
    if (status !== Notifications.PermissionStatus.GRANTED) {
      waiting.push({ session, retry: () => plan(registrations, isStale) });
      return;
    }

    for (const [identifier, { competition, at }] of wanted) {
      if (!isSameSession(session)) return;
      await Notifications.scheduleNotificationAsync({
        identifier,
        content: {
          title: "Compétition demain",
          body: competition.location
            ? `${competition.title}, à ${competition.location}`
            : competition.title,
          data: { competitionId: competition.id },
        },
        trigger: {
          type: Notifications.SchedulableTriggerInputTypes.DATE,
          date: at,
        },
      });
      if (!isSameSession(session)) {
        await Notifications.cancelScheduledNotificationAsync(identifier);
      }
    }
  } catch (error) {
    // Best-effort: a missing reminder must never break a screen.
    log.warn("Competition reminders not planned", error);
  }
}

/**
 * Plans the reminders of every registration of the dancer (#1459), and drops
 * those of the competitions no longer in the list.
 */
export function syncCompetitionEveReminders(
  registrations: readonly ReminderRegistration[],
): Promise<void> {
  waiting = [];
  return plan(registrations, () => true);
}

/** Same for one competition, the others are left alone. */
export function syncCompetitionEveReminder(
  competition: ReminderCompetition,
  isConfirmed: boolean,
): Promise<void> {
  const id = eveId(competition.id);
  return plan(
    isConfirmed ? [{ status: "CONFIRMED", competition }] : [],
    (reminderId) => reminderId === id,
  );
}
