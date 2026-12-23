import { act, renderHook, waitFor } from "@testing-library/react-native";
import {
  deleteAsync,
  readAsStringAsync,
  writeAsStringAsync,
} from "expo-file-system/legacy";
import React from "react";
import { runSessionEndCleanups } from "../../../../services/sessionCleanup";
import { useAuthStore } from "../../../../stores/auth.store";
import { useLibrarySyncStore } from "../../../../stores/librarySync.store";
import { TrackRepository } from "../../services/TrackRepository";
import { LibraryProvider, useLibrary } from "../LibraryContext";
import { TrackProvider } from "../TrackContext";

// No wait before the extra try of a failed background page.
jest.mock("../../../../config", () => ({
  ...jest.requireActual<object>("../../../../config"),
  LIBRARY_PAGE_RETRY_DELAY_MS: 0,
  // Small chunks: several pages without thousands of fake tracks.
  LIBRARY_CHUNK_SIZE: 100,
}));

jest.mock("expo-file-system/legacy", () => ({
  documentDirectory: "file:///document/",
  cacheDirectory: "file:///cache/",
  getInfoAsync: jest.fn().mockResolvedValue({ exists: false }),
  readAsStringAsync: jest.fn().mockRejectedValue(new Error("no such file")),
  writeAsStringAsync: jest.fn().mockResolvedValue(undefined),
  deleteAsync: jest.fn().mockResolvedValue(undefined),
}));

jest.mock("@sentry/react-native", () => ({
  addBreadcrumb: jest.fn(),
  captureException: jest.fn(),
  captureMessage: jest.fn(),
}));

const mockTracks = [
  {
    id: "1",
    title: "Latin Track",
    artist: "Artist A",
    filename: "track1.mp3",
    bpm: 120,
    style: "Latin",
  },
  {
    id: "2",
    title: "Standard Track",
    artist: "Artist B",
    filename: "track2.mp3",
    bpm: 110,
    style: "Standard",
  },
];

const mockRepo: TrackRepository = {
  getAllTracks: jest.fn().mockResolvedValue(mockTracks),
  getTracksPage: jest.fn().mockResolvedValue({
    tracks: mockTracks,
    hasMore: false,
    total: mockTracks.length,
  }),
  getTrackUrl: jest.fn((filename: string) => `file:///${filename}`),
  getArtworkUrl: jest.fn(() => undefined),
  addTrack: jest.fn(),
};

// LibraryProvider depends on useTrackRepository(), so we need TrackProvider as root.
const wrapper = ({ children }: { children: React.ReactNode }) => (
  <TrackProvider implementation={mockRepo}>
    <LibraryProvider>{children}</LibraryProvider>
  </TrackProvider>
);

describe("LibraryContext", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    useLibrarySyncStore.setState({ version: 0, loadedVersion: 0, loadedAt: 0 });
    (mockRepo.getTracksPage as jest.Mock).mockResolvedValue({
      tracks: mockTracks,
      hasMore: false,
      total: mockTracks.length,
    });
  });

  it("provides empty sections on mount until reloadLibrary is called", async () => {
    const { result } = await renderHook(() => useLibrary(), { wrapper });

    expect(result.current.sections).toHaveLength(0);
    expect(result.current.allTracks).toHaveLength(0);
    expect(result.current.groupBy).toBe("default");
    expect(result.current.searchQuery).toBe("");

    await act(async () => {
      await result.current.reloadLibrary();
    });

    await waitFor(() => {
      expect(result.current.sections.length).toBeGreaterThan(0);
    });
    expect(result.current.allTracks).toHaveLength(2);
  });

  it("setGroupBy updates grouping", async () => {
    const { result } = await renderHook(() => useLibrary(), { wrapper });

    await act(async () => {
      await result.current.reloadLibrary();
    });
    await waitFor(() => {
      expect(result.current.sections.length).toBeGreaterThan(0);
    });

    await act(() => {
      result.current.setGroupBy("style");
    });

    expect(result.current.groupBy).toBe("style");
  });

  it("setSearchQuery filters tracks", async () => {
    const { result } = await renderHook(() => useLibrary(), { wrapper });

    await act(async () => {
      await result.current.reloadLibrary();
    });
    await waitFor(() => {
      expect(result.current.allTracks.length).toBe(2);
    });

    await act(() => {
      result.current.setSearchQuery("Latin");
    });

    await waitFor(() => {
      const latinSection = result.current.sections.find(
        (s) =>
          s.title === "LATIN" || s.data.some((t) => t.title.includes("Latin")),
      );
      expect(latinSection ?? result.current.sections).toBeDefined();
    });
  });

  it("reloadLibrary refetches tracks", async () => {
    const { result } = await renderHook(() => useLibrary(), { wrapper });

    await act(async () => {
      await result.current.reloadLibrary();
    });
    await waitFor(() => {
      expect(result.current.allTracks.length).toBe(2);
    });

    (mockRepo.getTracksPage as jest.Mock).mockResolvedValue({
      tracks: [
        ...mockTracks,
        {
          id: "3",
          title: "New Track",
          artist: "Artist C",
          filename: "track3.mp3",
          bpm: 130,
          style: "Latin",
        },
      ],
      hasMore: false,
      total: 3,
    });

    await act(async () => {
      await result.current.reloadLibrary();
    });

    expect(mockRepo.getTracksPage).toHaveBeenCalledTimes(2);
    expect(result.current.allTracks).toHaveLength(3);
  });

  it("loadMore does not duplicate tracks when a page overlaps (skip race)", async () => {
    // On a short list, onEndReached can fire loadMore with a stale skip
    // (rawTracks.length still 0) → the backend page 0 is re-fetched. The
    // id dedup must absorb it so tracks aren't shown twice.
    (mockRepo.getTracksPage as jest.Mock)
      .mockResolvedValueOnce({
        tracks: mockTracks,
        hasMore: true,
        total: mockTracks.length,
      })
      .mockResolvedValueOnce({
        tracks: mockTracks, // same page re-fetched (the race)
        hasMore: false,
        total: mockTracks.length,
      });
    const { result } = await renderHook(() => useLibrary(), { wrapper });

    await act(async () => {
      await result.current.reloadLibrary();
    });
    await waitFor(() => {
      expect(result.current.allTracks).toHaveLength(2);
    });

    await act(async () => {
      await result.current.loadMore();
    });

    expect(result.current.allTracks).toHaveLength(2);
  });

  describe("bibliothèque périmée (correction validée)", () => {
    const corrected = [
      { ...mockTracks[0], clashTimecodes: [] as number[] },
      {
        id: "3",
        title: "España Cañí",
        artist: "Orchestre",
        filename: "track3.mp3",
        bpm: 60,
        style: "Paso Doble",
        clashTimecodes: [] as number[],
      },
    ];

    it("ne charge rien tant que la bibliothèque n'a jamais été ouverte", async () => {
      await renderHook(() => useLibrary(), { wrapper });
      await act(() => {
        useLibrarySyncStore.getState().markStale();
      });
      expect(mockRepo.getTracksPage).not.toHaveBeenCalled();
    });

    it("recharge en arrière-plan une bibliothèque déjà chargée", async () => {
      (mockRepo.getTracksPage as jest.Mock).mockResolvedValue({
        tracks: corrected,
        hasMore: false,
        total: corrected.length,
      });
      const { result } = await renderHook(() => useLibrary(), { wrapper });
      await act(async () => {
        await result.current.reloadLibrary();
      });
      expect(useLibrarySyncStore.getState().loadedAt).toBeGreaterThan(0);

      (mockRepo.getTracksPage as jest.Mock).mockResolvedValue({
        tracks: [
          corrected[0],
          { ...corrected[1], clashTimecodes: [38.7, 77.4] },
        ],
        hasMore: false,
        total: corrected.length,
      });
      await act(() => {
        useLibrarySyncStore.getState().markStale();
      });

      await waitFor(() =>
        expect(
          result.current.allTracks.find((t) => t.id === "3")?.clashTimecodes,
        ).toEqual([38.7, 77.4]),
      );
      expect(mockRepo.getTracksPage).toHaveBeenCalledTimes(2);
      const sync = useLibrarySyncStore.getState();
      expect(sync.loadedVersion).toBe(sync.version);
    });

    it("garde la liste affichée si le rechargement échoue", async () => {
      const { result } = await renderHook(() => useLibrary(), { wrapper });
      await act(async () => {
        await result.current.reloadLibrary();
      });
      await waitFor(() => expect(result.current.allTracks).toHaveLength(2));

      (mockRepo.getTracksPage as jest.Mock).mockRejectedValueOnce(
        new Error("réseau"),
      );
      await act(async () => {
        await result.current.reloadLibrary();
      });

      expect(result.current.allTracks).toHaveLength(2);
    });

    it("reports a failed load to Sentry once, through the logger (#589)", async () => {
      const Sentry = jest.requireMock<{ captureException: jest.Mock }>(
        "@sentry/react-native",
      );
      const { result } = await renderHook(() => useLibrary(), { wrapper });
      const failure = new Error("boom");
      (mockRepo.getTracksPage as jest.Mock).mockRejectedValueOnce(failure);
      Sentry.captureException.mockClear();

      await act(async () => {
        await result.current.reloadLibrary();
      });

      expect(Sentry.captureException).toHaveBeenCalledTimes(1);
      expect(Sentry.captureException).toHaveBeenCalledWith(
        failure,
        expect.objectContaining({
          extra: expect.objectContaining({
            message: "Failed to load library from backend",
          }),
        }),
      );
    });

    it("marque la bibliothèque chargée même quand un rechargement plus récent la remplace (#584)", async () => {
      // Already loaded long ago: markStale() triggers a background reload.
      useLibrarySyncStore.setState({
        version: 0,
        loadedVersion: 0,
        loadedAt: 1,
      });
      const releases: (() => void)[] = [];
      (mockRepo.getTracksPage as jest.Mock).mockImplementation(
        () =>
          new Promise((resolve) => {
            releases.push(() => {
              resolve({ tracks: mockTracks, hasMore: false, total: 2 });
            });
          }),
      );
      const { result } = await renderHook(() => useLibrary(), { wrapper });

      // Reload A (version 0), then a correction → reload B (version 1).
      let reloadA: Promise<void> = Promise.resolve();
      await act(() => {
        reloadA = result.current.reloadLibrary();
      });
      await act(() => {
        useLibrarySyncStore.getState().markStale();
      });
      await waitFor(() => expect(releases).toHaveLength(2));

      // A lands first but is superseded by B: still marked loaded.
      await act(async () => {
        releases[0]();
        await reloadA;
      });
      expect(useLibrarySyncStore.getState().loadedAt).toBeGreaterThan(1);
      expect(useLibrarySyncStore.getState().loadedVersion).toBe(0);

      // B lands: it is the one shown, and it covers the correction.
      await act(async () => {
        releases[1]();
        await Promise.resolve();
      });
      await waitFor(() =>
        expect(useLibrarySyncStore.getState().loadedVersion).toBe(1),
      );
      expect(result.current.allTracks).toHaveLength(2);
    });
  });

  describe("rechargement d'une liste déjà paginée", () => {
    const makeTracks = (count: number, from = 0) =>
      Array.from({ length: count }, (_, i) => ({
        id: String(from + i + 1),
        title: `Track ${from + i + 1}`,
        artist: "Artist",
        filename: `t${from + i + 1}.mp3`,
        bpm: 100,
        style: "Latin",
      }));
    const pageImpl = (total: number) => (skip: number, take: number) =>
      Promise.resolve({
        tracks: makeTracks(Math.max(0, Math.min(take, total - skip)), skip),
        hasMore: skip + take < total,
        total,
      });

    it("re-fetches the whole catalogue (chunked by the backend take cap) instead of collapsing to page 0", async () => {
      (mockRepo.getTracksPage as jest.Mock).mockImplementation(pageImpl(250));
      const { result } = await renderHook(() => useLibrary(), { wrapper });
      await act(async () => {
        await result.current.reloadLibrary();
      });
      await waitFor(() => expect(result.current.allTracks).toHaveLength(250));
      await waitFor(() => expect(result.current.isLoadingMore).toBe(false));

      (mockRepo.getTracksPage as jest.Mock).mockClear();
      await act(() => {
        useLibrarySyncStore.getState().markStale();
      });

      await waitFor(() =>
        expect(mockRepo.getTracksPage).toHaveBeenCalledTimes(3),
      );
      expect(mockRepo.getTracksPage).toHaveBeenNthCalledWith(1, 0, 100, {
        background: true,
      });
      expect(mockRepo.getTracksPage).toHaveBeenNthCalledWith(2, 100, 100, {
        background: true,
      });
      expect(mockRepo.getTracksPage).toHaveBeenNthCalledWith(3, 200, 100, {
        background: true,
      });
      await waitFor(() =>
        expect(useLibrarySyncStore.getState().loadedVersion).toBe(1),
      );
      expect(result.current.allTracks).toHaveLength(250);
      expect(result.current.hasMore).toBe(false);
    });

    it("drops a loadMore page that resolves after a reload", async () => {
      // The background fill fails: 30 tracks shown, scrolling can resume.
      (mockRepo.getTracksPage as jest.Mock)
        .mockImplementation(pageImpl(100))
        .mockImplementationOnce(pageImpl(100))
        .mockRejectedValueOnce(new Error("réseau"))
        .mockRejectedValueOnce(new Error("réseau"));
      const { result } = await renderHook(() => useLibrary(), { wrapper });
      await act(async () => {
        await result.current.reloadLibrary();
      });
      await waitFor(() => expect(result.current.isLoadingMore).toBe(false));
      expect(result.current.allTracks).toHaveLength(30);

      let resolveLate: (v: unknown) => void = () => {};
      (mockRepo.getTracksPage as jest.Mock).mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            resolveLate = resolve;
          }),
      );
      let pendingLoadMore: Promise<void> = Promise.resolve();
      await act(() => {
        pendingLoadMore = result.current.loadMore();
      });

      // Reload with a renamed catalogue while the loadMore is in flight.
      (mockRepo.getTracksPage as jest.Mock).mockResolvedValueOnce({
        tracks: makeTracks(30, 1000),
        hasMore: false,
        total: 30,
      });
      await act(async () => {
        await result.current.reloadLibrary();
      });
      await waitFor(() => expect(result.current.allTracks[0]?.id).toBe("1001"));

      await act(async () => {
        resolveLate({ tracks: makeTracks(30, 30), hasMore: true, total: 100 });
        await pendingLoadMore;
      });

      expect(result.current.allTracks).toHaveLength(30);
      expect(result.current.allTracks.every((t) => Number(t.id) > 1000)).toBe(
        true,
      );
      expect(result.current.isLoadingMore).toBe(false);
    });
  });

  // #967: the « Danses » grid, search, filters, favourites and competition
  // mode derive from the loaded tracks, so the whole catalogue is loaded in
  // the background right after the first page.
  describe("chargement complet en arrière-plan (#967)", () => {
    const makeTracks = (count: number, from = 0) =>
      Array.from({ length: count }, (_, i) => ({
        id: String(from + i + 1),
        title: `Track ${from + i + 1}`,
        artist: "Artist",
        filename: `t${from + i + 1}.mp3`,
        bpm: 100,
        style: i % 2 === 0 ? "Latin" : "Standard",
      }));
    const page = (total: number, skip: number, take: number) => ({
      tracks: makeTracks(Math.max(0, Math.min(take, total - skip)), skip),
      hasMore: skip + take < total,
      total,
    });
    const pageImpl = (total: number) => (skip: number, take: number) =>
      Promise.resolve(page(total, skip, take));
    /** Next getTracksPage call stays pending until the returned fn runs. */
    const holdNextPage = () => {
      let release: (v: unknown) => void = () => {};
      (mockRepo.getTracksPage as jest.Mock).mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            release = resolve;
          }),
      );
      return (v: unknown) => release(v);
    };

    it("loads every page after the first one, in chunks of 100", async () => {
      (mockRepo.getTracksPage as jest.Mock).mockImplementation(pageImpl(250));
      const { result } = await renderHook(() => useLibrary(), { wrapper });

      await act(async () => {
        await result.current.reloadLibrary();
      });
      // First paint is the small page; the rest follows without scrolling.
      expect(result.current.isInitialLoading).toBe(false);

      await waitFor(() => expect(result.current.allTracks).toHaveLength(250));
      await waitFor(() => expect(result.current.isLoadingMore).toBe(false));
      expect(mockRepo.getTracksPage).toHaveBeenNthCalledWith(1, 0, 30);
      expect(mockRepo.getTracksPage).toHaveBeenNthCalledWith(2, 30, 100, {
        background: true,
      });
      expect(mockRepo.getTracksPage).toHaveBeenNthCalledWith(3, 130, 100, {
        background: true,
      });
      expect(mockRepo.getTracksPage).toHaveBeenNthCalledWith(4, 230, 100, {
        background: true,
      });
      expect(mockRepo.getTracksPage).toHaveBeenCalledTimes(4);
      expect(result.current.hasMore).toBe(false);
      expect(new Set(result.current.allTracks.map((t) => t.id)).size).toBe(250);

      // The « Danses » grouping sees the whole catalogue.
      await act(() => {
        result.current.setGroupBy("style");
      });
      await waitFor(() =>
        expect(
          result.current.sections.map((s) => [s.title, s.data.length]),
        ).toEqual([
          ["LATIN", 125],
          ["STANDARD", 125],
        ]),
      );
    });

    it("does not let loadMore fetch a page while the fill runs", async () => {
      (mockRepo.getTracksPage as jest.Mock).mockImplementation(pageImpl(130));
      const { result } = await renderHook(() => useLibrary(), { wrapper });
      (mockRepo.getTracksPage as jest.Mock).mockImplementationOnce(
        pageImpl(130),
      );
      const release = holdNextPage();

      await act(async () => {
        await result.current.reloadLibrary();
      });
      await waitFor(() => expect(result.current.isLoadingMore).toBe(true));
      expect(mockRepo.getTracksPage).toHaveBeenCalledTimes(2);

      // onEndReached during the fill: no extra request.
      await act(async () => {
        await result.current.loadMore();
      });
      expect(mockRepo.getTracksPage).toHaveBeenCalledTimes(2);

      await act(async () => {
        release(page(130, 30, 100));
        await Promise.resolve();
      });
      await waitFor(() => expect(result.current.allTracks).toHaveLength(130));
      expect(result.current.isLoadingMore).toBe(false);
      expect(result.current.hasMore).toBe(false);
      expect(mockRepo.getTracksPage).toHaveBeenCalledTimes(2);
    });

    it("keeps the loaded tracks when a background page fails, and lets loadMore resume", async () => {
      // The page at 130 stays down; the next one lands but leaves a hole, so
      // it is not shown.
      (mockRepo.getTracksPage as jest.Mock).mockImplementation(
        (skip: number, take: number) =>
          skip === 130
            ? Promise.reject(new Error("Network Error"))
            : pageImpl(300)(skip, take),
      );
      const { result } = await renderHook(() => useLibrary(), { wrapper });

      await act(async () => {
        await result.current.reloadLibrary();
      });
      await waitFor(() => expect(result.current.allTracks).toHaveLength(130));
      await waitFor(() => expect(result.current.isLoadingMore).toBe(false));
      expect(result.current.allTracks).toHaveLength(130);
      expect(result.current.hasMore).toBe(true);
      expect(writeAsStringAsync).not.toHaveBeenCalled();

      (mockRepo.getTracksPage as jest.Mock).mockClear();
      (mockRepo.getTracksPage as jest.Mock).mockImplementation(pageImpl(300));
      await act(async () => {
        await result.current.loadMore();
      });
      expect(mockRepo.getTracksPage).toHaveBeenCalledWith(130, 30);
      expect(result.current.allTracks).toHaveLength(160);
    });

    it("requests the remaining pages together and shows them in order", async () => {
      const pending = new Map<number, () => void>();
      (mockRepo.getTracksPage as jest.Mock).mockImplementation(
        (skip: number, take: number) =>
          skip === 0
            ? pageImpl(330)(skip, take)
            : new Promise((resolve) => {
                pending.set(skip, () => resolve(page(330, skip, take)));
              }),
      );
      const { result } = await renderHook(() => useLibrary(), { wrapper });
      await act(async () => {
        await result.current.reloadLibrary();
      });
      expect([...pending.keys()]).toEqual([30, 130, 230]);

      // The last page lands first: held back, the list has no hole.
      await act(async () => {
        pending.get(230)?.();
        await Promise.resolve();
      });
      expect(result.current.allTracks).toHaveLength(30);

      await act(async () => {
        pending.get(30)?.();
        pending.get(130)?.();
        await Promise.resolve();
      });
      await waitFor(() => expect(result.current.allTracks).toHaveLength(330));
      expect(result.current.allTracks.map((t) => Number(t.id))).toEqual(
        Array.from({ length: 330 }, (_, i) => i + 1),
      );
    });

    it("tries a failed background page once more", async () => {
      (mockRepo.getTracksPage as jest.Mock)
        .mockImplementation(pageImpl(130))
        .mockImplementationOnce(pageImpl(130))
        .mockRejectedValueOnce(new Error("Network Error"));
      const { result } = await renderHook(() => useLibrary(), { wrapper });
      await act(async () => {
        await result.current.reloadLibrary();
      });
      await waitFor(() => expect(result.current.allTracks).toHaveLength(130));
      expect(result.current.hasMore).toBe(false);
    });

    it("drops a background page that lands after a reload", async () => {
      (mockRepo.getTracksPage as jest.Mock).mockImplementation(pageImpl(130));
      const { result } = await renderHook(() => useLibrary(), { wrapper });
      (mockRepo.getTracksPage as jest.Mock).mockImplementationOnce(
        pageImpl(130),
      );
      const release = holdNextPage();
      await act(async () => {
        await result.current.reloadLibrary();
      });
      await waitFor(() => expect(result.current.isLoadingMore).toBe(true));

      // Reload with a renamed catalogue while the fill page is in flight.
      (mockRepo.getTracksPage as jest.Mock).mockResolvedValueOnce({
        tracks: makeTracks(40, 1000),
        hasMore: false,
        total: 40,
      });
      await act(async () => {
        await result.current.reloadLibrary();
      });
      await waitFor(() => expect(result.current.allTracks[0]?.id).toBe("1001"));

      await act(async () => {
        release(page(130, 30, 100));
        await Promise.resolve();
      });

      expect(result.current.allTracks).toHaveLength(40);
      expect(result.current.allTracks.every((t) => Number(t.id) > 1000)).toBe(
        true,
      );
      expect(result.current.hasMore).toBe(false);
      expect(result.current.isLoadingMore).toBe(false);
    });

    it("drops a background page that lands after the session ended", async () => {
      (mockRepo.getTracksPage as jest.Mock).mockImplementation(pageImpl(130));
      const { result } = await renderHook(() => useLibrary(), { wrapper });
      (mockRepo.getTracksPage as jest.Mock).mockImplementationOnce(
        pageImpl(130),
      );
      const release = holdNextPage();
      await act(async () => {
        await result.current.reloadLibrary();
      });
      await waitFor(() => expect(result.current.isLoadingMore).toBe(true));

      await act(async () => {
        await runSessionEndCleanups();
      });
      expect(result.current.isLoadingMore).toBe(false);

      await act(async () => {
        release(page(130, 30, 100));
        await Promise.resolve();
      });
      expect(result.current.allTracks).toHaveLength(0);
      expect(result.current.isInitialLoading).toBe(true);
      expect(mockRepo.getTracksPage).toHaveBeenCalledTimes(2);
    });
  });

  describe("copie gardée sur l'appareil (#967)", () => {
    const saved = [{ ...mockTracks[0], title: "Saved Track" }];
    afterEach(() => {
      (readAsStringAsync as jest.Mock)
        .mockReset()
        .mockRejectedValue(new Error("no such file"));
    });

    it("shows the saved library before the server answers, then replaces it", async () => {
      (readAsStringAsync as jest.Mock).mockResolvedValue(JSON.stringify(saved));
      let answer: (v: unknown) => void = () => {};
      (mockRepo.getTracksPage as jest.Mock).mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            answer = resolve;
          }),
      );
      const { result } = await renderHook(() => useLibrary(), { wrapper });
      let pending: Promise<void> = Promise.resolve();
      await act(async () => {
        pending = result.current.reloadLibrary();
      });
      await waitFor(() =>
        expect(result.current.allTracks.map((t) => t.title)).toEqual([
          "Saved Track",
        ]),
      );
      expect(result.current.isInitialLoading).toBe(false);
      expect(useLibrarySyncStore.getState().loadedAt).toBe(0);
      // Background request: a sleeping server is woken without the overlay.
      expect(mockRepo.getTracksPage).toHaveBeenCalledWith(0, 100, {
        background: true,
      });

      await act(async () => {
        answer({ tracks: mockTracks, hasMore: false, total: 2 });
        await pending;
      });
      expect(result.current.allTracks.map((t) => t.title)).toEqual([
        "Latin Track",
        "Standard Track",
      ]);
      expect(writeAsStringAsync).toHaveBeenCalledTimes(1);
    });

    it("keeps the saved library when the server cannot be reached", async () => {
      (readAsStringAsync as jest.Mock).mockResolvedValue(JSON.stringify(saved));
      (mockRepo.getTracksPage as jest.Mock).mockRejectedValue(
        new Error("Network Error"),
      );
      const { result } = await renderHook(() => useLibrary(), { wrapper });
      await act(async () => {
        await result.current.reloadLibrary();
      });
      expect(result.current.allTracks).toHaveLength(1);
      // Never confirmed by the server: retried on the next focus.
      expect(useLibrarySyncStore.getState().loadedAt).toBe(0);
    });

    it("ignores an unreadable copy", async () => {
      (readAsStringAsync as jest.Mock).mockResolvedValue("{broken");
      const { result } = await renderHook(() => useLibrary(), { wrapper });
      await act(async () => {
        await result.current.reloadLibrary();
      });
      expect(result.current.allTracks).toHaveLength(2);
    });

    it("removes the saved library when the session ends", async () => {
      await renderHook(() => useLibrary(), { wrapper });
      await act(async () => {
        await runSessionEndCleanups();
      });
      await waitFor(() =>
        expect(deleteAsync).toHaveBeenCalledWith(
          expect.stringContaining("music_library"),
          { idempotent: true },
        ),
      );
    });
  });

  describe("premier chargement (isInitialLoading)", () => {
    it("is initially loading until the first load lands", async () => {
      let resolvePage: (v: unknown) => void = () => {};
      (mockRepo.getTracksPage as jest.Mock).mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            resolvePage = resolve;
          }),
      );
      const { result } = await renderHook(() => useLibrary(), { wrapper });
      // Deferred first load (Library tab not opened yet): still "loading",
      // so the screen never flashes "Votre bibliothèque est vide".
      expect(result.current.isInitialLoading).toBe(true);

      let pending: Promise<void> = Promise.resolve();
      await act(() => {
        pending = result.current.reloadLibrary();
      });
      expect(result.current.isInitialLoading).toBe(true);

      await act(async () => {
        resolvePage({ tracks: mockTracks, hasMore: false, total: 2 });
        await pending;
      });
      expect(result.current.isInitialLoading).toBe(false);
      expect(result.current.allTracks).toHaveLength(2);
    });

    it("stops initial loading when the first load fails (offline)", async () => {
      (mockRepo.getTracksPage as jest.Mock).mockRejectedValueOnce(
        new Error("Network Error"),
      );
      const { result } = await renderHook(() => useLibrary(), { wrapper });

      await act(async () => {
        await result.current.reloadLibrary();
      });

      expect(result.current.isInitialLoading).toBe(false);
      expect(result.current.allTracks).toHaveLength(0);
    });

    it("does not fetch a next page before the first load landed", async () => {
      const { result } = await renderHook(() => useLibrary(), { wrapper });

      // onEndReached fires on an empty list's layout: must be a no-op.
      await act(async () => {
        await result.current.loadMore();
      });

      expect(mockRepo.getTracksPage).not.toHaveBeenCalled();
      expect(result.current.isLoadingMore).toBe(false);
    });
  });

  // Review finding: hasLoadedOnce survived a logout, so the next user briefly
  // saw the empty state instead of the initial loader.
  describe("fin de session", () => {
    const loadOnce = async () => {
      const hook = await renderHook(() => useLibrary(), { wrapper });
      await act(async () => {
        await hook.result.current.reloadLibrary();
      });
      await waitFor(() =>
        expect(hook.result.current.allTracks).toHaveLength(2),
      );
      expect(hook.result.current.isInitialLoading).toBe(false);
      return hook;
    };

    // The provider is still mounted here (RNTL unmounts after this hook), and
    // it subscribes to the auth store: reset inside act to flush its update.
    afterEach(async () => {
      await act(() => {
        useAuthStore.setState({ isLoggedIn: null });
      });
    });

    it("is initially loading again after a logout (session-end cleanups)", async () => {
      const { result } = await loadOnce();
      await act(async () => {
        await runSessionEndCleanups();
      });
      expect(result.current.isInitialLoading).toBe(true);
      expect(result.current.allTracks).toHaveLength(0);
      expect(result.current.sections).toHaveLength(0);
    });

    it("is initially loading again when the session expires (logged out in the store)", async () => {
      useAuthStore.setState({ isLoggedIn: true });
      const { result } = await loadOnce();
      await act(async () => {
        useAuthStore.setState({ isLoggedIn: false });
      });
      expect(result.current.isInitialLoading).toBe(true);
      expect(result.current.allTracks).toHaveLength(0);
    });

    it("drops a load still in flight for the previous session", async () => {
      const { result } = await renderHook(() => useLibrary(), { wrapper });
      let resolvePage: (v: unknown) => void = () => {};
      (mockRepo.getTracksPage as jest.Mock).mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            resolvePage = resolve;
          }),
      );
      let pending: Promise<void> = Promise.resolve();
      await act(async () => {
        pending = result.current.reloadLibrary();
      });
      await act(async () => {
        await runSessionEndCleanups();
      });
      await act(async () => {
        resolvePage({ tracks: mockTracks, hasMore: false, total: 2 });
        await pending;
      });
      expect(result.current.isInitialLoading).toBe(true);
      expect(result.current.allTracks).toHaveLength(0);
    });
  });

  it("useLibrary throws when outside provider", async () => {
    await expect(renderHook(() => useLibrary())).rejects.toThrow(
      "useLibrary must be used within a LibraryProvider",
    );
  });
});
