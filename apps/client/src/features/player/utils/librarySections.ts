import { findDance, type DanceTempo } from "@ffd-connect/shared";
import type { TrackData } from "../context/PlayerContext";

/** « Ambiance » (pause music) is never listed in the library. */
export const isHiddenFromLibrary = (track: TrackData): boolean =>
  track.style?.toLowerCase() === "ambiance" ||
  track.artist.toLowerCase() === "ambiance";

/** Title of the « Danses » tile a track belongs to. */
export const danceSectionTitle = (track: TrackData): string =>
  track.style ? track.style.toUpperCase() : "AUTRES";

export interface DanceSection {
  title: string;
  data: TrackData[];
  /** Known dance whose titles have not arrived yet. */
  isPending?: boolean;
}

/**
 * Adds a tile for every dance of the catalog that has no title yet (#967), so
 * the « Danses » grid is complete, and in its final order, while the titles
 * load.
 */
export function withPendingDances(
  sections: DanceSection[],
  dances: readonly DanceTempo[],
): DanceSection[] {
  const shown = new Set(sections.map((s) => findDance(s.title, dances)?.code));
  const pending = dances
    .filter((dance) => !shown.has(dance.code))
    .map((dance) => ({
      title: dance.label.toUpperCase(),
      data: [],
      isPending: true,
    }));
  // Same order as the sections built by LibraryContext.
  return [...sections, ...pending].sort((a, b) =>
    a.title < b.title ? -1 : a.title > b.title ? 1 : 0,
  );
}
