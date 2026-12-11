/**
 * RC1 1.0.4 (1.12.2026, Entscheidungen Kallubi) – Android = Desktop:
 *  1) Kaufen: Rückerstattungsadresse ist Pflicht (Format der Quell-Coin); V-P5: fremde Rückerstattung in der Proxy-Antwort → abgelehnt.
 *  2) Senden abbrechen (Re-Auth „Abbrechen“): genau derselbe Text wie Desktop.
 * Nur öffentliche Beispieladressen, kein Netz. Desktop-Quelle fehlt → Test schlägt FEHL (kein stilles Überspringen).
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { buildCreate, checkCreated } from '../src/services/swap';
import { trMsg } from '../src/i18n/errors';
import { R4_TABLES } from '../src/i18n/r4';
import { sw } from '../src/i18n/swap';
import { desktopFile } from './_desktop';

const dsc = desktopFile('wallet-swap.cjs', true);
const need = () => assert.ok(dsc, 'Desktop-Quelle fehlt – Paritätstest darf nicht still übersprungen werden (KALLUBI_DESKTOP setzen)');
const D = () => require(dsc as string);
const dtext = (f: string) => fs.readFileSync(path.join(path.dirname(dsc as string), f), 'utf8');

const OWN = '1BoatSLRHtKNngkdXEeobR76b53LETtpyT';
const REFUND: Record<string, string> = {
  btc: 'bc1qar0srrr7xfkvy5l643lydnw9re59gtzzwf5mdq', eth: '0x57f31ad4b64095347F87eDB1675566DAfF5EC886',
  'usdt-erc20': '0x57f31ad4b64095347F87eDB1675566DAfF5EC886', 'usdt-trc20': 'TJCnKsPa7y5okkXvQAidZBzqx3QyQ6sxMW',
  ltc: 'ltc1qg82tf2kn8ws9n2hk7rgxaukzvpk0wkqxjmpd4e', sol: '7EcDhSYGxXyscszYEp35KHN8vvw3svAuLKTzXwCFLtV', doge: 'DH5yaieqoZN36fDVciNyRueRGvGLR3mr7L',
};
const AMT: Record<string, string> = { btc: '0.001', eth: '0.1', 'usdt-erc20': '25', 'usdt-trc20': '25', ltc: '0.5', sol: '1', doge: '100' };
const run = (f: () => unknown) => { try { return JSON.stringify(f()); } catch (e: any) { return 'ERR ' + e.message; } };

test('RC1 Kaufen: Rückerstattung Pflicht – Android und Desktop liefern für jede Eingabe dasselbe', () => {
  need();
  const inputs: [string, string | undefined | null][] = [];
  for (const c of Object.keys(REFUND)) for (const r of ['', '   ', undefined, null, REFUND[c], ' ' + REFUND[c] + ' ', OWN, 'nicht-eine-adresse', REFUND.btc]) inputs.push([c, r]);
  let n = 0;
  for (const [c, r] of inputs) {
    const p = { from: c, to: 'bsv', amount: AMT[c], refundAddress: r as any };
    const a = run(() => buildCreate(p, OWN, 'main')), d = run(() => D().buildCreate(p, OWN, 'main'));
    assert.equal(a, d, `${c} / ${JSON.stringify(r)}`);
    if (!r || !String(r).trim()) assert.equal(a, 'ERR Rückerstattungsadresse fehlt', `${c} leer muss abgelehnt werden`);
    if (r && String(r).trim() === REFUND[c]) assert.ok(!a.startsWith('ERR'), `${c} gültig muss angenommen werden`);
    n++;
  }
  assert.ok(n >= 60);
});

test('RC1 V-P5: fremde Rückerstattung in der Proxy-Antwort → abgelehnt (Android = Desktop)', () => {
  need();
  const req = { from: 'btc', to: 'bsv', amount: '0.001', address: OWN, refundAddress: REFUND.btc };
  const good = { id: '3a2360771439a3', from: 'btc', to: 'bsv', payinAddress: 'bc1qxy2kgdygjrsqtzq2n0yrf2493p83kkfjhx0wlh', payoutAddress: OWN, refundAddress: REFUND.btc };
  const cases: [string, any, any, boolean][] = [
    ['gleich', good, req, true],
    ['nicht genannt (leer)', { ...good, refundAddress: '' }, req, true],
    ['nicht genannt (null)', { ...good, refundAddress: null }, req, true],
    ['fremde BTC', { ...good, refundAddress: 'bc1qattacker0000000000000000000000000000' }, req, false],
    ['BSV statt BTC', { ...good, refundAddress: OWN }, req, false],
    ['mit Leerzeichen', { ...good, refundAddress: REFUND.btc + ' ' }, req, false],
    ['Zahl', { ...good, refundAddress: 12345 }, req, false],
    ['Anfrage ohne Rückerstattung, Proxy nennt eine', good, { ...req, refundAddress: '' }, false],
    ['Anfrage ohne Rückerstattung, Proxy nennt keine', { ...good, refundAddress: '' }, { ...req, refundAddress: '' }, false],
  ];
  for (const [name, res, rq, ok] of cases) {
    const a = run(() => checkCreated(res, rq)), d = run(() => D().checkCreated(res, rq));
    assert.equal(a, d, name);
    assert.equal(!a.startsWith('ERR'), ok, name + ': ' + a);
  }
});

test('RC1 Texte: Rückerstattung Pflicht (DE/EN) gleich wie Desktop, Fehlertext übersetzt', () => {
  need();
  const ui = dtext('ui-r4.js');
  for (const lang of ['DE', 'EN'] as const) {
    for (const k of ['swRefund', 'swErrRefundReq'] as const) {
      const v = sw(lang, k, { c: '{c}' });
      assert.ok(ui.includes(`${k}: '${v}'`), `${lang} ${k} „${v}“ nicht gleich Desktop`);
    }
  }
  assert.equal(trMsg('DE', 'Rückerstattungsadresse fehlt'), 'Bitte deine eigene Rückerstattungsadresse eintragen (Pflichtfeld).');
  assert.equal(trMsg('EN', 'Rückerstattungsadresse fehlt'), 'Please enter your own refund address (required).');
  const scr = fs.readFileSync(path.join(__dirname, '..', 'src/features/swap/SwapScreen.tsx'), 'utf8');
  assert.match(scr, /else if \(!refund\.trim\(\)\) \{\s*return setErr\(L\('swErrRefundReq'/);
});

test('RC1 Senden abbrechen: Android zeigt genau den Desktop-Text (DE/EN), nicht mehr „Bestätigung fehlgeschlagen“', () => {
  need();
  const r5 = dtext('ui-r5.js');
  const de = (R4_TABLES.DE as any).lkSendCancelled, en = (R4_TABLES.EN as any).lkSendCancelled;
  assert.equal(de, 'Senden abgebrochen – es wurde nichts gesendet.');
  assert.equal(en, 'Send cancelled – nothing was sent.');
  assert.ok(r5.includes(`sendCancelledUi: '${de}'`) && r5.includes(`sendCancelledUi: '${en}'`), 'Desktop-Text weicht ab');
  const send = fs.readFileSync(path.join(__dirname, '..', 'src/app/(tabs)/send.tsx'), 'utf8');
  assert.match(send, /const ok = await askReAuth\(\);\s*if \(!ok\) \{[^}]*setErr\(R\('lkSendCancelled'\)\)/);
  assert.doesNotMatch(send, /lkSendFail/);
  const scr = fs.readFileSync(path.join(__dirname, '..', 'src/features/swap/SwapScreen.tsx'), 'utf8');
  assert.doesNotMatch(scr, /lkSendFail/);
});
