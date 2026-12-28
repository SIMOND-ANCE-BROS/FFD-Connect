import AsyncStorage from "@react-native-async-storage/async-storage";

/**
 * Entrance list of the competition a scanner opened (#1365, ADR-0024), so it
 * can tell without network whether the licence it scans is registered.
 *
 * Licence ids only, never a name. One competition at a time; dropped once the
 * competition is over, and with the account's data at logout.
 */
const LIST_KEY = "checkin_list_v1";

export interface CheckinList {
  /** Licences with at least one confirmed and paid registration. */
  paid: string[];
  /** Registered licences with nothing paid. */
  unpaid: string[];
  generatedAt: string;
  expiresAt: string;
}

interface StoredList extends CheckinList {
  competitionId: string;
}

const isIds = (value: unknown): value is string[] =>
  Array.isArray(value) && value.every((id) => typeof id === "string");

const isDate = (value: unknown): value is string =>
  typeof value === "string" && !Number.isNaN(Date.parse(value));

/** Also refuses the empty body the store-review account gets. */
export function isCheckinList(value: unknown): value is CheckinList {
  if (typeof value !== "object" || value === null) return false;
  const list = value as Partial<CheckinList>;
  return (
    isIds(list.paid) &&
    isIds(list.unpaid) &&
    isDate(list.generatedAt) &&
    isDate(list.expiresAt)
  );
}

export async function saveCheckinList(
  competitionId: string,
  { paid, unpaid, generatedAt, expiresAt }: CheckinList,
): Promise<void> {
  try {
    const stored: StoredList = {
      competitionId,
      paid,
      unpaid,
      generatedAt,
      expiresAt,
    };
    await AsyncStorage.setItem(LIST_KEY, JSON.stringify(stored));
  } catch {
    // Best-effort: the next opening of the scanner online retries.
  }
}

export async function clearCheckinList(): Promise<void> {
  try {
    await AsyncStorage.removeItem(LIST_KEY);
  } catch {
    // Best-effort
  }
}

async function readList(): Promise<StoredList | null> {
  try {
    const raw = await AsyncStorage.getItem(LIST_KEY);
    if (!raw) return null;
    const stored = JSON.parse(raw) as unknown;
    if (!isCheckinList(stored)) return null;
    const { competitionId } = stored as Partial<StoredList>;
    return typeof competitionId === "string"
      ? { ...stored, competitionId }
      : null;
  } catch {
    return null;
  }
}

const isOver = (list: CheckinList, now: Date): boolean =>
  now.getTime() >= Date.parse(list.expiresAt);

/** The list of this competition, or null (none, another one's, or over). */
export async function loadCheckinList(
  competitionId: string,
  now: Date = new Date(),
): Promise<CheckinList | null> {
  const stored = await readList();
  if (stored?.competitionId !== competitionId || isOver(stored, now)) {
    return null;
  }
  return stored;
}

/** Called at app launch: a list never outlives its competition for long. */
export async function purgeExpiredCheckinList(
  now: Date = new Date(),
): Promise<void> {
  const stored = await readList();
  if (stored && isOver(stored, now)) await clearCheckinList();
}
