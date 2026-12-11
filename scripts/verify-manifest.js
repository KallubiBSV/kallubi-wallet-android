/** r4: prüft latest.json + latest.json.sig mit der EIGENEN App-Logik (src/services/update.ts) und dem festgenagelten Schlüssel.
 *  node scripts/verify-manifest.js latest.json latest.json.sig [apk] [installedVersionCode] [pubkeyHex] */
require('./ts-register');
const fs = require('fs');
const U = require('../src/services/update');
const { UPDATE_PUBKEY_HEX } = require('../src/config/update');
(async () => {
  const [mf, sf, apk, inst, pub] = process.argv.slice(2);
  const raw = new Uint8Array(fs.readFileSync(mf));
  const r = await U.checkForUpdate({ fetchManifest: async () => raw, fetchSignature: async () => fs.readFileSync(sf, 'utf8'), installedVersionCode: Number(inst || 0), pubkeyHex: pub || UPDATE_PUBKEY_HEX });
  if (r.status !== 'available') throw new Error('Manifest gültig, aber nicht neuer als installiert');
  if (apk) {
    const fd = fs.openSync(apk, 'r');
    const size = fs.fstatSync(fd).size;
    await U.verifyDownloadedApk(r.manifest, size, async (p, l) => { const b = Buffer.alloc(l); fs.readSync(fd, b, 0, l, p); return new Uint8Array(b); });
    fs.closeSync(fd);
  }
  console.log('OK: Signatur gültig, Felder gültig' + (apk ? ', APK-Größe + SHA-256 stimmen' : '') + `, versionCode ${r.manifest.versionCode} (${r.manifest.versionName})`);
})().catch((e) => { console.error('FEHLER:', e.code || e.message); process.exit(1); });
