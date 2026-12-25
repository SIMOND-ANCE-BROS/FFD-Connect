import AsyncStorage from "@react-native-async-storage/async-storage";
import {
  loadActiveCompetitionId,
  saveActiveCompetitionId,
} from "../activeCompetitionStorage";

const MORNING = new Date(2026, 5, 6, 8, 0);
const EVENING = new Date(2026, 5, 6, 21, 0);
const NEXT_DAY = new Date(2026, 5, 7, 0, 5);

describe("activeCompetitionStorage (#668)", () => {
  beforeEach(async () => {
    await AsyncStorage.clear();
  });

  it("returns the competition fetched earlier the same day", async () => {
    await saveActiveCompetitionId("comp-1", MORNING);
    expect(await loadActiveCompetitionId(EVENING)).toBe("comp-1");
  });

  it("forgets it the next day", async () => {
    await saveActiveCompetitionId("comp-1", MORNING);
    expect(await loadActiveCompetitionId(NEXT_DAY)).toBeNull();
  });

  it("is cleared when the server says there is none today", async () => {
    await saveActiveCompetitionId("comp-1", MORNING);
    await saveActiveCompetitionId(null, EVENING);
    expect(await loadActiveCompetitionId(EVENING)).toBeNull();
  });

  it.each(["{not json", "42", '{"id":1}'])(
    "ignores an unreadable entry (%s)",
    async (raw) => {
      await AsyncStorage.setItem("active_competition_v1", raw);
      expect(await loadActiveCompetitionId(MORNING)).toBeNull();
    },
  );
});
