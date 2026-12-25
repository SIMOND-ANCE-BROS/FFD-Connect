import type { TrackData } from "../../../player/context/PlayerContext";
import { cacheTrack, TrackDownloadError } from "../competitionAudioCache";
import { cacheTrackOrSubstitute } from "../trackSubstitution";

jest.mock("../competitionAudioCache", () => ({
  ...jest.requireActual<object>("../competitionAudioCache"),
  cacheTrack: jest.fn(),
}));

const t = (id: string): TrackData => ({
  id,
  title: `Samba ${id}`,
  artist: "Artiste",
  url: `https://static/uploads/${id}.mp3`,
  style: "Samba",
});
const pool = Array.from({ length: 10 }, (_, i) => t(`s${i}`));

const failFor = (missing: boolean, ...ids: string[]) =>
  (cacheTrack as jest.Mock).mockImplementation((track: TrackData) =>
    ids.includes(track.id)
      ? Promise.reject(new TrackDownloadError(track, missing))
      : Promise.resolve(`file:///${track.id}`),
  );

describe("cacheTrackOrSubstitute", () => {
  beforeEach(() => jest.clearAllMocks());

  it("prefers a track the programme does not play yet", async () => {
    failFor(true, "s0");
    await expect(
      cacheTrackOrSubstitute(pool[0], pool, new Set(["s0", "s1"]), new Set()),
    ).resolves.toEqual({ track: pool[2], uri: "file:///s2" });
  });

  it("repeats a track already played rather than refusing the programme", async () => {
    failFor(true, "s0");
    const two = pool.slice(0, 2);
    await expect(
      cacheTrackOrSubstitute(two[0], two, new Set(["s0", "s1"]), new Set()),
    ).resolves.toEqual({ track: two[1], uri: "file:///s1" });
  });

  it("does not look for another track when the network failed", async () => {
    failFor(false, "s0");
    await expect(
      cacheTrackOrSubstitute(pool[0], pool, new Set(["s0"]), new Set()),
    ).rejects.toMatchObject({ missing: false });
    expect(cacheTrack).toHaveBeenCalledTimes(1);
  });

  it("gives up after a few replacements, naming the drawn track", async () => {
    failFor(true, ...pool.map((track) => track.id));
    await expect(
      cacheTrackOrSubstitute(pool[0], pool, new Set(["s0"]), new Set()),
    ).rejects.toMatchObject({ missing: true, track: pool[0] });
    expect(cacheTrack).toHaveBeenCalledTimes(6);
  });
});
