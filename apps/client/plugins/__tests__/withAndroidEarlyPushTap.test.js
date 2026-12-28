/**
 * @jest-environment node
 * @jest-environment-options {"customExportConditions": ["node", "require"]}
 *
 * Config plugins run in Node during `expo prebuild`: tested under Node's export
 * conditions, not the react-native ones of the jest-expo preset.
 */
const { execFileSync } = require("child_process");
const path = require("path");
const withAndroidEarlyPushTap = require("../withAndroidEarlyPushTap");

const { forwardEarlyPushTap } = withAndroidEarlyPushTap;

/** MainActivity.kt of the installed Expo SDK, where `expo prebuild` starts. */
function installedTemplate() {
  const archive = path.join(
    path.dirname(require.resolve("expo/package.json")),
    "template.tgz",
  );
  const activity = execFileSync("tar", ["-tzf", archive], { encoding: "utf8" })
    .split("\n")
    .find((file) => file.endsWith("/MainActivity.kt"));
  return execFileSync("tar", ["-xzOf", archive, activity], {
    encoding: "utf8",
  });
}

describe("withAndroidEarlyPushTap (#1490)", () => {
  it("forwards the tap in the installed template, only before React Native runs", () => {
    const source = forwardEarlyPushTap(installedTemplate());

    expect(source).toMatch(
      /class MainActivity : ReactActivity\(\) \{\n {2}\/\/ withAndroidEarlyPushTap\n {2}override fun onNewIntent\(/,
    );
    expect(source).toMatch(
      /super\.onNewIntent\(intent\)[\s\S]*currentReactContext == null\) \{\s+expo\.modules\.notifications\S+ExpoNotificationLifecycleListener\(\)\s+\.onNewIntent\(intent\)/,
    );
  });

  it("forgets the push a restored activity was first opened with, before Expo reads it", () => {
    expect(forwardEarlyPushTap(installedTemplate())).toMatch(
      /override fun onCreate\(savedInstanceState: Bundle\?\) \{\s+val fromRecents = \S+FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY\s+if \(savedInstanceState != null \|\| \(intent\.flags and fromRecents\) != 0\) \{\s+intent\.removeExtra\("google\.message_id"\)\s+\}[\s\S]*super\.onCreate\(null\)/,
    );
  });

  it("changes nothing the second time", () => {
    const once = forwardEarlyPushTap(installedTemplate());
    expect(forwardEarlyPushTap(once)).toBe(once);
  });

  it("fails the prebuild rather than losing the taps", () => {
    expect(() => forwardEarlyPushTap("class Other {}")).toThrow(/not found/);
    expect(() =>
      forwardEarlyPushTap(
        "class MainActivity : ReactActivity() {\n  override fun onNewIntent(intent: Intent) {}\n}",
      ),
    ).toThrow(/already overrides/);
    expect(() =>
      forwardEarlyPushTap("class MainActivity : ReactActivity() {\n}"),
    ).toThrow(/onCreate not found/);
  });

  it("runs on the Kotlin MainActivity of the prebuild, and on no other", async () => {
    const run = (language) => {
      const config = withAndroidEarlyPushTap({ name: "app", slug: "app" });
      return config.mods.android.mainActivity({
        ...config,
        modRequest: {},
        modResults: { language, contents: installedTemplate() },
      });
    };
    const { modResults } = await run("kt");
    expect(modResults.contents).toBe(forwardEarlyPushTap(installedTemplate()));
    await expect(run("java")).rejects.toThrow(/unsupported/);
  });
});
