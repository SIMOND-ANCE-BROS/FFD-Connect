/**
 * Expo config plugin: withoutAndroidDocumentScanner
 * =================================================
 *
 * Leaves the ML Kit document scanner out of the Android app.
 *
 * WHY
 *   expo-camera pulls it in by default. The app never scans a document, and
 *   that library brings an activity locked in portrait
 *   (GmsDocumentScanningDelegateActivity), which Google Play reports as a
 *   large-screen restriction (#352).
 *
 * WHAT IT DOES
 *   Sets `expo.camera.document-scanner-enabled=false` in gradle.properties,
 *   the switch read by expo-camera's build.gradle. Its config plugin has an
 *   option for the barcode scanner only. The barcode scanner, which the app
 *   uses, is a separate library and stays.
 *
 *   Before calling `CameraView.scanDocumentAsync`, remove this plugin.
 */

const { withGradleProperties } = require("expo/config-plugins");

const PROPERTY = "expo.camera.document-scanner-enabled";

/** Returns the gradle.properties items with the document scanner turned off. */
function disableDocumentScanner(properties) {
  return [
    ...properties.filter(
      (item) => !(item.type === "property" && item.key === PROPERTY),
    ),
    { type: "property", key: PROPERTY, value: "false" },
  ];
}

const withoutAndroidDocumentScanner = (config) =>
  withGradleProperties(config, (mod) => {
    mod.modResults = disableDocumentScanner(mod.modResults);
    return mod;
  });

module.exports = withoutAndroidDocumentScanner;
module.exports.disableDocumentScanner = disableDocumentScanner;
module.exports.PROPERTY = PROPERTY;
