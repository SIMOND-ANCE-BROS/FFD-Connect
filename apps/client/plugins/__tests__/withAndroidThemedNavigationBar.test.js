/**
 * @jest-environment node
 * @jest-environment-options {"customExportConditions": ["node", "require"]}
 *
 * Config plugins run in Node during `expo prebuild`: tested under Node's export
 * conditions, not the react-native ones of the jest-expo preset.
 */
const { execFileSync } = require("child_process");
const path = require("path");
const { forwardEarlyPushTap } = require("../withAndroidEarlyPushTap");
const withAndroidThemedNavigationBar = require("../withAndroidThemedNavigationBar");

const { themeNavigationBar } = withAndroidThemedNavigationBar;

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

describe("withAndroidThemedNavigationBar (#1509)", () => {
  it("chooses the bar again at each change of theme, from Android 10", () => {
    expect(themeNavigationBar(installedTemplate())).toMatch(
      /class MainActivity : ReactActivity\(\) \{\n[\s\S]*override fun onConfigurationChanged\([\s\S]*super\.onConfigurationChanged\(newConfig\)\s+if \(\S+SDK_INT < \S+\.Q\) return[\s\S]*isAppearanceLightNavigationBars = night != \S+UI_MODE_NIGHT_YES/,
    );
  });

  it("lives with the push tap plugin, in either order", () => {
    for (const source of [
      themeNavigationBar(forwardEarlyPushTap(installedTemplate())),
      forwardEarlyPushTap(themeNavigationBar(installedTemplate())),
    ]) {
      expect(source).toContain("fun onNewIntent(");
      expect(source).toContain("fun onConfigurationChanged(");
    }
  });

  it("changes nothing the second time", () => {
    const once = themeNavigationBar(installedTemplate());
    expect(themeNavigationBar(once)).toBe(once);
  });

  it("fails the prebuild when it has no place", () => {
    expect(() => themeNavigationBar("class Other {}")).toThrow(/not found/);
    expect(() =>
      themeNavigationBar("override fun onConfigurationChanged(c: C) {}"),
    ).toThrow(/already overrides/);
  });

  it("runs on the Kotlin MainActivity of the prebuild, and on no other", async () => {
    const run = (language) => {
      const config = withAndroidThemedNavigationBar({
        name: "app",
        slug: "app",
      });
      return config.mods.android.mainActivity({
        ...config,
        modRequest: {},
        modResults: { language, contents: installedTemplate() },
      });
    };
    const { modResults } = await run("kt");
    expect(modResults.contents).toBe(themeNavigationBar(installedTemplate()));
    await expect(run("java")).rejects.toThrow(/unsupported/);
  });
});
