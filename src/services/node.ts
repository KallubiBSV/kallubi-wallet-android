/**
 * r3 – Eigener Kallubi-Node (wie Desktop wallet-node.cjs, r4/r5): wird NUR zum Senden (Broadcast) benutzt,
 * und nur wenn https://status.kallubi-bsv-explorer.de/status meldet, dass er vollständig synchronisiert ist.
 * Sonst (oder bei unklarer Antwort) bleibt der bisherige Weg. An den Node geht nur die fertig signierte
 * Transaktion (die sowieso öffentlich wird) – keine Adressen, keine Beträge, keine Schlüssel.
 * Geschaltet über FEATURES.NODE_BROADCAST ('auto' = Standard, wie Desktop).
 */
import { NODE_BROADCAST_URL, NODE_STATUS_CACHE_MS, NODE_STATUS_URL } from '../config/wallet';
import type { Net } from './network';
import { readJsonCapped, readTextCapped } from './httpSafe';

export type NodeStatus = {
  available: boolean;
  synced: boolean;
  blocks?: number | null;
  headers?: number | null;
  chain?: string;
  reason?: string;
};

/** Reine Entscheidung (testbar): Ist der Node für dieses Netz nutzbar? */
export function isSynced(st: any, network: Net): boolean {
  if (!st || typeof st !== 'object') return false;
  if (network !== 'main') return false; // der Node ist ein Mainnet-Node
  if (st.synced !== true) return false;
  if (String(st.chain || '') !== 'main') return false;
  if (typeof st.blocks !== 'number' || typeof st.headers !== 'number') return false; // RC2 (N7): nur echte Zahlen, nie Text (gleich wie Desktop)
  const blocks = st.blocks;
  const headers = st.headers;
  if (!Number.isInteger(blocks) || !Number.isInteger(headers) || blocks <= 0) return false;
  // RC2 (N7): mehr Blöcke als Header gibt es bei einem echten Node nicht → unplausibel, nicht „synchron“ (gleich wie Desktop)
  if (blocks > headers || headers > 1e8) return false;
  return blocks >= headers - 1;
}

let cache: { at: number; status: NodeStatus } | null = null;
export const _resetNodeCache = () => { cache = null; };

type Fetcher = (url: string, init?: RequestInit, timeoutMs?: number) => Promise<Response>;

/** Status laden (max. 1x pro Minute). Wirft nie – bei Fehler { available:false }. */
export async function getSyncStatus(fetcher: Fetcher, force = false, now = Date.now()): Promise<NodeStatus> {
  if (!force && cache && now - cache.at < NODE_STATUS_CACHE_MS) return cache.status;
  let status: NodeStatus;
  try {
    const res = await fetcher(NODE_STATUS_URL, { cache: 'no-store' });
    if (!res.ok) throw new Error('HTTP ' + res.status);
    const j = await readJsonCapped(res, 64 * 1024); // RC2 (M5): Status ist klein – höchstens 64 KB
    const blocks = Number(j?.blocks);
    const headers = Number(j?.headers);
    status = {
      available: true,
      synced: isSynced(j, 'main'),
      blocks: Number.isFinite(blocks) ? blocks : null,
      headers: Number.isFinite(headers) ? headers : null,
      chain: String(j?.chain ?? ''),
    };
  } catch {
    status = { available: false, synced: false, reason: 'offline' };
  }
  cache = { at: now, status };
  return status;
}

/** Antwort des Node-Broadcasts lesen → txid oder null (unklar). */
export function txidFromBroadcastResponse(text: string): string | null {
  const t = String(text ?? '').trim();
  let j: any = null;
  try { j = JSON.parse(t); } catch { j = null; }
  let cand: any;
  if (typeof j === 'string') cand = j;
  else if (j && typeof j === 'object') cand = j.txid || (typeof j.result === 'string' ? j.result : null);
  else cand = t.replace(/^"|"$/g, '');
  cand = String(cand || '').toLowerCase();
  return /^[0-9a-f]{64}$/.test(cand) ? cand : null;
}

/** Über den eigenen Node senden. Erfolg nur, wenn der Node GENAU unsere txid zurückmeldet. Wirft sonst. */
export async function sendRawViaNode(fetcher: Fetcher, rawHex: string, localTxid: string): Promise<string> {
  const res = await fetcher(NODE_BROADCAST_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ txhex: rawHex }),
  });
  const text = typeof (res as any).text === 'function' || (res as any).body ? await readTextCapped(res, 64 * 1024) : '';
  if (!res.ok) throw new Error('Node-Broadcast HTTP ' + res.status);
  const txid = txidFromBroadcastResponse(text);
  if (!txid) throw new Error('Node-Broadcast: Antwort unklar');
  if (txid !== String(localTxid).toLowerCase()) throw new Error('Node-Broadcast: fremde txid');
  return txid;
}
