import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createMnemonic, deriveAddress, validateMnemonic, DEFAULT_PATH } from '../src/services/wallet';
import { DESKTOP_DIRS } from './_desktop';

const ABANDON = 'abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about';

test('Fix 1: bekannte Testvektoren (BIP44 + Kallubi-Modus)', () => {
  assert.equal(deriveAddress(ABANDON, "m/44'/0'/0'/0/0"), '1LqBGSKuX5yYUonjxT5qGfpUsXKYYWeabA');
  assert.equal(deriveAddress(ABANDON, 'kallubi'), '189MEqJABnQTih5L5vdk2pKGmvALBdvgp6');
});

test('Fix 18: neue Seeds sind gültig, 12/24 Wörter, nie gleich', () => {
  const a = createMnemonic(12), b = createMnemonic(12), c = createMnemonic(24);
  assert.equal(a.split(' ').length, 12);
  assert.equal(c.split(' ').length, 24);
  assert.ok(validateMnemonic(a) && validateMnemonic(c));
  assert.notEqual(a, b);
});

// r2: Pfad zum Desktop-Code – zuerst KALLUBI_DESKTOP (Ordner), dann Nachbarordner (siehe tests/_desktop.ts)
const DESKTOP_CANDIDATES = DESKTOP_DIRS.map((d) => path.join(d, 'wallet-derive.cjs'));
function loadDesktop(): any {
  for (const p of DESKTOP_CANDIDATES) {
    if (!fs.existsSync(p)) continue;
    try {
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      return require(p);
    } catch {
      /* nächster Kandidat */
    }
  }
  return null;
}
const D = loadDesktop();
test('Fix 1: gleiche Adressen wie die Desktop-Wallet', { skip: !D && 'Desktop-Code nicht vorhanden' }, () => {
  const seeds = [ABANDON, createMnemonic(12), createMnemonic(24)];
  for (const s of seeds)
    for (const pp of ['', 'TREZOR'])
      for (const p of [DEFAULT_PATH, 'kallubi', "m/44'/0'/0'/1/5"]) {
        assert.equal(deriveAddress(s, p, pp), D.deriveBip32(s, pp, p, 'main').address, `${p} ${pp}`);
      }
});
