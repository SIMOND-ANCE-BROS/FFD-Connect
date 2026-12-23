export interface Track {
  id: string;
  title: string;
  artist: string;
  filename: string;
  bpm: number;
  artwork?: string;
  style?: string;
  /** Paso doble : timecodes (secondes) des appels/coups, édités par un admin (#paso-clashes). */
  clashTimecodes?: number[];
}

export interface TracksPageResponse {
  tracks: Track[];
  hasMore: boolean;
  total: number;
}

export interface TrackRepository {
  getAllTracks(): Promise<Track[]>;
  /**
   * `background`: the user already sees a library, so a sleeping backend is
   * woken without the full-screen overlay.
   */
  getTracksPage(
    skip: number,
    take: number,
    options?: { background?: boolean },
  ): Promise<TracksPageResponse>;
  getTrackUrl(filename?: string | null): string;
  getArtworkUrl(artworkFilename?: string | null): string | undefined;
  addTrack(track: Partial<Track>): Promise<void>;
}
