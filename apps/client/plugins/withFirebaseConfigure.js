/**
 * Expo config plugin: withFirebaseConfigure
 * =========================================
 *
 * Guarantees that the iOS AppDelegate calls `FirebaseApp.configure()`.
 *
 * WHY
 *   @react-native-firebase/app inserts that call above
 *   `factory.startReactNative(`. Since Expo SDK 58 the AppDelegate template no
 *   longer contains this line (React Native is started by SceneDelegate), so
 *   the library only prints "Unable to determine correct Firebase insertion
 *   point" and goes on: the build succeeds, and every call to messaging()
 *   throws "No Firebase App '[DEFAULT]' has been created". Beta iPhone build 33
 *   shipped that way, without any push notification.
 *
 * WHAT IT DOES
 *   Inserts the import and the call right before
 *   `return super.application(application, didFinishLaunchingWithOptions:`,
 *   the line present in both templates. Does nothing when the call is already
 *   there. When it finds no place for it, it THROWS: a failed prebuild is
 *   better than a distributed app that silently receives nothing.
 *
 *   Can be removed once @react-native-firebase/app handles this template
 *   itself (27.x does).
 */

const { withAppDelegate } = require("expo/config-plugins");

const CONFIGURE_CALL = "FirebaseApp.configure()";
const FIREBASE_IMPORT = "import FirebaseCore";

const EXPO_IMPORT_LINE = /^(?:internal |public )?import Expo[ \t]*$/m;
const LAUNCH_RETURN_LINE =
  /^([ \t]*)return super\.application\(\s*application,\s*didFinishLaunchingWithOptions:\s*launchOptions\s*\)/m;

/** Returns the Swift AppDelegate source with Firebase configured at launch. */
function addFirebaseConfigure(source) {
  let contents = source;

  if (!contents.includes(FIREBASE_IMPORT)) {
    if (!EXPO_IMPORT_LINE.test(contents)) {
      throw new Error(
        "withFirebaseConfigure: `import Expo` not found in AppDelegate.swift, cannot import FirebaseCore.",
      );
    }
    contents = contents.replace(
      EXPO_IMPORT_LINE,
      (line) => `${line}\n${FIREBASE_IMPORT}`,
    );
  }

  if (!contents.includes(CONFIGURE_CALL)) {
    if (!LAUNCH_RETURN_LINE.test(contents)) {
      throw new Error(
        "withFirebaseConfigure: no place found for FirebaseApp.configure() in AppDelegate.swift. " +
          "Without it the iOS app receives no push notification: adapt this plugin to the new template.",
      );
    }
    contents = contents.replace(
      LAUNCH_RETURN_LINE,
      (line, indent) => `${indent}${CONFIGURE_CALL}\n${line}`,
    );
  }

  return contents;
}

function withFirebaseConfigure(config) {
  return withAppDelegate(config, (modConfig) => {
    if (modConfig.modResults.language !== "swift") {
      throw new Error(
        `withFirebaseConfigure: unsupported AppDelegate language "${modConfig.modResults.language}".`,
      );
    }
    modConfig.modResults.contents = addFirebaseConfigure(
      modConfig.modResults.contents,
    );
    return modConfig;
  });
}

module.exports = withFirebaseConfigure;
module.exports.addFirebaseConfigure = addFirebaseConfigure;
