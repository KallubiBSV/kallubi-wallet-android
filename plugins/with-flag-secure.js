/**
 * r2: Expo-Config-Plugin – setzt FLAG_SECURE in MainActivity (Android).
 * Damit bleibt die Einstellung auch nach `expo prebuild --clean` erhalten.
 * Wirkung: keine Screenshots/Bildschirmaufnahmen, App-Vorschau im Task-Switcher ist schwarz.
 */
const { withMainActivity } = require('expo/config-plugins');

const TAG = 'kallubi-flag-secure';
const LINE = 'window.setFlags(WindowManager.LayoutParams.FLAG_SECURE, WindowManager.LayoutParams.FLAG_SECURE)';

function addFlagSecure(src) {
  if (src.includes(TAG)) return src;
  let out = src;
  if (!out.includes('import android.view.WindowManager')) {
    out = out.replace(/(import android\.os\.Bundle\s*\n)/, '$1import android.view.WindowManager\n');
  }
  out = out.replace(
    /(super\.onCreate\([^)]*\)\s*\n)/,
    `$1    // @generated begin ${TAG}\n    ${LINE}\n    // @generated end ${TAG}\n`
  );
  if (!out.includes(TAG)) throw new Error('with-flag-secure: super.onCreate() in MainActivity nicht gefunden');
  return out;
}

module.exports = function withFlagSecure(config) {
  // NUR für Emulator-Screenshots (Store-Bilder): KALLUBI_SHOT_BUILD=1 beim prebuild lässt FLAG_SECURE weg.
  // Release-APK/AAB werden NIE so gebaut (scripts/verify-release.sh prüft das).
  if (process.env.KALLUBI_SHOT_BUILD === '1') return config;
  return withMainActivity(config, (cfg) => {
    if (cfg.modResults.language !== 'kt') throw new Error('with-flag-secure: nur Kotlin-MainActivity wird unterstützt');
    cfg.modResults.contents = addFlagSecure(cfg.modResults.contents);
    return cfg;
  });
};
module.exports.addFlagSecure = addFlagSecure;
