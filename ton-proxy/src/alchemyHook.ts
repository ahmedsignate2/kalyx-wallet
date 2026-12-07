/**
 * Webhooks Alchemy « Address Activity » : le réseau prévient le relais dès qu'une adresse suivie reçoit
 * un transfert, au lieu d'interroger la chaîne toutes les minutes.
 *
 * Module pur (aucun accès réseau ni base) : analyse de la configuration, vérification de la signature,
 * lecture de la charge utile, corps des appels qui tiennent la liste d'adresses à jour.
 */
import { ALCHEMY_SLUGS } from './rpc.ts';
import { KNOWN_ERC20_BY_CHAIN } from '../../src/domain/tokens/knownTokens.ts';

export type Hook = { slug: string; id: string; key: string };

/** Les adresses d'un webhook sont mises à jour par cette API (jeton Notify dans `X-Alchemy-Token`). */
export const UPDATE_ADDRESSES_URL = 'https://dashboard.alchemy.com/api/update-webhook-addresses';

/** Au plus autant d'adresses par appel : le reste passera au prochain enregistrement. */
export const MAX_ADDRESSES_PER_CALL = 100;

/** Charge utile maximale acceptée (un bloc très chargé reste très en dessous). */
export const MAX_HOOK_BYTES = 1_000_000;

/** Un webhook couvre un seul réseau : sécurité de rattrapage, l'interrogation reste mais bien plus rare. */
export const SAFETY_EVERY_MS = 20 * 60 * 1000;

/**
 * `ALCHEMY_HOOKS` : `{"eth-mainnet":{"id":"wh_…","key":"…"},"base-mainnet":{…}}`.
 * Les entrées invalides (réseau inconnu, test, champs manquants) sont ignorées.
 */
export function parseHooks(raw: string | undefined): Hook[] {
  if (!raw) return [];
  let obj: unknown;
  try {
    obj = JSON.parse(raw);
  } catch {
    return [];
  }
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return [];
  const out: Hook[] = [];
  for (const [slug, v] of Object.entries(obj as Record<string, unknown>)) {
    if (!(slug in ALCHEMY_SLUGS) || /sepolia|testnet/.test(slug)) continue;
    const { id, key } = (v ?? {}) as Record<string, unknown>;
    if (typeof id !== 'string' || !/^[A-Za-z0-9_-]{6,64}$/.test(id)) continue;
    if (typeof key !== 'string' || key.length < 8 || key.length > 200) continue;
    out.push({ slug, id, key });
  }
  return out;
}

const hex = (buf: ArrayBuffer): string => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');

/** HMAC-SHA256 du corps brut avec la clé de signature du webhook, en hexadécimal. */
export async function hookSignature(body: string, key: string): Promise<string> {
  const k = await crypto.subtle.importKey('raw', new TextEncoder().encode(key), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return hex(await crypto.subtle.sign('HMAC', k, new TextEncoder().encode(body)));
}

/** Comparaison en temps constant de deux chaînes hexadécimales. */
export function sameHex(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}

export async function verifyHook(body: string, signature: string | null, key: string): Promise<boolean> {
  if (!signature) return false;
  return sameHex((await hookSignature(body, key)).toLowerCase(), signature.trim().toLowerCase());
}

/** Identifiant du webhook, lu avant la vérification de signature (il sert seulement à retrouver la clé). */
export function hookIdOf(payload: unknown): string | null {
  const id = (payload as { webhookId?: unknown } | null)?.webhookId;
  return typeof id === 'string' ? id : null;
}

export type HookReceipt = { block: number | null; to: string[] };

/**
 * Adresses qui REÇOIVENT quelque chose qui mérite une notification : monnaie native (valeur > 0) ou jeton
 * connu du réseau. Les jetons inconnus sont presque toujours des envois indésirables et ne comptent pas.
 */
export function parseHookReceipts(slug: string, payload: unknown): HookReceipt {
  const event = (payload as { event?: { activity?: unknown } } | null)?.event;
  const list = event?.activity;
  const to = new Set<string>();
  let block: number | null = null;
  if (!Array.isArray(list)) return { block, to: [] };
  const known = new Set((KNOWN_ERC20_BY_CHAIN[ALCHEMY_SLUGS[slug]] ?? []).map((a) => a.toLowerCase()));
  for (const a of list) {
    const x = a as { toAddress?: unknown; category?: unknown; value?: unknown; blockNum?: unknown; rawContract?: { address?: unknown } };
    if (typeof x.toAddress !== 'string' || !/^0x[0-9a-fA-F]{40}$/.test(x.toAddress)) continue;
    if (typeof x.blockNum === 'string' && /^0x[0-9a-fA-F]{1,16}$/.test(x.blockNum)) {
      const n = parseInt(x.blockNum, 16);
      if (block == null || n > block) block = n;
    }
    if (!(typeof x.value === 'number' && x.value > 0)) continue;
    const cat = x.category;
    if (cat === 'external' || cat === 'internal') to.add(x.toAddress.toLowerCase());
    else if ((cat === 'token' || cat === 'erc20') && known.has(String(x.rawContract?.address ?? '').toLowerCase())) to.add(x.toAddress.toLowerCase());
  }
  return { block, to: [...to] };
}

/** Corps de l'appel qui ajoute ou retire des adresses (l'opération est idempotente côté Alchemy). */
export function updateAddressesBody(webhookId: string, add: string[], remove: string[]): string {
  return JSON.stringify({ webhook_id: webhookId, addresses_to_add: add.slice(0, MAX_ADDRESSES_PER_CALL), addresses_to_remove: remove.slice(0, MAX_ADDRESSES_PER_CALL) });
}

/** Le curseur de l'interrogation ne recule jamais : un transfert déjà notifié par webhook ne l'est pas deux fois. */
export const nextCursor = (current: string | null, block: number | null): { cursor: string | null; fresh: boolean } => {
  if (block == null) return { cursor: current, fresh: false };
  const cur = current == null || current === '' ? null : Number(current);
  if (cur != null && Number.isFinite(cur) && block <= cur) return { cursor: current, fresh: false };
  return { cursor: String(block), fresh: true };
};
