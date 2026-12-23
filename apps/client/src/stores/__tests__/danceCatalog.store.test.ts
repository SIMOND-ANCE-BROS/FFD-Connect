import AsyncStorage from "@react-native-async-storage/async-storage";
import { act, renderHook, waitFor } from "@testing-library/react-native";
import { ROCK_GROUP, SPORT_DANCES } from "../../__tests__/mocks/danceCatalog";
import { ClubDisciplinesApi } from "../../services/api/club-disciplines-api";
import {
  DANCE_CATALOG_STORAGE_KEY,
  knownDances,
  useDanceCatalogStore,
  useDanceGroups,
  useTempoUnit,
} from "../danceCatalog.store";

jest.mock("../../services/api/club-disciplines-api", () => ({
  ClubDisciplinesApi: { getCatalog: jest.fn() },
}));

const getCatalog = ClubDisciplinesApi.getCatalog as jest.Mock;
const DOMAINS = [
  {
    code: "SPORT",
    label: "Sport",
    capabilities: ["TEMPO_PLAYER"],
    disciplines: [
      { code: "LATIN", label: "Latines", aliases: [], dances: SPORT_DANCES },
    ],
  },
];
const HOUR = 60 * 60 * 1000;

describe("dance catalog store (#1028)", () => {
  // Every test starts hours later: the previous load is never fresh.
  let now = Date.now();
  beforeEach(() => {
    now += 10 * HOUR;
    jest.spyOn(Date, "now").mockImplementation(() => now);
    getCatalog.mockReset();
    useDanceCatalogStore.setState({ groups: [] });
  });
  afterEach(() => jest.restoreAllMocks());

  it("loads the dances when a screen opens and keeps them on the device", async () => {
    getCatalog.mockResolvedValue(DOMAINS);
    const { result } = await renderHook(() => useDanceGroups());
    await waitFor(() => expect(result.current).toHaveLength(1));

    expect(knownDances()).toEqual(SPORT_DANCES);
    const stored = await AsyncStorage.getItem(DANCE_CATALOG_STORAGE_KEY);
    expect(stored).toContain("VALSE_LENTE");
  });

  it("asks the server once per hour, and once at a time", async () => {
    getCatalog.mockResolvedValue(DOMAINS);
    const { load } = useDanceCatalogStore.getState();
    await Promise.all([load(), load()]);
    await load();
    expect(getCatalog).toHaveBeenCalledTimes(1);

    now += 2 * HOUR;
    await load();
    expect(getCatalog).toHaveBeenCalledTimes(2);
  });

  it("keeps the local copy offline and on a server without dances", async () => {
    useDanceCatalogStore.setState({ groups: [ROCK_GROUP] });
    getCatalog.mockRejectedValueOnce(new Error("offline"));
    await useDanceCatalogStore.getState().load();
    getCatalog.mockResolvedValueOnce([]);
    await useDanceCatalogStore.getState().load();

    // Neither attempt counts as fresh.
    expect(getCatalog).toHaveBeenCalledTimes(2);
    expect(useDanceCatalogStore.getState().groups).toEqual([ROCK_GROUP]);
  });

  it("gives the unit of a style, updated with the catalog", async () => {
    const { result } = await renderHook(() => useTempoUnit("Rock 4 temps"));
    expect(result.current.label).toBe("MPM");
    await act(async () => {
      useDanceCatalogStore.setState({ groups: [ROCK_GROUP] });
    });
    expect(result.current.label).toBe("BPM");
  });
});
