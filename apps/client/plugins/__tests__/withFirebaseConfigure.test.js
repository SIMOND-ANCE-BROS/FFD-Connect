/**
 * @jest-environment node
 * @jest-environment-options {"customExportConditions": ["node", "require"]}
 *
 * Config plugins run in Node during `expo prebuild`, never in the app bundle,
 * so they are tested under Node's export conditions, not the react-native ones
 * of the jest-expo preset.
 */
const { execFileSync } = require("child_process");
const path = require("path");
const withFirebaseConfigure = require("../withFirebaseConfigure");

const { addFirebaseConfigure } = withFirebaseConfigure;

/**
 * AppDelegate.swift of the INSTALLED Expo SDK — the file `expo prebuild` starts
 * from. An SDK upgrade that moves the insertion point fails here, not on the
 * testers' phones.
 */
function installedTemplate() {
  const archive = path.join(
    path.dirname(require.resolve("expo/package.json")),
    "template.tgz",
  );
  const files = execFileSync("tar", ["-tzf", archive], { encoding: "utf8" });
  const appDelegate = files
    .split("\n")
    .find((file) => file.endsWith("/AppDelegate.swift"));
  return execFileSync("tar", ["-xzOf", archive, appDelegate], {
    encoding: "utf8",
  });
}

const count = (source, text) => source.split(text).length - 1;

describe("withFirebaseConfigure", () => {
  it("configures Firebase in the AppDelegate of the installed Expo SDK, before the launch returns", () => {
    const result = addFirebaseConfigure(installedTemplate());

    expect(count(result, "import FirebaseCore")).toBe(1);
    expect(count(result, "FirebaseApp.configure()")).toBe(1);
    expect(result).toMatch(
      /FirebaseApp\.configure\(\)\n\s*return super\.application\(application, didFinishLaunchingWithOptions: launchOptions\)/,
    );
  });

  it("changes nothing when Firebase is already configured", () => {
    const once = addFirebaseConfigure(installedTemplate());

    expect(addFirebaseConfigure(once)).toBe(once);
  });

  it("fails the prebuild when there is no place for the call", () => {
    expect(() =>
      addFirebaseConfigure("import Expo\nclass AppDelegate {}\n"),
    ).toThrow("no place found for FirebaseApp.configure()");
  });

  it("fails the prebuild when FirebaseCore cannot be imported", () => {
    expect(() => addFirebaseConfigure("class AppDelegate {}\n")).toThrow(
      "cannot import FirebaseCore",
    );
  });

  describe("as the prebuild runs it", () => {
    const runMod = (modResults) =>
      withFirebaseConfigure({ name: "app", slug: "app" }).mods.ios.appDelegate({
        modRequest: {},
        modResults,
      });

    it("rewrites the AppDelegate", async () => {
      const { modResults } = await runMod({
        language: "swift",
        contents: installedTemplate(),
      });

      expect(count(modResults.contents, "FirebaseApp.configure()")).toBe(1);
    });

    it("refuses an AppDelegate that is not in Swift", async () => {
      await expect(
        runMod({ language: "objcpp", contents: "" }),
      ).rejects.toThrow('unsupported AppDelegate language "objcpp"');
    });
  });
});
