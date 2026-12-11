/**
 * Erzeugt tests/vectors/desktop-1.0.3.json aus dem ORIGINAL-Code der Desktop-Wallet 1.0.3
 * (wallet-derive.cjs). Einziger Seed: der offizielle BIP39-Testvektor „abandon … about“, dafür mit mehreren
 * Passphrasen (13. Wort), damit es weiterhin sechs unabhängige Wallets gibt.
 * Aufruf (ohne node_modules im Desktop-Ordner über NODE_PATH):
 *   NODE_PATH=<node_modules mit @bsv/sdk>:$PWD/node_modules node scripts/gen-desktop-vectors.cjs <Ordner mit Desktop 1.0.3>
 */
const path = require('path');
const fs = require('fs');
const dir = process.argv[2];
if (!dir) { console.error('Aufruf: node scripts/gen-desktop-vectors.cjs <Ordner mit Desktop 1.0.3>'); process.exit(2); }
const D = require(path.join(dir, 'wallet-derive.cjs'));
const pkg = JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8'));
const seeds = ['abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about'];
const passphrases = ['', 'TREZOR', 'treasure', 'Passphrase-13', 'ÄÖÜ äöü ß', '12345678'];
const bases = ["m/44'/0'/0'", "m/44'/236'/0'", "m/44'/145'/0'", "m/0'", "m/44'/0/0"];
const out = { source: 'desktop wallet ' + pkg.version + ' wallet-derive.cjs', scanPaths: D.listScanPaths(), cases: [] };
for (const m of seeds) for (const pp of passphrases) {
  const rows = [];
  for (const p of D.listScanPaths()) { const r = D.derive(m, pp, 'main', p === 'kallubi' ? 'kallubi' : 'bip44', p); rows.push({ path: p, main: r.address, test: D.derive(m, pp, 'test', p === 'kallubi' ? 'kallubi' : 'bip44', p).address }); }
  for (const b of bases) for (const c of [0, 1]) for (const i of [0, 1, 7, 19, 20, 199, 200]) {
    const p = b + '/' + c + '/' + i; rows.push({ path: p, main: D.deriveBip32(m, pp, p, 'main').address, test: D.deriveBip32(m, pp, p, 'test').address });
  }
  out.cases.push({ mnemonic: m, passphrase: pp, rows });
}
fs.writeFileSync(path.join(__dirname, '..', 'tests', 'vectors', 'desktop-1.0.3.json'), JSON.stringify(out, null, 1));
console.log('rows', out.cases.reduce((a, c) => a + c.rows.length, 0), out.source);
