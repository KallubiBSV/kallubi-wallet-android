/**
 * r4 (Runde 4): Zähler der Wechselgeld-Adressen je Kette – { <Adresse von …/1/0> : nächster freier Index }.
 * Liegt im verschlüsselten Geräte-Speicher (SecureStore/Android-Keystore) neben der Wallet-Liste. Schlüssel = öffentliche Adresse des ersten
 * Wechselgeld-Platzes (kennzeichnet Seed + Konto + Netz; Wallets desselben Seeds teilen sich den Zähler), Wert nur ganze Zahlen 0…1000.
 * Der Zähler wird nur ERHÖHT. Er ist nur eine Absicherung: die Adress-Historie der Kette ist die Wahrheit (hdChange.ts).
 */
import { MAX_CHANGE_INDEX } from './hdChange';

const KEY = 'kallubi_change_v1';
const ID_RE = /^[1-9A-HJ-NP-Za-km-z]{25,35}$/;
const MAX_CHAINS = 40; // SecureStore-Wert bleibt unter ~2 KB

export type ChangeMap = Record<string, number>;

/** Streng lesen: nur gültige Kennungen und ganze Zahlen im Bereich; alles andere fliegt raus. Wirft bei Nicht-Objekt. */
export function sanitizeChangeMap(v: unknown): ChangeMap {
  if (v == null) return {};
  if (typeof v !== 'object' || Array.isArray(v)) throw new Error('Wechselgeld-Zähler beschädigt');
  const out: ChangeMap = Object.create(null);
  let n = 0;
  for (const k of Object.keys(v as object)) {
    const x = (v as Record<string, unknown>)[k];
    if (!ID_RE.test(k) || !Number.isSafeInteger(x) || (x as number) < 0 || (x as number) > MAX_CHANGE_INDEX) continue;
    out[k] = x as number;
    if (++n >= MAX_CHAINS) break;
  }
  return { ...out };
}

/** Speicher-Rückseite. Standard: SecureStore (Android-Keystore) – erst beim ersten Zugriff geladen (Unit-Tests setzen eine eigene). */
export type RawStore = { get(k: string): Promise<string | null>; set(k: string, v: string): Promise<void> };
let backend: RawStore | null = null;
export function setChangeBackend(b: RawStore | null): void {
  backend = b;
}
function store(): RawStore {
  if (backend) return backend;
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { Platform } = require('react-native');
  if (Platform.OS === 'web') {
    return { get: async (k) => globalThis.localStorage?.getItem(k) ?? null, set: async (k, v) => void globalThis.localStorage?.setItem(k, v) };
  }
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const SecureStore = require('expo-secure-store');
  return { get: (k) => SecureStore.getItemAsync(k), set: (k, v) => SecureStore.setItemAsync(k, v) };
}
const readRaw = (): Promise<string | null> => store().get(KEY);
const writeRaw = (v: string): Promise<void> => store().set(KEY, v);

/** Zähler lesen. Fehlt der Eintrag: leer. Unlesbar (Speicherfehler/kaputtes JSON): WIRFT (das Senden bricht dann ab). */
export async function loadChange(): Promise<ChangeMap> {
  const raw = await readRaw();
  if (!raw) return {};
  let j: unknown;
  try {
    j = JSON.parse(raw);
  } catch {
    throw new Error('Wechselgeld-Zähler beschädigt');
  }
  return sanitizeChangeMap(j);
}

/** Lesen-Ändern-Schreiben nacheinander (zwei gleichzeitige Aufrufe dürfen sich nicht gegenseitig überschreiben). */
let chain: Promise<unknown> = Promise.resolve();
function serial<T>(fn: () => Promise<T>): Promise<T> {
  const run = chain.then(fn, fn);
  chain = run.catch(() => undefined);
  return run;
}

/**
 * Beschädigten Zähler reparieren: Rohtext sichern (nie blind überschreiben), dann sauber leer neu beginnen. Der Zähler ist nur eine Absicherung –
 * die Adress-Historie der Kette bestimmt die nächste frische Adresse (hdChange.ts), eine kaputte Datei darf das Senden nicht dauerhaft sperren.
 * Wirft, wenn der Speicher nicht schreibbar ist (dann wird NICHT gesendet).
 */
export function repairChange(): Promise<void> {
  return serial(async () => {
    try {
      await loadChange();
      return; // gar nicht beschädigt
    } catch {
      const old = await readRaw();
      if (old) await store().set(KEY + '_corrupt_backup', old);
      await writeRaw('{}');
    }
  });
}

/** Zähler einer Kette auf mindestens `next` setzen (nur ERHÖHEN). Gibt den neuen Wert zurück. */
export function bumpChange(chainId: string, next: number): Promise<number> {
  if (!ID_RE.test(chainId) || !Number.isSafeInteger(next) || next < 0 || next > MAX_CHANGE_INDEX) return Promise.reject(new Error('Wechselgeld-Zähler: ungültiger Wert'));
  return serial(async () => {
    let cur: ChangeMap = {};
    try {
      cur = await loadChange();
    } catch {
      // beschädigt: Rohtext sichern (nie blind überschreiben), dann neu beginnen – die Kette findet die benutzten Adressen wieder
      const old = await readRaw().catch(() => null);
      if (old) await store().set(KEY + '_corrupt_backup', old).catch(() => {});
    }
    const old = cur[chainId] ?? 0;
    if (next <= old) return old;
    const merged: ChangeMap = { ...cur };
    // Platz knapp: eine ANDERE (kleinste) Kette verdrängen, nie die neue – ihre Adressen findet die Ketten-Suche ohnehin wieder
    if (!(chainId in merged) && Object.keys(merged).length >= MAX_CHAINS) {
      const victim = Object.keys(merged).sort((a, b) => merged[a] - merged[b])[0];
      delete merged[victim];
    }
    merged[chainId] = next;
    await writeRaw(JSON.stringify(merged));
    return next;
  });
}
