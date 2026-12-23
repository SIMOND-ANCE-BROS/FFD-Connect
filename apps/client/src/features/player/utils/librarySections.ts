import type { TrackData } from "../context/PlayerContext";

/** « Ambiance » (pause music) is never listed in the library. */
export const isHiddenFromLibrary = (track: TrackData): boolean =>
  track.style?.toLowerCase() === "ambiance" ||
  track.artist.toLowerCase() === "ambiance";

/** Title of the « Danses » tile a track belongs to. */
export const danceSectionTitle = (track: TrackData): string =>
  track.style ? track.style.toUpperCase() : "AUTRES";
