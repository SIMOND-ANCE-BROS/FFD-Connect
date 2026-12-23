import { fetchTrackPages } from "../trackCatalogue";
import type { Track } from "../TrackRepository";

const TOTAL = 10_500;
const track = (i: number): Track => ({
  id: String(i),
  title: `Track ${i}`,
  artist: "Artist",
  filename: `${i}.mp3`,
  bpm: 30,
});
/** GET /tracks: refuses a `take` above `maxTake`, like the backend's DTO. */
const backend = (maxTake: number) => ({
  getTracksPage: jest.fn((skip: number, take: number) =>
    take > maxTake
      ? Promise.reject(
          Object.assign(new Error("Bad Request"), {
            response: { status: 400 },
          }),
        )
      : Promise.resolve({
          tracks: Array.from(
            { length: Math.max(0, Math.min(take, TOTAL - skip)) },
            (_, i) => track(skip + i),
          ),
          hasMore: skip + take < TOTAL,
          total: TOTAL,
        }),
  ),
});
const loadAll = async (repo: ReturnType<typeof backend>) => {
  const ids: string[] = [];
  const more = await fetchTrackPages(repo, {
    skip: 30,
    total: TOTAL,
    retry: { isCurrent: () => true },
    onPage: (tracks) => {
      ids.push(...tracks.map((t) => t.id));
      return true;
    },
  });
  expect(more).toBe(false);
  expect(ids).toEqual(
    Array.from({ length: TOTAL - 30 }, (_, i) => String(i + 30)),
  );
};

describe("fetchTrackPages", () => {
  // The API allows 100 requests a minute, all screens together: 100 tracks at
  // a time stopped at 9 830 and the last dance never showed up.
  it("loads a 10 500-track catalogue far below the rate limit (#967)", async () => {
    const repo = backend(1000);
    await loadAll(repo);
    expect(repo.getTracksPage).toHaveBeenCalledTimes(11);
  });

  it("falls back to small pages on a backend that refuses large ones", async () => {
    await loadAll(backend(100));
  });

  it("reports a refusal that small pages do not solve", async () => {
    await expect(loadAll(backend(10))).rejects.toThrow("Bad Request");
  });
});
