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
 *   Also forgets a tap already read. An activity restored by Android, or
 *   reopened from the recent apps, comes back with the intent that first
 *   created it: started once by a push, the app opened that push again. At
 *   `onCreate`, a restored activity drops the Firebase message id, without
 *   which Expo sees no push in the intent. A new tap reaches it through
 *   `onNewIntent` and is not concerned.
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

const ON_CREATE_LINE =
  /^[ \t]*override fun onCreate\(savedInstanceState: Bundle\?\)\s*\{[ \t]*$/m;

const FORGET_READ_TAP = `
    val fromRecents = android.content.Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY
    if (savedInstanceState != null || (intent.flags and fromRecents) != 0) {
      intent.removeExtra("google.message_id")
    }`;

/**
 * Returns the Kotlin MainActivity source that forwards an early push tap and
 * forgets the one it was restored with.
 */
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
  if (!ON_CREATE_LINE.test(source)) {
    throw new Error(
      "withAndroidEarlyPushTap: onCreate not found in MainActivity.kt, adapt this plugin to the new template.",
    );
  }
  return source
    .replace(ON_CREATE_LINE, (line) => `${line}${FORGET_READ_TAP}`)
    .replace(CLASS_LINE, (line) => `${line}${OVERRIDE}`);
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
