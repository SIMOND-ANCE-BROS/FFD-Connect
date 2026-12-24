import type { TrackData } from "../../player/context/PlayerContext";
import { cacheTrack, TrackDownloadError } from "./competitionAudioCache";

/** Replacements tried for one missing track before giving up. */
const MAX_SUBSTITUTES = 5;

/**
 * Caches a track of the programme. When the server does not have its file,
 * another one of `candidates` (same dance) takes its place, preferably one the
 * programme does not play yet. `used` and `missing` hold track ids shared by
 * the whole programme; both are updated.
 */
export async function cacheTrackOrSubstitute(
  track: TrackData,
  candidates: TrackData[],
  used: Set<string>,
  missing: Set<string>,
): Promise<{ track: TrackData; uri: string }> {
  let current = track;
  for (let substitutes = 0; ; substitutes++) {
    try {
      return { track: current, uri: await cacheTrack(current) };
    } catch (e) {
      if (!(e instanceof TrackDownloadError) || !e.missing) throw e;
      missing.add(current.id);
      const left = candidates.filter((c) => !missing.has(c.id));
      const next = left.find((c) => !used.has(c.id)) ?? left.at(0);
      if (!next || substitutes >= MAX_SUBSTITUTES) {
        throw new TrackDownloadError(track, true);
      }
      used.add(next.id);
      current = next;
    }
  }
}
