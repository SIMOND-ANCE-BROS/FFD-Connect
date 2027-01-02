import { FakeAndroidPhone } from "./fake-android-phone.mock";
import { loadRestoreKeyConfig } from "./restore-key.config";

const load = (env: Record<string, string>) =>
  loadRestoreKeyConfig((key) => env[key]);

describe("loadRestoreKeyConfig (#1557)", () => {
  it("is off when nothing is set", () => {
    expect(load({})).toMatchObject({ enabled: false, notConfigured: true });
  });

  it.each(["abc", ",", `${FakeAndroidPhone.CERT},nope`])(
    "is off, naming the variable but not its value, for %p",
    (value) => {
      const config = load({ RESTORE_KEY_ANDROID_CERTS: value });
      expect(config).toEqual({
        enabled: false,
        notConfigured: false,
        reason:
          "RESTORE_KEY_ANDROID_CERTS is not a list of SHA-256 fingerprints",
      });
    },
  );

  it("turns the Play Console fingerprints into the origins Android signs", () => {
    const other = "0".repeat(64);
    expect(
      load({
        RESTORE_KEY_ANDROID_CERTS: `${FakeAndroidPhone.CERT}, ${other}`,
        RESTORE_KEY_RP_ID: "example.org",
      }),
    ).toEqual({
      enabled: true,
      rpId: "example.org",
      origins: [
        `android:apk-key-hash:${Buffer.alloc(32, 0xab).toString("base64url")}`,
        `android:apk-key-hash:${Buffer.alloc(32).toString("base64url")}`,
      ],
    });
  });
});
