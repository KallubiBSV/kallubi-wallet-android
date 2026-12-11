/**
 * r3 – Release-Konfiguration (bleibt nach `expo prebuild --clean` erhalten):
 *  1) Release-Signatur aus einer Properties-Datei AUSSERHALB des Repos
 *     (KALLUBI_KEYSTORE_PROPERTIES; ohne Variable: kallubi-secrets/android-upload/keystore.properties drei Ebenen
 *      über dem Ordner android/, also außerhalb des Repos). Fehlt die Datei, wird die Release-APK UNSIGNIERT gebaut
 *     (niemals still mit dem Debug-Schlüssel signiert).
 *  2) Dev-Netzwerk-Inspektor aus, nur arm64 / Architekturen per -PreactNativeArchitectures wählbar.
 *  3) R8/Minify per Gradle-Property android.enableMinifyInReleaseBuilds schaltbar (Standard: aus, siehe NACHT-BERICHT).
 */
const fs = require('fs');
const path = require('path');
const { withAppBuildGradle, withGradleProperties, withAndroidManifest, withDangerousMod } = require('expo/config-plugins');

/** r10 (Sicherheitsrunde 5): Netzwerk-Sicherheitskonfiguration + Backup-Regeln als eigene Ressourcen (bleiben nach `prebuild --clean`). */
const NETWORK_SECURITY_XML = `<?xml version="1.0" encoding="utf-8"?>
<!-- Kallubi: nur verschlüsselte Verbindungen, nur System-Zertifikate (keine vom Nutzer/Fremdprogramm nachinstallierten CAs → kein Mitlesen/Verfälschen von Saldo, Swap-Adressen, Update-Info per eigener CA) -->
<network-security-config>
    <base-config cleartextTrafficPermitted="false">
        <trust-anchors>
            <certificates src="system" />
        </trust-anchors>
    </base-config>
</network-security-config>
`;
const BACKUP_NONE_XML = `<?xml version="1.0" encoding="utf-8"?>
<!-- Kallubi: nichts wird gesichert (Wallet-Daten bleiben im Android-Keystore-gestützten Speicher auf diesem Gerät) -->
<full-backup-content>
    <exclude domain="root" />
    <exclude domain="file" />
    <exclude domain="database" />
    <exclude domain="sharedpref" />
    <exclude domain="external" />
</full-backup-content>
`;
const EXTRACTION_NONE_XML = `<?xml version="1.0" encoding="utf-8"?>
<data-extraction-rules>
    <cloud-backup>
        <exclude domain="root" />
        <exclude domain="file" />
        <exclude domain="database" />
        <exclude domain="sharedpref" />
        <exclude domain="external" />
    </cloud-backup>
    <device-transfer>
        <exclude domain="root" />
        <exclude domain="file" />
        <exclude domain="database" />
        <exclude domain="sharedpref" />
        <exclude domain="external" />
    </device-transfer>
</data-extraction-rules>
`;

const TAG = 'kallubi-release-signing';
const SIGNING_BLOCK = `
    // @generated begin ${TAG}
    signingConfigs {
        debug {
            storeFile file('debug.keystore')
            storePassword 'android'
            keyAlias 'androiddebugkey'
            keyPassword 'android'
        }
        release {
            def kpFile = (System.getenv('KALLUBI_KEYSTORE_PROPERTIES') ? new File(System.getenv('KALLUBI_KEYSTORE_PROPERTIES')) : new File(rootProject.projectDir, '../../../kallubi-secrets/android-upload/keystore.properties'))
            if (kpFile.exists()) {
                def kp = new Properties()
                kpFile.withInputStream { kp.load(it) }
                storeFile file(kp['storeFile'])
                storePassword kp['storePassword']
                keyAlias kp['keyAlias']
                keyPassword kp['keyPassword']
            }
        }
    }
    // @generated end ${TAG}
`;

function patchGradle(src) {
  if (src.includes(TAG)) return src;
  // 1) komplette signingConfigs-Sektion ersetzen
  const m = src.match(/\n    signingConfigs \{[\s\S]*?\n    \}\n(?=    buildTypes)/);
  if (!m) throw new Error('with-release-config: signingConfigs-Block nicht gefunden');
  let out = src.replace(m[0], SIGNING_BLOCK);
  // 2) Release-BuildType: Signatur nur, wenn Schlüssel vorhanden
  const before = out;
  out = out.replace(
    /(buildTypes \{[\s\S]*?release \{\n)([\s\S]*?)signingConfig signingConfigs\.(debug|release)\n/,
    (_all, head, mid) => `${head}${mid}if (signingConfigs.release.storeFile != null) { signingConfig signingConfigs.release }\n`
  );
  if (out === before) throw new Error('with-release-config: release signingConfig nicht gefunden');
  // 3) Version aus app.json kommt über Expo – nichts zu tun. Debug-Variante bleibt debug-signiert.
  return out;
}

const PROPS = {
  EX_DEV_CLIENT_NETWORK_INSPECTOR: 'false',
};

/** true = Filter behalten. Entfernt jeden Filter mit VIEW-Aktion + eigenem Schema/BROWSABLE. */
function stripsDeepLink(f) {
  const actions = (f.action ?? []).map((a) => a.$?.['android:name']);
  const cats = (f.category ?? []).map((c) => c.$?.['android:name']);
  const isView = actions.includes('android.intent.action.VIEW');
  return !(isView && (cats.includes('android.intent.category.BROWSABLE') || (f.data ?? []).length > 0));
}

module.exports = function withReleaseConfig(config) {
  config = withAppBuildGradle(config, (cfg) => {
    cfg.modResults.contents = patchGradle(cfg.modResults.contents);
    return cfg;
  });
  // expo-updates ist nicht installiert (keine Over-the-Air-Updates, nichts wird nachgeladen) –
  // Expo schreibt trotzdem Reste in die Manifest-Datei; hier entfernen.
  config = withAndroidManifest(config, (cfg) => {
    const manifest = cfg.modResults.manifest;
    // Kamera ist nur fürs QR-Scannen nötig → nicht als Pflicht-Ausstattung melden (sonst können
    // Handys ohne Kamera / alte Zweit-Handys die App im Play Store nicht installieren).
    manifest.$ = manifest.$ || {};
    manifest.$['xmlns:tools'] = manifest.$['xmlns:tools'] || 'http://schemas.android.com/tools';
    manifest['uses-feature'] = (manifest['uses-feature'] || []).filter((f) => !/^android\.hardware\.camera(\.autofocus)?$/.test(f.$?.['android:name'] ?? ''));
    for (const name of ['android.hardware.camera', 'android.hardware.camera.autofocus']) {
      manifest['uses-feature'].push({ $: { 'android:name': name, 'android:required': 'false', 'tools:node': 'replace' } });
    }
    const app = manifest.application?.[0];
    if (app) {
      app.$['android:networkSecurityConfig'] = '@xml/kallubi_network_security';
      app.$['android:fullBackupContent'] = '@xml/kallubi_backup_none';
      app.$['android:dataExtractionRules'] = '@xml/kallubi_data_extraction_none';
      app.$['android:allowBackup'] = 'false';
      app.$['android:usesCleartextTraffic'] = 'false';
    }
    // r4 (Runde 3): KEIN Deep-Link-Eingang. Die App nimmt nichts aus Links an; ein „BROWSABLE“-Filter ließe jede Webseite/App
    // die Wallet gezielt auf Unterseiten (Senden, Sicherung …) starten. Nur der normale Start (MAIN/LAUNCHER) bleibt.
    for (const act of app?.activity ?? []) {
      if (Array.isArray(act['intent-filter'])) act['intent-filter'] = act['intent-filter'].filter(stripsDeepLink);
    }
    if (app && Array.isArray(app['meta-data'])) {
      app['meta-data'] = app['meta-data'].filter((m) => !String(m.$?.['android:name'] ?? '').startsWith('expo.modules.updates.'));
    }
    return cfg;
  });
  config = withDangerousMod(config, ['android', (cfg) => {
    const dir = path.join(cfg.modRequest.platformProjectRoot, 'app', 'src', 'main', 'res', 'xml');
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'kallubi_network_security.xml'), NETWORK_SECURITY_XML);
    fs.writeFileSync(path.join(dir, 'kallubi_backup_none.xml'), BACKUP_NONE_XML);
    fs.writeFileSync(path.join(dir, 'kallubi_data_extraction_none.xml'), EXTRACTION_NONE_XML);
    return cfg;
  }]);
  config = withGradleProperties(config, (cfg) => {
    const items = cfg.modResults;
    for (const [k, v] of Object.entries(PROPS)) {
      const hit = items.find((i) => i.type === 'property' && i.key === k);
      if (hit) hit.value = v;
      else items.push({ type: 'property', key: k, value: v });
    }
    return cfg;
  });
  return config;
};
module.exports.patchGradle = patchGradle;
module.exports.NETWORK_SECURITY_XML = NETWORK_SECURITY_XML;
module.exports.BACKUP_NONE_XML = BACKUP_NONE_XML;
module.exports.EXTRACTION_NONE_XML = EXTRACTION_NONE_XML;
module.exports.stripsDeepLink = stripsDeepLink;
