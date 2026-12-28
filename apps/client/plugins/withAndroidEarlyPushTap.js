/**
 * Expo config plugin: withAndroidEarlyPushTap
 * ===========================================
 *
 * Hands Expo the push tap that reached the Android MainActivity too early.
 *
 * WHY
 *   When Android has killed the app but kept it in the recent apps, a tapped
 *   push restores the activity, then reaches it as a NEW intent. That happens
 *   while expo-updates is still choosing the bundle: until then, Expo's
 *   ReactActivityDelegateWrapper.onNewIntent returns without telling anyone, so
 *   neither Expo nor Firebase hears of the tap, and the app opened on its home
 *   tab instead of the conversation (#1490).
 *
 * WHAT IT DOES
 *   Overrides `onNewIntent`: as long as React Native has not started, the
 *   intent also goes to expo-notifications, which keeps the tap until the
 *   JavaScript reads it (NotificationHandler.ts). It keeps a single one, so a
 *   tap it already had is not doubled. Once React Native runs, Expo hears of
 *   the taps by itself and this does nothing.
 *
 *   THROWS when it finds no place for it, or when the template already
 *   overrides `onNewIntent`: better a failed prebuild than taps lost in silence.
 */

const { withMainActivity } = require("expo/config-plugins");

const MARKER = "// withAndroidEarlyPushTap";
const CLASS_LINE = /^class MainActivity\s*:\s*ReactActivity\(\)\s*\{[ \t]*$/m;

const OVERRIDE = `
  ${MARKER}
  override fun onNewIntent(intent: android.content.Intent) {
    super.onNewIntent(intent)
    val host = (application as com.facebook.react.ReactApplication).reactHost
    if (host?.currentReactContext == null) {
      expo.modules.notifications.service.delegates.ExpoNotificationLifecycleListener()
        .onNewIntent(intent)
    }
  }
`;

/** Returns the Kotlin MainActivity source that forwards an early push tap. */
function forwardEarlyPushTap(source) {
  if (source.includes(MARKER)) return source;
  if (source.includes("fun onNewIntent(")) {
    throw new Error(
      "withAndroidEarlyPushTap: MainActivity.kt already overrides onNewIntent, adapt this plugin.",
    );
  }
  if (!CLASS_LINE.test(source)) {
    throw new Error(
      "withAndroidEarlyPushTap: class MainActivity not found in MainActivity.kt, adapt this plugin to the new template.",
    );
  }
  return source.replace(CLASS_LINE, (line) => `${line}${OVERRIDE}`);
}

function withAndroidEarlyPushTap(config) {
  return withMainActivity(config, (modConfig) => {
    if (modConfig.modResults.language !== "kt") {
      throw new Error(
        `withAndroidEarlyPushTap: unsupported MainActivity language "${modConfig.modResults.language}".`,
      );
    }
    modConfig.modResults.contents = forwardEarlyPushTap(
      modConfig.modResults.contents,
    );
    return modConfig;
  });
}

module.exports = withAndroidEarlyPushTap;
module.exports.forwardEarlyPushTap = forwardEarlyPushTap;
