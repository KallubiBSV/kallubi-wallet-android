/** Erzeugt DISCLAIMER-download-page.md aus src/config/legal.ts (gleiche Texte wie in der App). */
require('./ts-register');
const fs = require('fs');
const path = require('path');
const { disclaimerMarkdown } = require('../src/config/legal');
const head = `<!-- Text für die Explorer-APK-Download-Seite. NICHT veröffentlicht, NICHT deployt. Keine Rechtsberatung – vor Veröffentlichung juristisch prüfen lassen (z. B. Anbieterkennzeichnung/Impressum). Wird aus src/config/legal.ts erzeugt: node scripts/gen-disclaimer.js -->\n\n# Kallubi Wallet – Hinweise / Notice (Beta)\n\n`;
fs.writeFileSync(path.join(__dirname, '..', 'DISCLAIMER-download-page.md'), head + disclaimerMarkdown() + '\n---\n\n_This notice is not legal advice. / Dieser Hinweis ist keine Rechtsberatung._\n');
console.log('ok');
