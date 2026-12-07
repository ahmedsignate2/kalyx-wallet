/**
 * PARRAINAGE (2026-12) — remise sur la commission de swap, jamais d'argent versé.
 *
 * - Filleul : premier swap sans commission jusqu'à 100 $, puis -50 % pendant 30 jours.
 * - Parrain : un ami devient « actif » dès 20 $ de swaps ; chaque ami actif donne
 *   1 mois à -50 % (12 au plus, mis bout à bout) ; 10 amis actifs : 0,10 % à vie ;
 *   25 : 0,05 % à vie.
 *
 * Le relais (Cloudflare, D1) fait autorité : il garde les liens parrain → filleul,
 * vérifie chaque swap sur la blockchain et calcule le taux. L'app lit ce taux et
 * l'applique aux devis (src/domain/swap/feeRate.ts).
 *
 * Le code est dérivé de l'adresse du wallet : même calcul que le relais
 * (ton-proxy/src/referral.ts), les deux DOIVENT rester identiques.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import { sha256 } from '@noble/hashes/sha2';
import { bytesToHex, utf8ToBytes } from '@noble/hashes/utils';
import { create } from 'zustand';
import { DOWNLOAD_URL } from './appLinks';
import { TON_PROXY_URL } from '../src/domain/chains/ton/tonProxy';
import { getRandomBytes } from '../src/crypto/random';
import { Platform } from 'react-native';
import * as Application from 'expo-application';
import { kalyxFeeBps, setKalyxFeeBps, STANDARD_FEE_BPS } from '../src/domain/swap/feeRate';

export const RELAY_BASE = (process.env.EXPO_PUBLIC_KALYX_RELAY_URL || process.env.EXPO_PUBLIC_RAMP_PROXY_URL || TON_PROXY_URL || '').replace(/\/+$/, '');
const BASE = RELAY_BASE;

/** Alphabet sans 0/O/1/I/L : un code se dicte sans erreur. */
const ALPHABET = '23456789ABCDEFGHJKMNPQRSTUVWXYZ';
export const REF_CODE_LEN = 7;
const CODE_RE = new RegExp(`^[${ALPHABET}]{${REF_CODE_LEN}}$`);

/** Code de parrainage d'une adresse (pur, déterministe). */
export function referralCode(address: string): string {
  const h = sha256(utf8ToBytes(`kalyx-ref:${address.trim().toLowerCase()}`));
  let out = '';
  for (let i = 0; i < REF_CODE_LEN; i++) out += ALPHABET[h[i] % ALPHABET.length];
  return out;
}

/** Normalise une saisie (espaces, tirets, minuscules). */
export function normalizeCode(raw: string): string {
  return raw.toUpperCase().replace(/[\s-]/g, '');
}

export const isReferralCode = (c: string) => CODE_RE.test(c);

/**
 * Code Kalyx dans un texte copié : « Kalyx CODE » (page de téléchargement), un lien
 * `?ref=CODE`, ou le code seul. Jamais un mot quelconque de 7 lettres (« ADRESSE »).
 */
export function findReferralCode(text: string): string | null {
  const t = text.trim();
  const m = t.match(/(?:kalyx\s+|[?&]ref=)([a-z0-9-]{7,9})(?![a-z0-9])/i) ?? (/^[a-z0-9-]{7,9}$/i.test(t) ? [t, t] : null);
  if (!m) return null;
  const c = normalizeCode(m[1]);
  return c.length === REF_CODE_LEN && isReferralCode(c) ? c : null;
}

export function referralLink(code: string): string {
  return `${DOWNLOAD_URL}?ref=${code}`;
}

/** Adresse qui porte le parrainage d'un compte : EVM d'abord, sinon Solana, sinon Bitcoin. */
export function referralAddress(a: { evmAddress?: string; solAddress?: string; btcAddress?: string } | null | undefined): string {
  return a?.evmAddress || a?.solAddress || a?.btcAddress || '';
}

export type RefTier = { friends: number; labelKey: 'refTier1' | 'refTier3' | 'refTier5' | 'refTier10' | 'refTier25'; /** Taux payé débloqué par ce palier (points de base), s'il en change un. */ bps?: number };
export const REF_TIERS: RefTier[] = [
  { friends: 1, labelKey: 'refTier1', bps: Math.round(STANDARD_FEE_BPS / 2) },
  { friends: 3, labelKey: 'refTier3', bps: Math.round(STANDARD_FEE_BPS / 2) },
  { friends: 5, labelKey: 'refTier5', bps: Math.round(STANDARD_FEE_BPS / 2) },
  { friends: 10, labelKey: 'refTier10', bps: 10 },
  { friends: 25, labelKey: 'refTier25', bps: 5 },
];

/** Avantages débloqués (affichés dans l'app, sans rien à vérifier côté relais). */
export const AMBASSADOR_FRIENDS = 3;
export const BETA_FRIENDS = 5;
export const GOLD_FRIENDS = 10;
export const PRIORITY_FRIENDS = 25;

/** Palier suivant à atteindre (null quand tout est débloqué). */
export const nextTier = (friends: number) => REF_TIERS.find((t) => friends < t.friends) ?? null;

/** Points de base → « 0,15 % ». */
export const fmtBps = (bps: number) => `${(bps / 100).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} %`;

/** Réponse du relais (GET /referral/status). */
export type RefStatus = {
  code: string;
  redeemed: string | null;
  activeFriends: number;
  pendingFriends: number;
  savedUsd: number;
  bps: number;
  standardBps: number;
  lifetimeBps: number;
  discountUntil: number | null;
  firstFree: boolean;
  /** Le code d'un ami peut encore être saisi (pas de parrain, aucun swap compté). */
  canRedeem?: boolean;
  /** Filleuls, adresse masquée par le relais. */
  friends?: { address: string; active: boolean; since: number }[];
};

export type RedeemError = 'unknown' | 'own' | 'used' | 'swapped' | 'network';

export async function api<T>(path: string, init?: RequestInit): Promise<{ ok: true; data: T } | { ok: false; status: number; error: string }> {
  if (!BASE) return { ok: false, status: 0, error: 'no relay' };
  try {
    const res = await fetch(`${BASE}${path}`, { ...init, headers: { accept: 'application/json', ...(init?.body ? { 'content-type': 'application/json' } : {}) } });
    const body = (await res.json().catch(() => null)) as (T & { error?: string }) | null;
    if (!res.ok || !body) return { ok: false, status: res.status, error: body?.error ?? 'error' };
    return { ok: true, data: body };
  } catch {
    return { ok: false, status: 0, error: 'network' };
  }
}

const KEY = 'kalyx.referral.v2';
const DEVICE_KEY = 'kalyx.device.v1';
/** Dernier statut connu par adresse : rien ne « recommence » après une mise à jour,
 * une OTA ou un relais injoignable (le relais reste la référence dès qu'il répond). */
const STATUS_KEY = 'kalyx.referral.status.v1';

async function readStatusCache(): Promise<Record<string, RefStatus>> {
  try {
    const v = JSON.parse((await AsyncStorage.getItem(STATUS_KEY)) ?? '{}');
    return v && typeof v === 'object' ? (v as Record<string, RefStatus>) : {};
  } catch {
    return {};
  }
}
async function writeStatusCache(address: string, st: RefStatus) {
  const all = await readStatusCache();
  all[address.toLowerCase()] = st;
  const keys = Object.keys(all);
  for (const k of keys.slice(0, Math.max(0, keys.length - 10))) delete all[k];
  await AsyncStorage.setItem(STATUS_KEY, JSON.stringify(all)).catch(() => {});
}
type Persisted = { registered: string[]; /** Adresses ouvertes AVEC l'appareil déclaré au relais (versions récentes). */ deviced: string[]; firstFreeUsed: string[] };

async function readPersisted(): Promise<Persisted> {
  try {
    const p = JSON.parse((await AsyncStorage.getItem(KEY)) ?? '{}') as Partial<Persisted>;
    return { registered: Array.isArray(p.registered) ? p.registered : [], deviced: Array.isArray(p.deviced) ? p.deviced : [], firstFreeUsed: Array.isArray(p.firstFreeUsed) ? p.firstFreeUsed : [] };
  } catch {
    return { registered: [], deviced: [], firstFreeUsed: [] };
  }
}
const writePersisted = (p: Persisted) => AsyncStorage.setItem(KEY, JSON.stringify(p)).catch(() => {});

/** Identifiant de l'appareil : un code par appareil neuf. Android ID / identifiant
 * fournisseur iOS quand ils existent (ils survivent à une réinstallation), sinon
 * un identifiant aléatoire gardé sur l'appareil. Jamais envoyé en clair : haché. */
export async function deviceId(): Promise<string> {
  try {
    const hw = Platform.OS === 'android' ? Application.getAndroidId() : Platform.OS === 'ios' ? await Application.getIosIdForVendorAsync() : null;
    if (hw) return `h-${bytesToHex(sha256(utf8ToBytes(`kalyx-device:${hw}`))).slice(0, 40)}`;
  } catch { /* module absent (web) : identifiant local */ }
  try {
    const have = await AsyncStorage.getItem(DEVICE_KEY);
    if (have && /^[A-Za-z0-9-]{16,64}$/.test(have)) return have;
  } catch { /* on en crée un */ }
  const id = bytesToHex(getRandomBytes(16));
  await AsyncStorage.setItem(DEVICE_KEY, id).catch(() => {});
  return id;
}

type State = {
  address: string;
  status: RefStatus | null;
  loading: boolean;
  /** Premier swap gratuit déjà consommé sur cet appareil (swap non vérifiable, TON par ex.). */
  firstFreeUsed: boolean;
  /** Synchronise le wallet actif : publie son code, lit son statut, applique son taux. */
  sync: (address: string) => Promise<void>;
  redeem: (code: string) => Promise<RedeemError | null>;
  /** Taux à appliquer à un swap de ce montant (USD, s'il est connu), et l'applique. */
  applyRate: (usd?: number) => number;
  /** Déclare un swap envoyé (vérifié on-chain par le relais), sans jamais bloquer l'app. */
  reportSwap: (s: { address: string; family: string; chainId?: number; tx: string; usd: number; feeApplied?: number }) => void;
};

/** Taux payé hors premier swap gratuit (même règle que le relais). */
function paidBps(s: RefStatus, now = Date.now()): number {
  const half = Math.round(s.standardBps / 2);
  return s.discountUntil && now < s.discountUntil ? Math.min(s.lifetimeBps, half) : s.lifetimeBps;
}

/** Signale au relais que la gratuité du premier swap est prise. */
async function consume(address: string) {
  const r = await api<RefStatus>('/referral/consume', { method: 'POST', body: JSON.stringify({ address, device: await deviceId() }) });
  if (!r.ok) return;
  void writeStatusCache(address, r.data);
  if (useReferral.getState().address === address) {
    useReferral.setState({ status: r.data });
    useReferral.getState().applyRate();
  }
}

export const useReferral = create<State>((set, get) => ({
  address: '',
  status: null,
  loading: false,
  firstFreeUsed: false,

  sync: async (address) => {
    if (!address) return;
    if (get().address !== address) {
      const cached = (await readStatusCache())[address.toLowerCase()] ?? null;
      set({ address, status: cached });
      if (cached) get().applyRate();
      else setKalyxFeeBps(null);
    }
    set({ loading: true });
    const p = await readPersisted();
    set({ firstFreeUsed: p.firstFreeUsed.includes(address.toLowerCase()) });
    // Une fois par adresse ET avec l'appareil : le relais refuse qu'un filleul vienne de l'appareil de son parrain.
    if (!p.deviced.includes(address.toLowerCase())) {
      const r = await api<{ code: string }>('/referral/register', { method: 'POST', body: JSON.stringify({ address, device: await deviceId() }) });
      if (r.ok) void writePersisted({ ...p, registered: [...p.registered, address.toLowerCase()].slice(-20), deviced: [...p.deviced, address.toLowerCase()].slice(-20) });
    }
    const r = await api<RefStatus>(`/referral/status?address=${encodeURIComponent(address)}`);
    if (get().address !== address) return; // compte changé entre-temps
    if (r.ok) {
      set({ status: r.data });
      void writeStatusCache(address, r.data);
      // Gratuité déjà prise ici (réseau non vérifiable) mais pas encore notée par le relais.
      if (r.data.firstFree && get().firstFreeUsed) void consume(address);
    }
    set({ loading: false });
    get().applyRate();
  },

  redeem: async (code) => {
    const address = get().address;
    if (!address) return 'network';
    const r = await api<RefStatus>('/referral/redeem', { method: 'POST', body: JSON.stringify({ address, code, device: await deviceId() }) });
    if (r.ok) {
      set({ status: r.data });
      void writeStatusCache(address, r.data);
      get().applyRate();
      return null;
    }
    const map: Record<string, RedeemError> = { 'unknown code': 'unknown', 'own code': 'own', 'already referred': 'used', 'device used': 'used', 'same device': 'own', circular: 'used', 'already swapped': 'swapped' };
    return map[r.error] ?? 'network';
  },

  applyRate: (usd) => {
    const s = get().status;
    if (!s) {
      setKalyxFeeBps(null);
      return STANDARD_FEE_BPS;
    }
    const free = s.firstFree && !get().firstFreeUsed && (usd === undefined || usd <= 100);
    const bps = free ? 0 : paidBps(s);
    setKalyxFeeBps(bps);
    return bps;
  },

  reportSwap: ({ address, family, chainId, tx, usd, feeApplied }) => {
    const me = get().address;
    const s = get().status;
    // Premier swap gratuit consommé (taux 0 appliqué), même sur un réseau que le relais
    // ne vérifie pas : noté sur l'appareil ET au relais, pour qu'une réinstallation ne le rende pas.
    // Un échange or/ETH/BTC paie sa commission (premium.ts) : il ne consomme pas la gratuité.
    if (s?.firstFree && me && kalyxFeeBps() === 0 && !(feeApplied && feeApplied > 0)) {
      set({ firstFreeUsed: true });
      void readPersisted().then((p) => writePersisted({ ...p, firstFreeUsed: [...p.firstFreeUsed, me.toLowerCase()].slice(-20) }));
      void consume(me);
    }
    // Le relais compte les swaps signés par l'adresse du parrainage (EVM), ou par l'adresse Solana qui lui a été LIÉE
    // (deux signatures, voir walletLink.ts) : un échange Solana d'un wallet non lié n'est rattaché à personne.
    if (!me || (family !== 'evm' && family !== 'solana')) return;
    if (family === 'evm' && address.toLowerCase() !== me.toLowerCase()) return;
    const body = JSON.stringify({ address, chain: family, chainId, tx, usd: Math.round(usd * 100) / 100 });
    const attempt = async (n: number) => {
      const r = await api<RefStatus>('/referral/swap', { method: 'POST', body });
      if (r.ok) {
        if (get().address === me) set({ status: r.data });
        void writeStatusCache(me, r.data);
        get().applyRate();
      } else if (r.status === 409 && n < 4) {
        setTimeout(() => void attempt(n + 1), 20_000 * (n + 1)); // pas encore confirmé
      }
    };
    setTimeout(() => void attempt(0), 15_000);
  },
}));
