/**
 * @jest-environment node
 * @jest-environment-options {"customExportConditions": ["node", "require"]}
 *
 * Config plugins run in Node during `expo prebuild`, never in the app bundle.
 */
const fs = require("fs");
const path = require("path");
const {
  disableDocumentScanner,
  PROPERTY,
} = require("../withoutAndroidDocumentScanner");

const other = { type: "property", key: "hermesEnabled", value: "true" };
const off = { type: "property", key: PROPERTY, value: "false" };

describe("withoutAndroidDocumentScanner", () => {
  it("turns the document scanner off and keeps the other properties", () => {
    expect(disableDocumentScanner([other])).toEqual([other, off]);
  });

  it("replaces an earlier value, once, when prebuild runs again", () => {
    const on = { type: "property", key: PROPERTY, value: "true" };
    const once = disableDocumentScanner([on, other]);

    expect(once).toEqual([other, off]);
    expect(disableDocumentScanner(once)).toEqual([other, off]);
  });

  it("uses a property that the installed expo-camera still reads", () => {
    const gradle = fs.readFileSync(
      path.join(
        path.dirname(require.resolve("expo-camera/package.json")),
        "android/build.gradle",
      ),
      "utf8",
    );

    expect(gradle).toContain(`findProperty('${PROPERTY}')`);
  });
});
