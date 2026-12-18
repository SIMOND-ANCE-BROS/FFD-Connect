import { DANCE_CAPABILITIES } from "@ffd-connect/shared";
import { knownCapabilities } from "./dance-capabilities";

describe("dance capabilities (#1022)", () => {
  it("reads the shared list at runtime (#1035)", () => {
    expect(DANCE_CAPABILITIES).toContain("PASSPORT");
  });

  describe("knownCapabilities", () => {
    it("keeps known capabilities in stored order", () => {
      expect(knownCapabilities(["PASSPORT", "COUPLE"])).toEqual([
        "PASSPORT",
        "COUPLE",
      ]);
    });

    it("drops unknown values, other cases, prototype keys and duplicates", () => {
      expect(
        knownCapabilities([
          "COUPLE",
          "BATTLE",
          "couple",
          "",
          "toString",
          "COUPLE",
          "TEAM",
        ]),
      ).toEqual(["COUPLE", "TEAM"]);
    });

    it("returns an empty list for no capability", () => {
      expect(knownCapabilities([])).toEqual([]);
    });
  });
});
