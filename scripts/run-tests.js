/** Startet alle Unit-Tests in tests/*.test.ts (node:test, ohne Netzwerk). Optional: node scripts/run-tests.js <Namensteil> */
/* Build-Flags (EXPO_PUBLIC_KALLUBI_*) nicht aus der Shell erben: Unit-Tests prüfen die
   Store-Standarde. Ein vorheriger APK-Build darf die Suite nicht umfärben. */
for (const k of Object.keys(process.env)) {
  if (k.startsWith('EXPO_PUBLIC_KALLUBI_')) delete process.env[k];
}
require('./ts-register');
const fs = require('fs');
const path = require('path');
const dir = path.resolve(__dirname, '..', 'tests');
const only = process.argv[2];
for (const f of fs.readdirSync(dir).filter((x) => x.endsWith('.test.ts') && (!only || x.includes(only))).sort()) {
  require(path.join(dir, f));
}
