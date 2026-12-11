/**
 * kallubi-swap-proxy – Cloudflare Worker vor der ChangeNOW-API (v2).
 *
 * Sicherheitsmodell
 *  - Der API-Schluessel existiert NUR als Worker-Secret CHANGENOW_API_KEY. Er wird nie zurueckgegeben, nie geloggt
 *    und nur im Header x-changenow-api-key an api.changenow.io gesendet.
 *  - Es gibt genau fuenf Routen mit festen Upstream-Pfaden (kein Durchreichen von Pfaden/Headern des Aufrufers).
 *  - Der Worker besitzt weder Wallet-Schluessel noch Guthaben und signiert nichts: Er kann KEIN Geld bewegen.
 *    Das einzige „Zahlungsziel“, das er liefert, ist die Einzahlungsadresse von ChangeNOW (die App prueft sie und
 *    die Auszahlungsadresse nochmals gegen ihre eigene Eingabe).
 *  - Eine Seite jedes Paares muss BSV sein. Betraege, Adressen, IDs werden streng validiert.
 *  - Keinerlei console-Ausgaben (keine Adressen, Betraege, IPs).
 *
 * Routen (alle JSON):
 *   GET  /v1/currencies                              -> unsere Coins + ob ChangeNOW sie kaufen/verkaufen laesst
 *   GET  /v1/min-amount?from=btc&to=bsv              -> { active, minAmount }   (inaktives Paar => active:false)
 *   GET  /v1/estimate?from=btc&to=bsv&amount=0.001   -> { active, minAmount, belowMin, toAmount, ... }
 *   POST /v1/exchange {from,to,amount,address,refundAddress?} -> Austausch anlegen
 *   GET  /v1/exchange/status?id=<14 Zeichen>         -> Status
 *   GET  /v1/health                                  -> { ok:true, configured:bool }  (ohne Upstream-Aufruf)
 */
import { COIN_DATA, COIN_FP } from './coins.js';
export const UPSTREAM = 'https://api.changenow.io/v2';
export const TERMS_URL = 'https://changenow.io/terms-of-use';
export const EXOLIX_UPSTREAM = 'https://exolix.com/api/v2';
export const EXOLIX_TERMS_URL = 'https://exolix.com/terms';
const MAX_BODY = 1024;
const UPSTREAM_TIMEOUT_MS = 12000;

const B58 = '[1-9A-HJ-NP-Za-km-z]';
/* UI-Fix 2.12.2026: Coin-Liste aus EINER Quelle (coins.js = Android swapCoins.ts = Desktop swap-coins.js).
   Kauf (X → BSV) über ChangeNOW für alle Coins; Verkauf (BSV → X) über Exolix nur, wo xc/xn gesetzt ist. */
export const COINS = (() => {
  const out = { bsv: { name: 'Bitcoin SV', ticker: 'bsv', network: 'bsv', xc: 'BSV', xn: 'BSV', dec: 8, re: new RegExp('^1' + B58 + '{25,34}$') } };
  for (const c of COIN_DATA.coins) {
    out[c.id] = { name: c.name, ticker: c.ticker, network: c.network, dec: c.dec, re: new RegExp(COIN_DATA.re[c.re]), memo: !!c.memo, ...(c.xc ? { xc: c.xc, xn: c.xn } : {}) };
  }
  return Object.freeze(out);
})();
export { COIN_FP };

/* ---------- Validierung (rein, getestet) ---------- */
export function checkPair(from, to) {
  if (typeof from !== 'string' || typeof to !== 'string') return 'bad_pair';
  if (!Object.hasOwn(COINS, from) || !Object.hasOwn(COINS, to) || from === to) return 'bad_pair';
  if (from !== 'bsv' && to !== 'bsv') return 'bad_pair';
  if (from === 'bsv' && !COINS[to].xc) return 'bad_pair'; // Verkauf nur mit Exolix-Zuordnung
  return null;
}
export function checkAmount(amount, coin) {
  if (typeof amount !== 'string' && typeof amount !== 'number') return 'bad_amount';
  const s = String(amount).trim();
  const c = Object.hasOwn(COINS, coin) ? COINS[coin] : null;
  if (!c || !/^\d{1,9}(\.\d{1,18})?$/.test(s)) return 'bad_amount';
  if ((s.split('.')[1] || '').length > c.dec) return 'bad_amount';
  if (!(Number(s) > 0) || Number(s) > 1e7) return 'bad_amount';
  return null;
}
export function checkAddress(addr, coin) {
  const c = Object.hasOwn(COINS, coin) ? COINS[coin] : null;
  return !!c && typeof addr === 'string' && addr.length <= 128 && c.re.test(addr);
}
export const checkId = (id) => typeof id === 'string' && /^[A-Za-z0-9]{14}$/.test(id);

export function validateCreate(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return { error: 'bad_json' };
  const { from, to } = body;
  const pe = checkPair(from, to);
  if (pe) return { error: pe };
  const amount = typeof body.amount === 'number' ? String(body.amount) : body.amount;
  if (checkAmount(amount, from)) return { error: 'bad_amount' };
  if (!checkAddress(body.address, to)) return { error: 'bad_address' };
  let refund = '';
  if (body.refundAddress != null && body.refundAddress !== '') {
    if (!checkAddress(body.refundAddress, from)) return { error: 'bad_refund_address' };
    refund = body.refundAddress;
  }
  if (from === 'bsv' && !refund) return { error: 'refund_required' };
  if (refund && refund === body.address) return { error: 'payout_equals_refund' };
  return { value: { from, to, amount: String(amount).trim(), address: body.address, refundAddress: refund } };
}

/* ---------- Hilfen ---------- */
const BASE_HEADERS = {
  'Content-Type': 'application/json; charset=utf-8',
  'Cache-Control': 'no-store',
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
  'Content-Security-Policy': "default-src 'none'; frame-ancestors 'none'",
};
export function corsHeaders(request, env) {
  const origin = request.headers.get('Origin');
  if (!origin) return {};
  const allowed = String((env && env.ALLOWED_ORIGINS) || '').split(',').map((s) => s.trim()).filter(Boolean);
  if (!allowed.includes(origin)) return {};
  return {
    'Access-Control-Allow-Origin': origin,
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, X-Kallubi-Client',
    'Access-Control-Max-Age': '600',
    Vary: 'Origin',
  };
}
const json = (status, obj, extra) => new Response(JSON.stringify(obj), { status, headers: { ...BASE_HEADERS, ...(extra || {}) } });
const num = (v) => { const n = Number(v); return Number.isFinite(n) ? n : null; };
const str = (v, max = 200) => (typeof v === 'string' ? v.slice(0, max) : null);
const clean = (v) => (typeof v === 'string' ? v.replace(/[\u0000-\u001f<>]/g, ' ').slice(0, 200) : '');

/* ---------- Ratelimit (Speicher je Worker-Instanz; einfache Bremse, siehe README) ---------- */
const hits = new Map();
export function rateLimit(key, limit, windowMs, now = Date.now()) {
  const e = hits.get(key);
  if (!e || now - e.t >= windowMs) { hits.set(key, { t: now, n: 1 }); if (hits.size > 5000) for (const [k, v] of hits) if (now - v.t >= windowMs) hits.delete(k); return { ok: true }; }
  if (e.n >= limit) return { ok: false, retryAfter: Math.ceil((windowMs - (now - e.t)) / 1000) };
  e.n++;
  return { ok: true };
}
export function _resetRateLimit() { hits.clear(); }

async function upstream(env, fetchImpl, method, path, query, body) {
  const u = new URL(UPSTREAM + path);
  for (const [k, v] of Object.entries(query || {})) u.searchParams.set(k, v);
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), UPSTREAM_TIMEOUT_MS);
  try {
    const r = await fetchImpl(u.toString(), {
      method,
      headers: { 'x-changenow-api-key': env.CHANGENOW_API_KEY, Accept: 'application/json', ...(body ? { 'Content-Type': 'application/json' } : {}) },
      body: body ? JSON.stringify(body) : undefined,
      signal: ctrl.signal,
      redirect: 'manual',
    });
    let data = null;
    try { data = await r.json(); } catch { data = null; }
    return { status: r.status, data };
  } finally { clearTimeout(timer); }
}
const isInactive = (res) => res.status >= 400 && res.status < 500 && /pair_is_inactive|pair is inactive/i.test(JSON.stringify(res.data || {}));

function upErr(res, cors) {
  if (res.status === 401 || res.status === 403) return json(502, { ok: false, error: 'swap_auth' }, cors);
  if (res.status === 429) return json(503, { ok: false, error: 'swap_busy' }, cors);
  if (res.status >= 400 && res.status < 500) {
    const d = res.data || {};
    return json(400, { ok: false, error: 'upstream_rejected', reason: clean(d.error), message: clean(d.message) }, cors);
  }
  return json(502, { ok: false, error: 'upstream' }, cors);
}


/* ---------- Exolix (Verkauf BSV -> X), hinter Flag + eigenem Secret ---------- */
const exolixId = (id) => typeof id === 'string' && /^[A-Za-z0-9]{8,32}$/.test(id);
/** Verkauf ist nur aktiv, wenn EXOLIX_ENABLED=1 UND das Secret EXOLIX_API_KEY gesetzt ist. */
export const sellEnabled = (env) => env.EXOLIX_ENABLED === '1' && !!env.EXOLIX_API_KEY;
const XSTATUS = { wait: 'waiting', confirmation: 'confirming', confirmed: 'confirming', exchanging: 'exchanging', sending: 'sending', success: 'finished', overdue: 'expired', refunded: 'refunded' };
export const normalizeExolixStatus = (st) => (Object.hasOwn(XSTATUS, String(st)) ? XSTATUS[st] : 'unknown');

async function exolixUpstream(env, fetchImpl, method, path, query, body) {
  const u = new URL(EXOLIX_UPSTREAM + path);
  for (const [k, v] of Object.entries(query || {})) u.searchParams.set(k, v);
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), UPSTREAM_TIMEOUT_MS);
  try {
    const headers = { Accept: 'application/json', ...(body ? { 'Content-Type': 'application/json' } : {}) };
    if (env.EXOLIX_API_KEY) headers.Authorization = env.EXOLIX_API_KEY;
    const r = await fetchImpl(u.toString(), { method, headers, body: body ? JSON.stringify(body) : undefined, signal: ctrl.signal, redirect: 'manual' });
    let data = null;
    try { data = await r.json(); } catch { data = null; }
    return { status: r.status, data };
  } finally { clearTimeout(timer); }
}
function xErr(res, cors) {
  if (res.status === 401 || res.status === 403) return json(502, { ok: false, error: 'swap_auth' }, cors);
  if (res.status === 429) return json(503, { ok: false, error: 'swap_busy' }, cors);
  if (res.status >= 400 && res.status < 500) return json(400, { ok: false, error: 'upstream_rejected', reason: '', message: clean(res.data && res.data.message) }, cors);
  return json(502, { ok: false, error: 'upstream' }, cors);
}
async function sellEstimate(env, fetchImpl, from, to, amount, cors) {
  const F = COINS[from], T = COINS[to];
  const res = await exolixUpstream(env, fetchImpl, 'GET', '/rate', { coinFrom: F.xc, networkFrom: F.xn, coinTo: T.xc, networkTo: T.xn, amount: amount || '5', rateType: 'float' });
  if (res.status !== 200 || !res.data) {
    if (res.status === 400 || res.status === 422 || res.status === 404) return json(200, { ok: true, from, to, active: false, provider: 'exolix', minAmount: null }, cors);
    return xErr(res, cors);
  }
  const d = res.data;
  const min = num(d.minAmount);
  const a = Number(amount);
  const below = amount ? min != null && a < min : false;
  return json(200, { ok: true, from, to, active: true, provider: 'exolix', fromAmount: amount ? a : null, minAmount: min, maxAmount: num(d.maxAmount), belowMin: below,
    toAmount: below || !amount ? null : num(d.toAmount), speed: null, warning: clean(d.message) || null }, cors);
}

/* ---------- Haupt-Handler ---------- */
export async function handle(request, env, fetchImpl = fetch) {
  try {
    return await route_(request, env, fetchImpl);
  } catch {
    // Netzwerkfehler/Zeitueberschreitung: neutrale Antwort, nie Details oder Stacktraces
    return json(502, { ok: false, error: 'upstream' }, corsHeaders(request, env));
  }
}

async function route_(request, env, fetchImpl) {
  const url = new URL(request.url);
  const cors = corsHeaders(request, env);
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: { ...BASE_HEADERS, ...cors } });
  if (env.SWAP_ENABLED === '0') return json(503, { ok: false, error: 'swap_disabled' }, cors);

  const origin = request.headers.get('Origin');
  if (origin && !cors['Access-Control-Allow-Origin']) return json(403, { ok: false, error: 'forbidden_origin' });

  const route = url.pathname.replace(/\/+$/, '');
  const table = {
    '/v1/health': 'GET', '/v1/capabilities': 'GET', '/v1/currencies': 'GET', '/v1/min-amount': 'GET', '/v1/estimate': 'GET',
    '/v1/exchange': 'POST', '/v1/exchange/status': 'GET',
  };
  if (!Object.hasOwn(table, route)) return json(404, { ok: false, error: 'not_found' }, cors);
  if (request.method !== table[route]) return json(405, { ok: false, error: 'method_not_allowed' }, cors);
  const configured = !!env.CHANGENOW_API_KEY;
  if (route === '/v1/health') return json(200, { ok: true, configured }, cors);
  if (route === '/v1/capabilities') {
    return json(200, { ok: true,
      buy: { provider: 'changenow', name: 'ChangeNOW', terms: TERMS_URL, configured },
      sell: { provider: 'exolix', name: 'Exolix', terms: EXOLIX_TERMS_URL, enabled: sellEnabled(env), minBsv: 3,
        note: 'BSV deposits can need many confirmations (up to about 220) – several hours are possible.' } }, cors);
  }

  const visitor = request.headers.get('CF-Connecting-IP') || 'local';
  const perMin = Number(env.RATE_PER_MIN) || 30;
  const perHour = Number(env.RATE_CREATE_PER_HOUR) || 10;
  let rl = rateLimit('m:' + visitor, perMin, 60_000);
  if (rl.ok && route === '/v1/exchange') rl = rateLimit('c:' + visitor, perHour, 3_600_000);
  if (!rl.ok) return json(429, { ok: false, error: 'rate_limited', retryAfter: rl.retryAfter }, { ...cors, 'Retry-After': String(rl.retryAfter) });

  const needBuy = () => (configured ? null : json(503, { ok: false, error: 'swap_not_configured' }, cors));
  const sellOff = () => json(200, { ok: true, active: false, provider: 'exolix', reason: 'sell_disabled', minAmount: null }, cors);

  if (route === '/v1/currencies') {
    const nb = needBuy(); if (nb) return nb;
    const res = await upstream(env, fetchImpl, 'GET', '/exchange/currencies', { active: 'true', flow: 'standard' });
    if (res.status !== 200 || !Array.isArray(res.data)) return upErr(res, cors);
    const coins = Object.entries(COINS).map(([id, c]) => {
      const row = res.data.find((x) => x && String(x.ticker).toLowerCase() === c.ticker && String(x.network || x.ticker).toLowerCase() === c.network);
      return { id, name: c.name, ticker: c.ticker, network: c.network, decimals: c.dec, listed: !!row, buy: row ? row.buy !== false : false, sell: row ? row.sell !== false : false };
    });
    return json(200, { ok: true, coins, terms: TERMS_URL }, cors);
  }

  if (route === '/v1/min-amount' || route === '/v1/estimate') {
    const from = url.searchParams.get('from'), to = url.searchParams.get('to');
    const pe = checkPair(from, to);
    if (pe) return json(400, { ok: false, error: pe }, cors);
    const amount = url.searchParams.get('amount');
    if (route === '/v1/estimate' && checkAmount(amount, from)) return json(400, { ok: false, error: 'bad_amount' }, cors);
    // Verkauf (BSV -> X) läuft über Exolix, Kauf (X -> BSV) über ChangeNOW
    if (from === 'bsv') {
      if (env.EXOLIX_ENABLED !== '1') return sellOff();
      const r = await sellEstimate(env, fetchImpl, from, to, route === '/v1/estimate' ? amount : null, cors);
      return r;
    }
    const nb = needBuy(); if (nb) return nb;
    const F = COINS[from], T = COINS[to];
    const base = { fromCurrency: F.ticker, toCurrency: T.ticker, fromNetwork: F.network, toNetwork: T.network, flow: 'standard' };
    const mr = await upstream(env, fetchImpl, 'GET', '/exchange/min-amount', base);
    if (isInactive(mr)) return json(200, { ok: true, from, to, active: false, provider: 'changenow', minAmount: null }, cors);
    if (mr.status !== 200 || !mr.data) return upErr(mr, cors);
    const min = num(mr.data.minAmount);
    if (route === '/v1/min-amount') return json(200, { ok: true, from, to, active: true, provider: 'changenow', minAmount: min }, cors);
    const below = min != null && Number(amount) < min;
    const er = await upstream(env, fetchImpl, 'GET', '/exchange/estimated-amount', { ...base, fromAmount: amount, type: 'direct' });
    if (isInactive(er)) return json(200, { ok: true, from, to, active: false, provider: 'changenow', minAmount: min }, cors);
    if (er.status !== 200 || !er.data) {
      if (below) return json(200, { ok: true, from, to, active: true, provider: 'changenow', fromAmount: Number(amount), minAmount: min, belowMin: true, toAmount: null }, cors);
      return upErr(er, cors);
    }
    const d = er.data;
    return json(200, { ok: true, from, to, active: true, provider: 'changenow', fromAmount: num(d.fromAmount), minAmount: min, belowMin: below, toAmount: num(d.toAmount),
      speed: str(d.transactionSpeedForecast, 20), warning: clean(d.warningMessage) || null, depositFee: num(d.depositFee), withdrawalFee: num(d.withdrawalFee) }, cors);
  }

  if (route === '/v1/exchange') {
    const ct = (request.headers.get('Content-Type') || '').toLowerCase();
    if (!ct.startsWith('application/json')) return json(415, { ok: false, error: 'json_only' }, cors);
    const raw = await request.text();
    if (raw.length > MAX_BODY) return json(413, { ok: false, error: 'too_large' }, cors);
    let body;
    try { body = JSON.parse(raw); } catch { return json(400, { ok: false, error: 'bad_json' }, cors); }
    const v = validateCreate(body);
    if (v.error) return json(400, { ok: false, error: v.error }, cors);
    const x = v.value, F = COINS[x.from], T = COINS[x.to];
    if (x.from === 'bsv') {
      // Verkauf über Exolix: nur mit Flag UND Secret
      if (!sellEnabled(env)) return json(503, { ok: false, error: 'sell_disabled' }, cors);
      const res = await exolixUpstream(env, fetchImpl, 'POST', '/transactions', null, {
        coinFrom: F.xc, networkFrom: F.xn, coinTo: T.xc, networkTo: T.xn, amount: Number(x.amount),
        withdrawalAddress: x.address, withdrawalExtraId: '', refundAddress: x.refundAddress, rateType: 'float',
      });
      const d = res.data;
      if ((res.status !== 200 && res.status !== 201) || !d || !exolixId(d.id)) return xErr(res.status === 200 || res.status === 201 ? { status: 502 } : res, cors);
      if (d.withdrawalAddress !== x.address) return json(502, { ok: false, error: 'payout_mismatch' }, cors);
      return json(200, { ok: true, provider: 'exolix', id: d.id, from: x.from, to: x.to, fromAmount: num(d.amount), toAmount: num(d.amountTo),
        payinAddress: str(d.depositAddress, 128), payinExtraId: null, payoutAddress: str(d.withdrawalAddress, 128), refundAddress: str(d.refundAddress, 128) }, cors);
    }
    const nb = needBuy(); if (nb) return nb;
    const res = await upstream(env, fetchImpl, 'POST', '/exchange', null, {
      fromCurrency: F.ticker, fromNetwork: F.network, toCurrency: T.ticker, toNetwork: T.network,
      fromAmount: x.amount, address: x.address, extraId: '', refundAddress: x.refundAddress, refundExtraId: '', flow: 'standard', type: 'direct',
    });
    if (isInactive(res)) return json(409, { ok: false, error: 'pair_inactive' }, cors);
    if (res.status !== 200 || !res.data || !checkId(res.data.id)) return upErr(res.status === 200 ? { status: 502 } : res, cors);
    const d = res.data;
    if (d.payoutAddress !== x.address) return json(502, { ok: false, error: 'payout_mismatch' }, cors);
    return json(200, { ok: true, provider: 'changenow', id: d.id, from: x.from, to: x.to, fromAmount: num(d.fromAmount), toAmount: num(d.toAmount),
      payinAddress: str(d.payinAddress, 128), payinExtraId: str(d.payinExtraId, 64), payoutAddress: str(d.payoutAddress, 128), refundAddress: str(d.refundAddress, 128) }, cors);
  }

  // /v1/exchange/status?id=…&provider=changenow|exolix
  const id = url.searchParams.get('id');
  const provider = url.searchParams.get('provider') || 'changenow';
  if (provider === 'exolix') {
    if (!sellEnabled(env)) return json(503, { ok: false, error: 'sell_disabled' }, cors);
    if (!exolixId(id)) return json(400, { ok: false, error: 'bad_id' }, cors);
    const res = await exolixUpstream(env, fetchImpl, 'GET', '/transactions/' + encodeURIComponent(id), null, null);
    if (res.status !== 200 || !res.data) return xErr(res, cors);
    const d = res.data;
    return json(200, { ok: true, provider: 'exolix', id: str(d.id, 32), status: normalizeExolixStatus(d.status), fromCurrency: 'bsv', toCurrency: str(String(d.coinTo && d.coinTo.coinCode || d.coinTo || '').toLowerCase(), 20),
      expectedAmountFrom: num(d.amount), expectedAmountTo: num(d.amountTo), amountFrom: num(d.amount), amountTo: num(d.amountTo),
      payinAddress: str(d.depositAddress, 128), payoutAddress: str(d.withdrawalAddress, 128), refundAddress: str(d.refundAddress, 128),
      payinHash: str(d.hashIn && d.hashIn.hash, 128), payoutHash: str(d.hashOut && d.hashOut.hash, 128), validUntil: null }, cors);
  }
  if (provider !== 'changenow') return json(400, { ok: false, error: 'bad_provider' }, cors);
  const nb2 = needBuy(); if (nb2) return nb2;
  if (!checkId(id)) return json(400, { ok: false, error: 'bad_id' }, cors);
  const res = await upstream(env, fetchImpl, 'GET', '/exchange/by-id', { id });
  if (res.status !== 200 || !res.data) return upErr(res, cors);
  const d = res.data;
  return json(200, { ok: true, provider: 'changenow', id: str(d.id, 32), status: str(d.status, 20),
    fromCurrency: str(d.fromCurrency, 20), toCurrency: str(d.toCurrency, 20),
    expectedAmountFrom: num(d.expectedAmountFrom), expectedAmountTo: num(d.expectedAmountTo), amountFrom: num(d.amountFrom), amountTo: num(d.amountTo),
    payinAddress: str(d.payinAddress, 128), payoutAddress: str(d.payoutAddress, 128), refundAddress: str(d.refundAddress, 128),
    payinHash: str(d.payinHash, 128), payoutHash: str(d.payoutHash, 128), validUntil: str(d.validUntil, 40) }, cors);
}
