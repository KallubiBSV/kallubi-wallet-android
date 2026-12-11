/** Launch-Fix 8.12.2026 – Befunde A, B, C (Regressionstests). */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import { P2PKH, PrivateKey, Transaction, UnlockingScript } from '@bsv/sdk';
import { verifyBuiltTx, verifySignedInputs } from '../src/services/send';
import { verifyChangeOutput } from '../src/services/hdChange';
import { assertTxShape } from '../src/services/txShape';
import { bsvToSats } from '../src/services/bsvAmount';
import { COINS, buildCreate, checkAddress, checkAmount, needsMemo, normCoin, swapAmountDecimals } from '../src/services/swap';
import { desktopFile } from './_desktop';

async function fixture(sats = 10_000) {
  const key = PrivateKey.fromRandom(); // nur im Speicher
  const addr = key.toPublicKey().toAddress('mainnet');
  const src = new Transaction();
  src.addInput({ sourceTXID: '00'.repeat(32), sourceOutputIndex: 0, unlockingScript: new UnlockingScript(), sequence: 0xffffffff });
  src.addOutput({ satoshis: sats, lockingScript: new P2PKH().lock(addr) });
  const tx = new Transaction();
  tx.addInput({ sourceTransaction: src, sourceOutputIndex: 0, unlockingScriptTemplate: new P2PKH().unlock(key), sequence: 0xffffffff });
  tx.addOutput({ satoshis: sats - 100, lockingScript: new P2PKH().lock(addr) });
  await tx.sign();
  const lock = new P2PKH().lock(addr).toHex();
  return { raw: tx.toHex(), lock, sats, srcId: src.id('hex') as string, addr };
}

test('Befund A: eigene fertige Transaktion – angehängte oder abgeschnittene Bytes werden abgelehnt (verifyBuiltTx, verifySignedInputs, verifyChangeOutput)', async () => {
  const f = await fixture();
  const expect = { inputs: [{ txid: f.srcId, vout: 0 }], outputs: [{ scriptHex: f.lock, sats: f.sats - 100 }] };
  const srcs = [{ satoshis: f.sats, lockingScriptHex: f.lock }];
  // Original geht durch
  verifyBuiltTx(f.raw, expect);
  assert.equal(verifySignedInputs(f.raw, srcs), true);
  const badHex = [f.raw + '00', f.raw + 'ff', f.raw + 'deadbeef', f.raw.slice(0, -2), f.raw.slice(0, -8), f.raw.slice(0, 20), f.raw + '0', f.raw + 'zz', '', f.raw + ' 00'];
  for (const h of badHex) {
    assert.throws(() => verifyBuiltTx(h, expect), /unlesbar/, h.slice(-12));
    assert.throws(() => verifySignedInputs(h, srcs), /Signaturprüfung fehlgeschlagen \(unlesbar\)/, h.slice(-12));
    assert.throws(
      () => verifyChangeOutput(h, { rederive: () => f.addr, path: "m/0'", address: f.addr, recipientCount: 1, changeSats: 0 }),
      /unlesbar/,
      h.slice(-12)
    );
  }
  // Leerraum um den Hex herum ist wie bei Desktop erlaubt (wird abgeschnitten), der Inhalt bleibt exakt
  verifyBuiltTx('  ' + f.raw + '\n', expect);
});

test('Befund A: Android assertTxShape = Desktop assertTxShape (gleiche Antwort bei vielen Veränderungen)', async () => {
  const df = desktopFile('wallet-txhex.cjs', true);
  if (!df) return; // ohne Desktop-Ordner entfällt nur der Vergleich
  const req = createRequire(df);
  const D = req(df) as { assertTxShape: (h: string) => number };
  const f = await fixture();
  const cases: string[] = [f.raw, f.raw + '00', f.raw + 'ab', f.raw.slice(0, -2), f.raw.slice(0, 12), '', 'zz', f.raw + '0'];
  for (let cut = 0; cut < f.raw.length; cut += 14) cases.push(f.raw.slice(0, cut));
  for (let i = 0; i < f.raw.length; i += 10) cases.push(f.raw.slice(0, i) + 'ff' + f.raw.slice(i + 2));
  for (const c of cases) {
    let a: string, b: string;
    try { a = 'ok:' + assertTxShape(c); } catch (e: any) { a = 'err:' + e.message; }
    try { b = 'ok:' + D.assertTxShape(c); } catch (e: any) { b = 'err:' + e.message; }
    assert.equal(a, b, c.slice(0, 24));
  }
});

test('Befund B: Swap-Prüfung wirft bei __proto__, constructor, toString … keinen TypeError, lehnt sauber ab', () => {
  const ids = ['__proto__', 'constructor', 'toString', 'hasOwnProperty', 'valueOf', 'prototype', '__defineGetter__', 'isPrototypeOf'];
  for (const id of ids) {
    assert.equal(COINS[id], undefined, id);
    assert.equal(checkAddress('bc1qar0srrr7xfkvy5l643lydnw9re59gtzzwf5mdq', id), false, id);
    assert.equal(checkAddress('1LqBGSKuX5yYUonjxT5qGfpUsXKYYWeabA', id), false, id);
    assert.throws(() => checkAmount('1', id), (e: any) => e instanceof Error && !(e instanceof TypeError) && /Ungültiger Betrag/.test(e.message), id);
    assert.equal(normCoin(id), null, id);
    assert.equal(needsMemo(id), false, id);
    assert.equal(swapAmountDecimals('in', id), 8, id);
    for (const p of [{ from: id, to: 'bsv' }, { from: 'bsv', to: id }]) {
      assert.throws(() => buildCreate({ ...p, amount: '1', address: 'x', refundAddress: 'x' }, '1LqBGSKuX5yYUonjxT5qGfpUsXKYYWeabA', 'main'), (e: any) => e instanceof Error && !(e instanceof TypeError), id);
    }
  }
  assert.ok(checkAddress('bc1qar0srrr7xfkvy5l643lydnw9re59gtzzwf5mdq', 'btc'));
  assert.equal(checkAmount('1,5', 'btc'), '1.5');
  assert.ok(Object.keys(COINS).includes('bsv') && Object.keys(COINS).includes('btc'));
});

test('Befund C: BSV-Betrag höchstens 21 Mio. (Tresor, Empfangen, Tausch)', () => {
  assert.equal(bsvToSats('21000000'), 2_100_000_000_000_000);
  assert.equal(bsvToSats('20999999.99999999'), 2_099_999_999_999_999);
  assert.equal(bsvToSats('1'), 100_000_000);
  for (const v of ['21000000.00000001', '21000001', '999999999', '999999999.99999999', '100000000']) {
    assert.throws(() => bsvToSats(v), /Ungültiger Betrag/, v);
  }
  assert.throws(() => bsvToSats(2.1e7 + 1), /Ungültiger Betrag/);
  // Tausch: BSV-Seite ebenfalls gedeckelt, andere Coins unverändert
  assert.equal(checkAmount('21000000', 'bsv'), '21000000');
  assert.throws(() => checkAmount('21000000.00000001', 'bsv'), /Ungültiger Betrag/);
  assert.throws(() => checkAmount('999999999', 'bsv'), /Ungültiger Betrag/);
  assert.equal(checkAmount('999999999', 'btc'), '999999999');
  // Meldung ist schon übersetzt (kein neuer Text nötig)
  const errs = fs.readFileSync(__dirname + '/../src/i18n/errors.ts', 'utf8');
  assert.match(errs, /Ungültiger Betrag\(\.\*\)\$\/, 'Ungültiger Betrag\$1', 'Invalid amount\$1'/);
});
