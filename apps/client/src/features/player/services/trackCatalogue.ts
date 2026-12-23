import {
  LIBRARY_CHUNK_SIZE,
  LIBRARY_PAGE_RETRY_DELAY_MS,
} from "../../../config";
import type { Track, TrackRepository } from "./TrackRepository";

/** `take` cap of a backend older than #967, which answers 400 above it. */
const OLD_BACKEND_CHUNK_SIZE = 100;
/**
 * Pages requested at the same time. Enough to load the catalogue in one or
 * two round trips, few enough to stay far from the API rate limit (#584).
 */
const MAX_PARALLEL_PAGES = 4;

interface FetchPagesOptions {
  skip: number;
  /** Catalogue size when known; otherwise learnt from the first page. */
  total?: number;
  /**
   * Receives the pages in catalogue order, whatever order they land in, so
   * what is loaded never has a hole. Returns false to stop (superseded).
   */
  onPage: (tracks: Track[]) => boolean;
  /** Try a failed page once more, unless `isCurrent` says it is obsolete. */
  retry?: { isCurrent: () => boolean };
}

/**
 * Fetches every page from `skip` on, several at a time (#967). One page after
 * the other made the dances show up one by one: titles imported dance by
 * dance sit next to each other in the catalogue. Resolves with the last
 * `hasMore` seen; rejects when a page fails, after the pages before it were
 * delivered.
 */
export async function fetchTrackPages(
  repo: Pick<TrackRepository, "getTracksPage">,
  { skip, total = 0, onPage, retry }: FetchPagesOptions,
): Promise<boolean> {
  let chunk = LIBRARY_CHUNK_SIZE;
  const isChunkRefused = (error: unknown) =>
    chunk > OLD_BACKEND_CHUNK_SIZE &&
    (error as { response?: { status?: number } } | null)?.response?.status ===
      400;
  const fetchPage = async (offset: number) => {
    const take = chunk;
    const request = () =>
      repo.getTracksPage(offset, take, { background: true });
    try {
      return await request();
    } catch (error) {
      if (!retry?.isCurrent() || isChunkRefused(error)) throw error;
      await new Promise((resolve) =>
        setTimeout(resolve, LIBRARY_PAGE_RETRY_DELAY_MS),
      );
      if (!retry.isCurrent()) throw error;
      return request();
    }
  };

  let inFlight: ReturnType<typeof fetchPage>[] = [];
  let delivered = skip;
  let next = skip;
  let known = total;
  for (;;) {
    // At least one request: `hasMore`, not `total`, decides when to stop.
    while (
      inFlight.length === 0 ||
      (inFlight.length < MAX_PARALLEL_PAGES && next < known)
    ) {
      const page = fetchPage(next);
      // Awaited in order below: a later page may fail before its turn.
      page.catch(() => {});
      inFlight.push(page);
      next += chunk;
    }
    let page: Awaited<ReturnType<typeof fetchPage>>;
    try {
      page = await inFlight.shift()!;
    } catch (error) {
      if (!isChunkRefused(error)) throw error;
      // App updated before the server: start again with small pages.
      chunk = OLD_BACKEND_CHUNK_SIZE;
      inFlight = [];
      next = delivered;
      continue;
    }
    delivered += chunk;
    known = page.total;
    if (!onPage(page.tracks) || !page.hasMore) return page.hasMore;
    // A backend that keeps answering hasMore with nothing: do not loop.
    if (page.tracks.length === 0) return true;
  }
}
