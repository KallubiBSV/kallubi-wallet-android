#!/usr/bin/env node
/**
 * Kallubi Sicherheits-Check (ohne Netzwerk, ohne Abhängigkeiten).
 *   npm run security-check                 → prüfen
 *   npm run security-check -- --update-snapshot → Abhängigkeits-Schnappschuss neu schreiben
 *
 * Prüft:
 *  1. Jede http(s)-Adresse im App-Code steht in security/allowed-domains.txt
 *  2. Kein console.log/warn/error mit Seed/Mnemonic/WIF/Passwort/Private Key
 *  3. Kein Math.random im App-Code (Zufall für Schlüssel muss sicher sein)
 *  4. Kein eval / new Function
 *  5. Abhängigkeiten (package.json + package-lock.json) = security/deps-snapshot.json
 * Exit-Code 1 bei Fund.
 */
const fs = require('fs');
const path = require('path');

const root = path.resolve(__dirname, '..');
const rel = (f) => path.relative(root, f);
const problems = [];
const infos = [];

function walk(dir, out = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const f = path.join(dir, e.name);
    if (e.isDirectory()) walk(f, out);
    else if (/\.(ts|tsx|js|jsx|json)$/.test(e.name)) out.push(f);
  }
  return out;
}
// src/vendor = gemeinsamer Protokollcode (kallubi-sign); er wird per MANIFEST.sha256 auf Byte-Gleichheit geprüft (Abschnitt 9), nicht zeilenweise
const files = walk(path.join(root, 'src')).filter((f) => !f.includes(path.sep + 'vendor' + path.sep));
files.push(path.join(root, 'app.json'));

// 1. URLs
const allow = fs
  .readFileSync(path.join(root, 'security', 'allowed-domains.txt'), 'utf8')
  .split('\n')
  .map((l) => l.replace(/#.*/, '').trim().toLowerCase())
  .filter(Boolean);
function allowed(host) {
  host = host.toLowerCase();
  return allow.some((a) => (a.startsWith('*.') ? host === a.slice(2) || host.endsWith(a.slice(1)) : host === a));
}
const URL_RE = /\bhttps?:\/\/([a-z0-9.-]+)/gi;
for (const f of files) {
  const lines = fs.readFileSync(f, 'utf8').split('\n');
  lines.forEach((line, i) => {
    const t = line.trim();
    const isComment = t.startsWith('//') || t.startsWith('*') || t.startsWith('/*');
    for (const m of line.matchAll(URL_RE)) {
      const host = m[1].replace(/\.$/, '');
      if (allowed(host)) continue;
      const where = `${rel(f)}:${i + 1} ${host}`;
      if (isComment) infos.push(`URL nur in Kommentar (kein Netzwerkzugriff): ${where}`);
      else problems.push(`Nicht erlaubte Internet-Adresse: ${where}`);
    }
    // 2. Secrets in Logs
    if (/console\.(log|warn|error|info|debug)\s*\(/.test(line) && /mnemonic|seed|wif|passw|priv|secret|passphrase/i.test(line)) {
      problems.push(`Log könnte Geheimnis enthalten: ${rel(f)}:${i + 1}: ${t.slice(0, 120)}`);
    }
    // 3. Math.random
    if (/Math\.random\s*\(/.test(line) && !isComment) problems.push(`Math.random im App-Code: ${rel(f)}:${i + 1}`);
    // 4. eval
    if (/\beval\s*\(|new\s+Function\s*\(/.test(line) && !isComment) problems.push(`eval/new Function: ${rel(f)}:${i + 1}`);
  });
}

// 6. r4: keine Schlüssel-Variablen der Tausch-Dienste im App-Code (die liegen NUR im Worker als Secret)
for (const f of files) {
  const txt = fs.readFileSync(f, 'utf8');
  if (/CHANGENOW_API_KEY|EXOLIX_API_KEY|x-changenow-api-key|CLOUDFLARE_(WORKERS|API)_TOKEN/i.test(txt)) problems.push(`Schlüssel-/Token-Name im App-Code: ${rel(f)}`);
  if (/allowBackup\s*[:=]\s*true/.test(txt)) problems.push(`allowBackup=true: ${rel(f)}`);
}
// 7. r4: Plattform-Schutz (allowBackup aus, FLAG_SECURE-Plugin aktiv)
{
  const app = JSON.parse(fs.readFileSync(path.join(root, 'app.json'), 'utf8')).expo;
  if (app.android?.allowBackup !== false) problems.push('app.json: android.allowBackup muss false sein');
  if (!(app.plugins || []).some((p) => String(Array.isArray(p) ? p[0] : p).includes('with-flag-secure'))) problems.push('app.json: Plugin with-flag-secure fehlt');
  if (!(app.plugins || []).some((p) => String(Array.isArray(p) ? p[0] : p).includes('with-touch-guard'))) problems.push('app.json: Plugin with-touch-guard fehlt');
}
// 8. r4: Worker ohne Konsole/Logs und ohne Schlüssel-Weitergabe an Clients
{
  const w = path.join(root, 'worker', 'src');
  for (const f of fs.readdirSync(w)) {
    const txt = fs.readFileSync(path.join(w, f), 'utf8');
    txt.split('\n').forEach((line, i) => { if (/console\.(log|warn|error|info|debug)\s*\(/.test(line) && !line.trim().startsWith('//')) problems.push(`worker/src/${f}:${i + 1}: console im Worker`); });
  }
}

// 9. Offline senden (Beta): gebündelter Protokollcode unverändert, Watch-only ohne Geheimnisse, Mainnet aus, keine Dienstnamen
{
  const crypto = require('crypto');
  const vend = path.join(root, 'src', 'vendor', 'kallubi-offline');
  const lines = fs.readFileSync(path.join(vend, 'MANIFEST.sha256'), 'utf8').trim().split('\n');
  for (const line of lines) {
    const [h, f] = line.trim().split(/\s+/);
    const p = path.join(vend, f);
    if (!fs.existsSync(p) || crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex') !== h) problems.push(`Offline-Protokollcode weicht vom MANIFEST ab: ${f}`);
  }
  const bundle = fs.readFileSync(path.join(vend, 'kallubi-offline.js'), 'utf8');
  if (!/MAINNET_ENABLED\s*=\s*true/.test(bundle) || /MAINNET_ENABLED\s*=\s*false/.test(bundle)) problems.push('MAINNET_ENABLED ist nicht true (Freigabe Kallubi 2.12.2026: Mainnet mit PC-Signer)');
  const offlineFiles = files.filter((f) => /[\\/](features[\\/]offline|services[\\/]offline|app[\\/]offline\.tsx)/.test(f));
  if (offlineFiles.length < 5) problems.push('Offline-Dateien nicht gefunden');
  for (const f of offlineFiles) {
    const txt = fs.readFileSync(f, 'utf8');
    if (/mnemonic|decryptSeed|encryptSeed|passphrase|privFromMnemonic|useWallet\(\)\.session|walletCtx|deriveAddress|PrivateKey/i.test(txt.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, ''))) problems.push(`Offline-Code berührt Seed/Schlüssel-Funktionen: ${rel(f)}`);
    if (/whatsonchain/i.test(txt) && !f.endsWith('network.ts')) problems.push(`Dienstname im Offline-Code: ${rel(f)}`);
    if (/Linking|WebBrowser|Clipboard|expo-sharing|Share\./.test(txt)) problems.push(`Offline-Code nutzt Links/Zwischenablage/Teilen: ${rel(f)}`);
  }
}

// 5. Abhängigkeiten
const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
const lock = JSON.parse(fs.readFileSync(path.join(root, 'package-lock.json'), 'utf8'));
const current = {
  dependencies: pkg.dependencies || {},
  devDependencies: pkg.devDependencies || {},
  lockfile: Object.fromEntries(
    Object.entries(lock.packages || {})
      .filter(([k]) => k)
      .map(([k, v]) => [k.replace(/^.*node_modules\//, '') + (k.split('node_modules/').length > 2 ? ` (in ${k})` : ''), v.version || '?'])
      .sort(([a], [b]) => (a < b ? -1 : 1))
  ),
};
const snapFile = path.join(root, 'security', 'deps-snapshot.json');
if (process.argv.includes('--update-snapshot')) {
  fs.writeFileSync(snapFile, JSON.stringify(current, null, 2) + '\n');
  console.log(`Schnappschuss geschrieben: ${rel(snapFile)} (${Object.keys(current.lockfile).length} Pakete)`);
} else if (!fs.existsSync(snapFile)) {
  problems.push('security/deps-snapshot.json fehlt (einmal mit --update-snapshot erzeugen)');
} else {
  const snap = JSON.parse(fs.readFileSync(snapFile, 'utf8'));
  for (const section of ['dependencies', 'devDependencies', 'lockfile']) {
    const a = snap[section] || {}, b = current[section];
    for (const k of Object.keys(b)) {
      if (!(k in a)) problems.push(`NEUE Abhängigkeit (${section}): ${k}@${b[k]}`);
      else if (a[k] !== b[k]) problems.push(`Geänderte Version (${section}): ${k} ${a[k]} → ${b[k]}`);
    }
    for (const k of Object.keys(a)) if (!(k in b)) infos.push(`Entfernt (${section}): ${k}`);
  }
}

// Keine Anbieternamen in sichtbaren Texten (UI-Strings, Offline-Texte)
{
  const roots = ['src/i18n', 'src/features', 'src/app', 'src/components'];
  const walk = (d) => fs.existsSync(d) ? fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => e.isDirectory() ? walk(path.join(d, e.name)) : /\.(ts|tsx)$/.test(e.name) ? [path.join(d, e.name)] : []) : [];
  for (const r of roots) for (const f of walk(r)) {
    fs.readFileSync(f, 'utf8').split('\n').forEach((line, i) => {
      if (/^\s*(\/\/|\*|\/\*)/.test(line) || /https?:\/\//.test(line)) return;
      if (/whatsonchain|\bWoC\b/.test(line.replace(/\/\/.*$/, ''))) problems.push(`${f}:${i + 1}: Anbietername in sichtbarem Text`);
    });
  }
}

for (const i of infos) console.log('INFO  ' + i);
for (const p of problems) console.log('FEHLER ' + p);
console.log(problems.length ? `\n${problems.length} Problem(e) gefunden.` : `\nOK – keine Probleme (${files.length} Dateien geprüft).`);
process.exit(problems.length ? 1 : 0);
