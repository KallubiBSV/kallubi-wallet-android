/**
 * r10b: Expo-Config-Plugin – Tippschutz (filterTouchesWhenObscured / verdeckte Touches)
 * in MainActivity + natives Modul, bleibt nach `expo prebuild --clean` erhalten.
 * Wirkung nur, wenn JS den Wächter auf Senden-/Passwort-/PIN-Bildschirmen einschaltet.
 */
const fs = require('fs');
const path = require('path');
const { withMainActivity, withMainApplication, withDangerousMod } = require('expo/config-plugins');

const TAG = 'kallubi-touch-guard';

const TOUCH_GUARD_KT = `package de.kallubi.wallet

import android.os.Build
import android.view.MotionEvent
import java.util.concurrent.atomic.AtomicInteger

/**
 * r10b: Tippschutz gegen unsichtbare Overlays (Tapjacking).
 * Nur aktiv, solange die JS-Seite (Senden / Passwort / PIN) den Wächter gehalten hat.
 */
object TouchGuard {
    // Marker-String, damit verify-release die Anwesenheit im DEX prüfen kann.
    const val TAG: String = "KallubiTouchGuard"

    private val refs = AtomicInteger(0)

    fun acquire() {
        refs.incrementAndGet()
    }

    fun release() {
        refs.updateAndGet { n -> if (n > 0) n - 1 else 0 }
    }

    fun isEnabled(): Boolean = refs.get() > 0

    fun shouldBlock(event: MotionEvent): Boolean {
        if (!isEnabled()) return false
        val obscured = event.flags and MotionEvent.FLAG_WINDOW_IS_OBSCURED != 0
        val partial = Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q &&
            event.flags and MotionEvent.FLAG_WINDOW_IS_PARTIALLY_OBSCURED != 0
        return obscured || partial
    }

    // UI-Fix 2.12.: Ein verworfener Tipp war bisher unsichtbar („Knopf ist tot“). Jetzt kurzer Hinweis
    // (höchstens alle 4 s), damit klar ist: ein anderes Fenster liegt über der App. Schutz bleibt unverändert.
    @Volatile private var lastHint = 0L

    fun hintBlocked(act: android.app.Activity, event: MotionEvent) {
        if (event.actionMasked != MotionEvent.ACTION_DOWN) return
        val now = android.os.SystemClock.uptimeMillis()
        if (now - lastHint < 4000) return
        lastHint = now
        android.util.Log.w(TAG, "touch blocked: window obscured by another app overlay")
        val de = java.util.Locale.getDefault().language == "de"
        val msg = if (de) "Kallubi: Tippen blockiert (Schutz). Ein anderes Fenster liegt über der App, z. B. Bildschirmaufnahme, Chat-Blase oder Filter. Bitte schließen und nochmal tippen."
                  else "Kallubi: tap blocked (protection). Another window is on top of the app, e.g. screen recording, chat bubble or filter. Please close it and tap again."
        android.widget.Toast.makeText(act.applicationContext, msg, android.widget.Toast.LENGTH_LONG).show()
    }
}
`;

const MODULE_KT = `package de.kallubi.wallet

import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod

class TouchGuardModule(reactContext: ReactApplicationContext) : ReactContextBaseJavaModule(reactContext) {
    override fun getName(): String = TouchGuard.TAG

    @ReactMethod
    fun acquire() {
        TouchGuard.acquire()
        applyDecorFilter(true)
    }

    @ReactMethod
    fun release() {
        TouchGuard.release()
        applyDecorFilter(TouchGuard.isEnabled())
    }

    private fun applyDecorFilter(on: Boolean) {
        val act = reactApplicationContext.currentActivity ?: return
        act.runOnUiThread {
            act.window?.decorView?.filterTouchesWhenObscured = on
        }
    }
}
`;

const PACKAGE_KT = `package de.kallubi.wallet

import com.facebook.react.ReactPackage
import com.facebook.react.bridge.NativeModule
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.uimanager.ViewManager

class TouchGuardPackage : ReactPackage {
    override fun createNativeModules(reactContext: ReactApplicationContext): List<NativeModule> {
        return listOf(TouchGuardModule(reactContext))
    }

    override fun createViewManagers(reactContext: ReactApplicationContext): List<ViewManager<*, *>> {
        return emptyList()
    }
}
`;

function patchMainActivity(src) {
  if (src.includes(TAG) && src.includes('TouchGuard.shouldBlock')) return src;
  let out = src;
  if (!out.includes('import android.view.MotionEvent')) {
    out = out.replace(/(import android\.view\.WindowManager\s*\n)/, 'import android.view.MotionEvent\n$1');
    if (!out.includes('import android.view.MotionEvent')) {
      out = out.replace(/(import android\.os\.Bundle\s*\n)/, '$1import android.view.MotionEvent\n');
    }
  }
  if (!out.includes('dispatchTouchEvent')) {
    const block = `
  /**
   * r10b: Tippschutz – verdeckte Touches (Overlay) nur verwerfen, wenn der Wächter
   * auf Senden-/Passwort-/PIN-Bildschirmen aktiv ist.
   */
  override fun dispatchTouchEvent(event: MotionEvent): Boolean {
    // @generated begin ${TAG}
    if (TouchGuard.shouldBlock(event)) { TouchGuard.hintBlocked(this, event); return true }
    // @generated end ${TAG}
    return super.dispatchTouchEvent(event)
  }

`;
    if (out.includes('override fun getMainComponentName()')) {
      out = out.replace('override fun getMainComponentName()', block + '  override fun getMainComponentName()');
    } else {
      throw new Error('with-touch-guard: getMainComponentName() in MainActivity nicht gefunden');
    }
  }
  return out;
}

function patchMainApplication(src) {
  if (src.includes('TouchGuardPackage()')) return src;
  if (src.includes('add(MyReactNativePackage())')) {
    return src.replace(
      '// add(MyReactNativePackage())',
      `// add(MyReactNativePackage())
          // @generated begin ${TAG}
          add(TouchGuardPackage())
          // @generated end ${TAG}`
    );
  }
  throw new Error('with-touch-guard: PackageList-Stelle in MainApplication nicht gefunden');
}

function writeKotlin(projectRoot) {
  const dir = path.join(projectRoot, 'android/app/src/main/java/de/kallubi/wallet');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'TouchGuard.kt'), TOUCH_GUARD_KT);
  fs.writeFileSync(path.join(dir, 'TouchGuardModule.kt'), MODULE_KT);
  fs.writeFileSync(path.join(dir, 'TouchGuardPackage.kt'), PACKAGE_KT);
}

function withTouchGuard(config) {
  config = withDangerousMod(config, ['android', (cfg) => {
    writeKotlin(cfg.modRequest.projectRoot);
    return cfg;
  }]);
  config = withMainActivity(config, (cfg) => {
    if (cfg.modResults.language !== 'kt') throw new Error('with-touch-guard: nur Kotlin-MainActivity wird unterstützt');
    cfg.modResults.contents = patchMainActivity(cfg.modResults.contents);
    return cfg;
  });
  config = withMainApplication(config, (cfg) => {
    cfg.modResults.contents = patchMainApplication(cfg.modResults.contents);
    return cfg;
  });
  return config;
}

module.exports = withTouchGuard;
module.exports.patchMainActivity = patchMainActivity;
module.exports.patchMainApplication = patchMainApplication;
module.exports.writeKotlin = writeKotlin;
