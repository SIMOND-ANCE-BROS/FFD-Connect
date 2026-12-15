import { DANCE_CAPABILITIES, isDanceCapability } from "@ffd-connect/shared";

// Guards the runtime resolution of @ffd-connect/shared in the app (#1035): a
// value import, not only a type, must resolve under Jest as under Metro.
describe("@ffd-connect/shared", () => {
  it("exposes the shared capability list at runtime", () => {
    expect(DANCE_CAPABILITIES).toContain("COUPLE");
    expect(isDanceCapability("PASSPORT")).toBe(true);
    expect(isDanceCapability("passport")).toBe(false);
  });
});
