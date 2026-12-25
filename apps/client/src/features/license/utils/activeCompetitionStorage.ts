import AsyncStorage from "@react-native-async-storage/async-storage";

/**
 * Today's competition, as last answered by the server (#668): a scanner opened
 * without network still knows which competition it checks people in for.
 *
 * Valid on the local day it was fetched only: the server picks the competition
 * by its date, so yesterday's answer says nothing about today. Not personal
 * data (a public competition id): kept across logouts.
 */
const ACTIVE_COMPETITION_KEY = "active_competition_v1";

interface StoredActiveCompetition {
  id: string;
  fetchedAt: number;
}

function isStored(value: unknown): value is StoredActiveCompetition {
  if (typeof value !== "object" || value === null) return false;
  const stored = value as Partial<StoredActiveCompetition>;
  return typeof stored.id === "string" && typeof stored.fetchedAt === "number";
}

/** Stores the server's answer; `null` (no competition today) clears it. */
export async function saveActiveCompetitionId(
  id: string | null,
  now: Date = new Date(),
): Promise<void> {
  try {
    if (id === null) {
      await AsyncStorage.removeItem(ACTIVE_COMPETITION_KEY);
      return;
    }
    const stored: StoredActiveCompetition = { id, fetchedAt: now.getTime() };
    await AsyncStorage.setItem(ACTIVE_COMPETITION_KEY, JSON.stringify(stored));
  } catch {
    // Best-effort: the next opening of the scanner online retries.
  }
}

/** The competition fetched earlier today on this device, or null. */
export async function loadActiveCompetitionId(
  now: Date = new Date(),
): Promise<string | null> {
  try {
    const raw = await AsyncStorage.getItem(ACTIVE_COMPETITION_KEY);
    if (!raw) return null;
    const stored = JSON.parse(raw) as unknown;
    if (!isStored(stored)) return null;
    const sameDay =
      new Date(stored.fetchedAt).toDateString() === now.toDateString();
    return sameDay ? stored.id : null;
  } catch {
    return null;
  }
}
