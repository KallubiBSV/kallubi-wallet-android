// Manuell: node test/live-smoke.mjs  (liest CHANGENOW_API_KEY aus der Umgebung; gibt NIE den Schluessel aus; legt keinen Austausch an)
import { handle } from '../src/proxy.js';
const env = { CHANGENOW_API_KEY: process.env.CHANGENOW_API_KEY, ALLOWED_ORIGINS: '' };
if (!env.CHANGENOW_API_KEY) { console.log('kein Schluessel in der Umgebung'); process.exit(0); }
const get = async (p) => { const r = await handle(new Request('https://x.test' + p), env); const j = await r.json(); return { s: r.status, j }; };
const cur = await get('/v1/currencies');
console.log('currencies', cur.s, cur.j.ok, (cur.j.coins || []).map((c) => `${c.id}:${c.listed ? 'L' : '-'}${c.buy ? 'b' : '-'}${c.sell ? 's' : '-'}`).join(' '));
for (const [a, b] of [['btc', 'bsv'], ['eth', 'bsv'], ['usdt-trc20', 'bsv'], ['ltc', 'bsv'], ['bsv', 'btc'], ['bsv', 'usdt-trc20']]) {
  const r = await get(`/v1/min-amount?from=${a}&to=${b}`);
  console.log('min-amount', a + '->' + b, r.s, 'active=' + r.j.active, 'min=' + r.j.minAmount, r.j.error || '');
}
const e = await get('/v1/estimate?from=btc&to=bsv&amount=0.001');
console.log('estimate btc->bsv 0.001', e.s, 'active=' + e.j.active, 'toAmount=' + e.j.toAmount, 'belowMin=' + e.j.belowMin, e.j.error || '');
