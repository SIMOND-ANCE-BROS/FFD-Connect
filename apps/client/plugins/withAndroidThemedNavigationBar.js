/**
 * Expo config plugin: withAndroidThemedNavigationBar
 * ==================================================
 *
 * Keeps the Android navigation bar in the theme of the app.
 *
 * WHY
 *   React Native chooses light or dark for that bar once, when the activity
 *   starts. The app sets its own theme later (ThemeContext, from the saved
 *   setting), which reaches the activity as a change of `uiMode`: the bar kept
 *   its first colour, white under a dark app on a light phone (#1509).
 *
 * WHAT IT DOES
 *   Overrides `onConfigurationChanged` in MainActivity to make that choice
 *   again. The status bar is not concerned: each screen sets its own. Before
 *   Android 10 nothing changes: the bar has a fixed colour there, that the
 *   icons must keep matching.
 *
 *   THROWS when it finds no place for it, or when the template already
 *   overrides `onConfigurationChanged`.
 */

const { withMainActivity } = require("expo/config-plugins");

const MARKER = "// withAndroidThemedNavigationBar";
const CLASS_LINE = /^class MainActivity\s*:\s*ReactActivity\(\)\s*\{[ \t]*$/m;

const OVERRIDE = `
  ${MARKER}
  override fun onConfigurationChanged(newConfig: android.content.res.Configuration) {
    super.onConfigurationChanged(newConfig)
    if (android.os.Build.VERSION.SDK_INT < android.os.Build.VERSION_CODES.Q) return
    val night = newConfig.uiMode and android.content.res.Configuration.UI_MODE_NIGHT_MASK
    androidx.core.view.WindowInsetsControllerCompat(window, window.decorView)
      .isAppearanceLightNavigationBars = night != android.content.res.Configuration.UI_MODE_NIGHT_YES
  }
`;

/** Returns the Kotlin MainActivity source whose navigation bar follows the theme. */
function themeNavigationBar(source) {
  if (source.includes(MARKER)) return source;
  if (/fun onConfigurationChanged\(/.test(source)) {
    throw new Error(
      "withAndroidThemedNavigationBar: MainActivity.kt already overrides onConfigurationChanged, merge the two by hand.",
    );
  }
  if (!CLASS_LINE.test(source)) {
    throw new Error(
      "withAndroidThemedNavigationBar: MainActivity class not found, adapt this plugin to the new template.",
    );
  }
  return source.replace(CLASS_LINE, (line) => `${line}${OVERRIDE}`);
}

const withAndroidThemedNavigationBar = (config) =>
  withMainActivity(config, (mod) => {
    if (mod.modResults.language !== "kt") {
      throw new Error(
        `withAndroidThemedNavigationBar: unsupported MainActivity language "${mod.modResults.language}".`,
      );
    }
    mod.modResults.contents = themeNavigationBar(mod.modResults.contents);
    return mod;
  });

module.exports = withAndroidThemedNavigationBar;
module.exports.themeNavigationBar = themeNavigationBar;
