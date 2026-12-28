import AsyncStorage from "@react-native-async-storage/async-storage";
import {
  clearCheckinList,
  loadCheckinList,
  purgeExpiredCheckinList,
  saveCheckinList,
} from "../checkinListStorage";
import { clearLicenseSnapshot } from "../licenseSnapshot";

const KEY = "checkin_list_v1";
const list = {
  paid: ["l1"],
  unpaid: ["l2"],
  generatedAt: "2026-12-26T07:00:00.000Z",
  expiresAt: "2026-12-26T23:00:00.000Z",
};
const DURING = new Date("2026-12-26T12:00:00.000Z");
const AFTER = new Date("2026-12-26T23:00:00.000Z");

describe("checkinListStorage (#1365)", () => {
  beforeEach(() => AsyncStorage.clear());

  it("gives back the list of that competition only", async () => {
    await saveCheckinList("c1", list);
    await expect(loadCheckinList("c1", DURING)).resolves.toMatchObject(list);
    await expect(loadCheckinList("c2", DURING)).resolves.toBeNull();
  });

  it("keeps nothing but the licence ids and dates", async () => {
    await saveCheckinList("c1", { ...list, name: "X" } as typeof list);
    expect(JSON.parse((await AsyncStorage.getItem(KEY)) ?? "")).toEqual({
      competitionId: "c1",
      ...list,
    });
  });

  it("stops at the end of the competition, then is deleted", async () => {
    await saveCheckinList("c1", list);
    await purgeExpiredCheckinList(DURING);
    expect(await AsyncStorage.getItem(KEY)).not.toBeNull();
    await expect(loadCheckinList("c1", AFTER)).resolves.toBeNull();
    await purgeExpiredCheckinList(AFTER);
    expect(await AsyncStorage.getItem(KEY)).toBeNull();
  });

  it("is deleted with the account's data", async () => {
    await saveCheckinList("c1", list);
    await clearLicenseSnapshot();
    expect(await AsyncStorage.getItem(KEY)).toBeNull();
  });

  it.each(["not json", "{}", '{"competitionId":"c1","paid":[1]}'])(
    "ignores an unreadable list (%s)",
    async (raw) => {
      await AsyncStorage.setItem(KEY, raw);
      await expect(loadCheckinList("c1", DURING)).resolves.toBeNull();
      await clearCheckinList();
    },
  );
});
