/**
 * OBSERVATEUR RÉSEAU (audit de développement) : chaque requête sortante est
 * notée — hôte, chemin, statut, durée — et SIGNALÉE si elle transporte une
 * adresse du wallet (fuite de confidentialité possible vers un tiers).
 * Rien n'est envoyé nulle part : un tampon en mémoire, lu par l'écran d'audit.
 * Les valeurs des paramètres et les corps ne sont jamais gardés.
 */
export interface NetEntry {
  at: number;
  method: string;
  host: string;
  /** Chemin sans valeurs de paramètres (?a=…&b=…). */
  path: string;
  status: number | 'error';
  ms: number;
  /** La requête (URL ou corps) contenait une adresse du wallet. */
  carriesAddress: boolean;
}

const MAX = 400;
const entries: NetEntry[] = [];
let installed = false;
let addresses: () => string[] = () => [];

export const netEntries = (): NetEntry[] => entries.slice();
export const clearNetEntries = () => { entries.length = 0; };

function shape(url: string): { host: string; path: string } {
  try {
    const u = new URL(url);
    const keys = [...u.searchParams.keys()];
    return { host: u.host, path: `${u.pathname}${keys.length ? `?${keys.map((k) => `${k}=…`).join('&')}` : ''}` };
  } catch {
    return { host: '?', path: '?' };
  }
}

/** Contient une adresse du wallet ? (comparaison insensible à la casse pour les adresses EVM). */
export function carriesAddress(text: string, list: string[]): boolean {
  if (!text) return false;
  const low = text.toLowerCase();
  return list.some((a) => a.length >= 26 && (text.includes(a) || low.includes(a.toLowerCase())));
}

export function installNetWatch(getAddresses: () => string[]): void {
  if (installed || typeof globalThis.fetch !== 'function') return;
  installed = true;
  addresses = getAddresses;
  const original = globalThis.fetch.bind(globalThis);
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : (input as Request).url;
    const method = (init?.method ?? (input as Request)?.method ?? 'GET').toUpperCase();
    const body = typeof init?.body === 'string' ? init.body : '';
    const started = Date.now();
    const { host, path } = shape(url);
    const leak = carriesAddress(url, addresses()) || carriesAddress(body, addresses());
    const push = (status: NetEntry['status']) => {
      entries.push({ at: started, method, host, path, status, ms: Date.now() - started, carriesAddress: leak });
      if (entries.length > MAX) entries.splice(0, entries.length - MAX);
    };
    try {
      const res = await original(input as RequestInfo, init);
      push(res.status);
      return res;
    } catch (e) {
      push('error');
      throw e;
    }
  }) as typeof fetch;
}
