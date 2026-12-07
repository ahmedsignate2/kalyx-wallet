/**
 * PARRAINAGE (2026-12) — règles pures, testables sans Cloudflare.
 *
 * Le programme ne verse jamais d'argent : il baisse la commission Kalyx des swaps.
 *  - Filleul : premier swap sans commission jusqu'à 100 $, puis -50 % pendant 30 jours.
 *  - Parrain : un ami est « actif » dès 20 $ de swaps cumulés ; chaque ami actif
 *    donne 1 mois à -50 % (mois mis bout à bout, 12 au plus). 10 amis actifs :
 *    0,10 % à vie ; 25 : 0,05 % à vie.
 * Le taux appliqué est le plus bas de ceux auxquels le wallet a droit.
 *
 * Le code d'un wallet est dérivé de son adresse, comme dans l'app (lib/referral.ts) :
 * les deux calculs DOIVENT rester identiques.
 */
export const REF_ALPHABET = '23456789ABCDEFGHJKMNPQRSTUVWXYZ';
export const REF_CODE_LEN = 7;
const CODE_RE = new RegExp(`^[${REF_ALPHABET}]{${REF_CODE_LEN}}$`);
export const isCode = (c: unknown): c is string => typeof c === 'string' && CODE_RE.test(c);

export const DAY = 86_400_000;
export const MONTH = 30 * DAY;
export const ACTIVE_USD = 20;
export const FIRST_FREE_USD = 100;
export const REFEREE_DAYS = 30;
export const MAX_MONTHS = 12;
/** Nouveaux filleuls acceptés par parrain et par jour : freine la fabrique de faux comptes. */
export const MAX_NEW_REFEREES_PER_DAY = 5;
/** Programme Jupiter v6 : un swap Solana de Kalyx l'appelle. */
export const JUPITER_PROGRAM = 'JUP6LkbZbjS1jKKwapdHNy74zcZ3tLUZoi5QNyVTaV4';
export const LIFETIME: { friends: number; bps: number }[] = [
  { friends: 10, bps: 10 },
  { friends: 25, bps: 5 },
];

/** Clé d'identité d'une adresse (même normalisation que le calcul du code). */
export const addrKey = (a: string) => a.trim().toLowerCase();

/** EVM 0x…, Solana base58, Bitcoin, TON : bornes larges, le contrôle fin est on-chain. */
const ADDRESS_RE = /^[A-Za-z0-9:_-]{26,90}$/;
export const isAddress = (a: unknown): a is string => typeof a === 'string' && ADDRESS_RE.test(a.trim());

/** Identifiant d'installation envoyé par l'app (aléatoire, stocké sur l'appareil). */
export const isDeviceId = (d: unknown): d is string => typeof d === 'string' && /^[A-Za-z0-9-]{16,64}$/.test(d);

export async function codeFor(address: string): Promise<string> {
  const h = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`kalyx-ref:${addrKey(address)}`)));
  let out = '';
  for (let i = 0; i < REF_CODE_LEN; i++) out += REF_ALPHABET[h[i] % REF_ALPHABET.length];
  return out;
}

export type RefFacts = {
  standardBps: number;
  /** Filleul : date de saisie du code, et nombre de swaps déjà comptés. */
  redeemedAt: number | null;
  swapCount: number;
  /** Premier swap gratuit déjà utilisé (même sur un réseau que le relais ne vérifie pas). */
  freeUsed?: boolean;
  /** Parrain : date d'activation de chacun de ses amis actifs. */
  activations: number[];
};

export type RefRate = {
  bps: number;
  standardBps: number;
  lifetimeBps: number;
  /** Fin de la remise de -50 % en cours (ms), ou null. */
  discountUntil: number | null;
  /** Le prochain swap (jusqu'à 100 $) est sans commission. */
  firstFree: boolean;
};

/** Fin des mois à -50 % du parrain : un mois par ami actif, à la suite, 12 au plus. */
export function referrerUntil(activations: number[]): number | null {
  const acts = [...activations].sort((a, b) => a - b).slice(0, MAX_MONTHS);
  let until = 0;
  for (const t of acts) until = Math.max(until, t) + MONTH;
  return acts.length ? until : null;
}

export function lifetimeBps(standardBps: number, friends: number): number {
  let bps = standardBps;
  for (const t of LIFETIME) if (friends >= t.friends) bps = Math.min(bps, t.bps);
  return bps;
}

/** Taux d'un wallet à l'instant `now` (pur). `usd` : montant du swap à venir, s'il est connu. */
export function rateFor(f: RefFacts, now: number, usd?: number): RefRate {
  const half = Math.round(f.standardBps / 2);
  const life = lifetimeBps(f.standardBps, f.activations.length);
  let bps = life;
  let discountUntil: number | null = null;

  const rUntil = referrerUntil(f.activations);
  if (rUntil && now < rUntil) {
    bps = Math.min(bps, half);
    discountUntil = rUntil;
  }
  const firstFree = f.redeemedAt !== null && f.swapCount === 0 && !f.freeUsed;
  if (f.redeemedAt !== null) {
    const until = f.redeemedAt + REFEREE_DAYS * DAY;
    if (now < until) {
      bps = Math.min(bps, half);
      discountUntil = Math.max(discountUntil ?? 0, until);
    }
  }
  if (firstFree && (usd === undefined || usd <= FIRST_FREE_USD)) bps = 0;
  return { bps, standardBps: f.standardBps, lifetimeBps: life, discountUntil, firstFree };
}

/** Économie d'un swap, en dollars. */
export const savedOn = (usd: number, standardBps: number, appliedBps: number) => Math.max(0, (usd * (standardBps - appliedBps)) / 10_000);

export type SwapReport = { address: string; chain: 'evm' | 'solana'; chainId: number | null; tx: string; usd: number };

/** Valide un rapport de swap envoyé par l'app (le tx est ensuite vérifié on-chain). */
export function parseSwapReport(input: unknown): { ok: true; value: SwapReport } | { ok: false; error: string } {
  if (!input || typeof input !== 'object') return { ok: false, error: 'bad body' };
  const i = input as Record<string, unknown>;
  if (!isAddress(i.address)) return { ok: false, error: 'bad address' };
  const chain = i.chain;
  if (chain !== 'evm' && chain !== 'solana') return { ok: false, error: 'unsupported chain' };
  const tx = typeof i.tx === 'string' ? i.tx.trim() : '';
  if (chain === 'evm' ? !/^0x[0-9a-fA-F]{64}$/.test(tx) : !/^[1-9A-HJ-NP-Za-km-z]{64,90}$/.test(tx)) return { ok: false, error: 'bad tx' };
  const chainId = chain === 'evm' ? Number(i.chainId) : null;
  if (chain === 'evm' && !(Number.isInteger(chainId) && (chainId as number) > 0)) return { ok: false, error: 'bad chainId' };
  const usd = Number(i.usd);
  if (!Number.isFinite(usd) || usd < 0 || usd > 1_000_000) return { ok: false, error: 'bad usd' };
  return { ok: true, value: { address: i.address.trim(), chain, chainId, tx, usd: Math.round(usd * 100) / 100 } };
}

/** Adresse raccourcie pour la liste des amis (jamais l'adresse complète d'un tiers). */
export const maskAddress = (a: string) => (a.length > 12 ? `${a.slice(0, 6)}…${a.slice(-4)}` : a);

/** Migrations ajoutées après coup : une erreur « duplicate column » veut dire déjà faite. */
export const MIGRATIONS = [`ALTER TABLE ref_links ADD COLUMN free_used_at INTEGER`];

/** Schéma D1 (idempotent). */
export const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS ref_codes (code TEXT PRIMARY KEY, address TEXT NOT NULL UNIQUE, created_at INTEGER NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS ref_links (address TEXT PRIMARY KEY, code TEXT NOT NULL, referrer TEXT NOT NULL, device TEXT NOT NULL UNIQUE, created_at INTEGER NOT NULL, volume_usd REAL NOT NULL DEFAULT 0, activated_at INTEGER)`,
  `CREATE INDEX IF NOT EXISTS ref_links_referrer ON ref_links (referrer)`,
  `CREATE TABLE IF NOT EXISTS ref_swaps (tx TEXT PRIMARY KEY, address TEXT NOT NULL, usd REAL NOT NULL, standard_bps INTEGER NOT NULL, applied_bps INTEGER NOT NULL, created_at INTEGER NOT NULL)`,
  `CREATE INDEX IF NOT EXISTS ref_swaps_address ON ref_swaps (address)`,
  // Appareils d'où un wallet a ouvert son code : un filleul venu du même appareil que son parrain est refusé.
  `CREATE TABLE IF NOT EXISTS ref_devices (address TEXT NOT NULL, device TEXT NOT NULL, first_seen INTEGER NOT NULL, PRIMARY KEY (address, device))`,
  `CREATE INDEX IF NOT EXISTS ref_devices_device ON ref_devices (device)`,
];
