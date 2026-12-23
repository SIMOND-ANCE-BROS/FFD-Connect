import {
  cacheDirectory,
  deleteAsync,
  readAsStringAsync,
  writeAsStringAsync,
} from "expo-file-system/legacy";
import { createLogger } from "../../../utils/logger";
import type { Track } from "./TrackRepository";

const logger = createLogger("libraryCache");

/**
 * Last complete music catalogue, kept on the device (#967): the library opens
 * at once with every dance, even while the scale-to-zero backend wakes up,
 * then refreshes in the background. A file rather than AsyncStorage, whose
 * Android rows are limited to about 2 MB. Removed at the end of the session.
 */
const cacheUri = () =>
  cacheDirectory ? `${cacheDirectory}music_library_v1.json` : null;

// Writes and removals run one after the other, so a logout landing during a
// write still removes the file.
let queue: Promise<void> = Promise.resolve();
const enqueue = (work: () => Promise<void>): Promise<void> => {
  queue = queue.then(work).catch((e: unknown) => {
    logger.warn("Library cache update failed", e);
  });
  return queue;
};

const isTrack = (t: Partial<Track> | null): t is Track =>
  typeof t?.id === "string" &&
  typeof t.title === "string" &&
  typeof t.artist === "string" &&
  typeof t.filename === "string" &&
  typeof t.bpm === "number";

/** The saved catalogue, or an empty list when there is none (or unreadable). */
export async function readLibraryCache(): Promise<Track[]> {
  const uri = cacheUri();
  if (!uri) return [];
  await queue;
  try {
    const parsed: unknown = JSON.parse(await readAsStringAsync(uri));
    return Array.isArray(parsed)
      ? (parsed as (Partial<Track> | null)[]).filter(isTrack)
      : [];
  } catch {
    return [];
  }
}

export function writeLibraryCache(tracks: Track[]): Promise<void> {
  const uri = cacheUri();
  if (!uri) return Promise.resolve();
  // Only what the library reads: no submitter id on disk.
  const content = JSON.stringify(
    tracks.map(
      ({
        id,
        title,
        artist,
        filename,
        bpm,
        artwork,
        style,
        clashTimecodes,
      }) => ({
        id,
        title,
        artist,
        filename,
        bpm,
        artwork,
        style,
        clashTimecodes,
      }),
    ),
  );
  return enqueue(() => writeAsStringAsync(uri, content));
}

export function clearLibraryCache(): Promise<void> {
  const uri = cacheUri();
  if (!uri) return Promise.resolve();
  return enqueue(() => deleteAsync(uri, { idempotent: true }));
}
