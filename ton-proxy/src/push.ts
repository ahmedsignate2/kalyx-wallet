/**
 * NOTIFICATIONS PUSH DE RÉCEPTION — règles pures, testables sans Cloudflare.
 *
 * L'app enregistre un jeton Expo Push et quelques adresses PUBLIQUES à surveiller.
 * Une tâche planifiée du relais cherche les transferts REÇUS depuis la dernière
 * vérification et envoie une notification.
 *
 * VIE PRIVÉE : le texte de la notification ne contient JAMAIS de montant, de jeton
 * ni d'adresse (il transite par les serveurs d'Expo et de Google) : seulement le
 * réseau. Le relais ne garde que : jeton, langue, (réseau, adresse, curseur).
 */
import { ALCHEMY_SLUGS } from './rpc.ts';
import { KNOWN_ERC20_BY_CHAIN } from '../../src/domain/tokens/knownTokens.ts';

export const EXPO_PUSH_URL = 'https://exp.host/--/api/v2/push/send';
/** Adresses surveillées par appareil : borne le coût (chaque adresse = des appels au fournisseur). */
export const MAX_WATCH = 8;
/** Appareils sans nouvelle depuis ce délai : oubliés (l'app se réinscrit à chaque ouverture). */
export const SUB_TTL_MS = 90 * 86_400_000;

export const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS push_subs (id TEXT PRIMARY KEY, token TEXT NOT NULL, lang TEXT NOT NULL, last_seen INTEGER NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS push_watch (sub_id TEXT NOT NULL, chain TEXT NOT NULL, address TEXT NOT NULL, cursor TEXT, checked INTEGER NOT NULL DEFAULT 0, since INTEGER, PRIMARY KEY (sub_id, chain, address))`,
  `CREATE INDEX IF NOT EXISTS push_watch_checked ON push_watch (checked)`,
  // Adresses réellement présentes dans un webhook Alchemy (ajoutées seulement une fois l'appel réussi).
  `CREATE TABLE IF NOT EXISTS push_hooked (chain TEXT NOT NULL, address TEXT NOT NULL, PRIMARY KEY (chain, address))`,
];

/** Bases créées avant l'ajout de `since` : la colonne s'ajoute, une erreur « existe déjà » est sans conséquence. */
export const MIGRATIONS = [`ALTER TABLE push_watch ADD COLUMN since INTEGER`];

export const isExpoToken = (t: unknown): t is string => typeof t === 'string' && /^Expo(?:nent)?PushToken\[[A-Za-z0-9_-]{10,60}\]$/.test(t);
const isEvm = (a: unknown): a is string => typeof a === 'string' && /^0x[0-9a-fA-F]{40}$/.test(a);
const isSol = (a: unknown): a is string => typeof a === 'string' && /^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(a);
const isBtc = (a: unknown): a is string => typeof a === 'string' && (/^bc1[a-z0-9]{20,90}$/.test(a) || /^[13][a-km-zA-HJ-NP-Z1-9]{25,34}$/.test(a));
const isTon = (a: unknown): a is string => typeof a === 'string' && (/^[A-Za-z0-9_-]{48}$/.test(a) || /^-?\d:[0-9a-fA-F]{64}$/.test(a));

export type Watch = { chain: string; address: string };
export type Registration = { token: string; lang: string; watch: Watch[] };

/** `chain` : slug Alchemy (`eth-mainnet`…) ou `solana-mainnet`. Les réseaux d'essai ne sont pas surveillés. */
export const isWatchedChain = (c: string): boolean => c === 'solana-mainnet' || c === 'ton-mainnet' || c === 'btc-mainnet' || (c in ALCHEMY_SLUGS && !/sepolia|testnet/.test(c));

export function parseRegistration(body: unknown): { ok: true; value: Registration } | { ok: false; error: string } {
  if (!body || typeof body !== 'object') return { ok: false, error: 'bad body' };
  const { token, lang, watch } = body as Record<string, unknown>;
  if (!isExpoToken(token)) return { ok: false, error: 'bad token' };
  if (!Array.isArray(watch) || watch.length > MAX_WATCH) return { ok: false, error: 'bad watch list' };
  const seen = new Set<string>();
  const out: Watch[] = [];
  for (const w of watch) {
    const { chain, address } = (w ?? {}) as Record<string, unknown>;
    if (typeof chain !== 'string' || !isWatchedChain(chain)) return { ok: false, error: 'bad chain' };
    const okAddr = chain === 'solana-mainnet' ? isSol(address) : chain === 'ton-mainnet' ? isTon(address) : chain === 'btc-mainnet' ? isBtc(address) : isEvm(address);
    if (!okAddr) return { ok: false, error: 'bad address' };
    const norm = chain === 'solana-mainnet' || chain === 'ton-mainnet' || chain === 'btc-mainnet' ? (address as string) : (address as string).toLowerCase();
    const k = `${chain}:${norm}`;
    if (seen.has(k)) continue;
    seen.add(k);
    out.push({ chain, address: norm });
  }
  const l = typeof lang === 'string' && /^[a-z]{2}$/.test(lang) ? lang : 'en';
  return { ok: true, value: { token, lang: l, watch: out } };
}

/* ── Texte de la notification : le réseau seulement, jamais de montant ─────── */

const TITLE = 'Kalyx';
const BODY: Record<string, string> = {
  en: 'New transfer received on {chain}.',
  fr: 'Nouveau transfert reçu sur {chain}.',
  es: 'Nueva transferencia recibida en {chain}.',
  pt: 'Nova transferência recebida na {chain}.',
  de: 'Neue Überweisung auf {chain} erhalten.',
  it: 'Nuovo trasferimento ricevuto su {chain}.',
  nl: 'Nieuwe overboeking ontvangen op {chain}.',
  pl: 'Nowy przelew odebrany w sieci {chain}.',
  tr: '{chain} ağında yeni bir transfer alındı.',
  ru: 'Новый перевод получен в сети {chain}.',
  ar: 'تم استلام تحويل جديد على {chain}.',
  hi: '{chain} पर नया ट्रांसफ़र प्राप्त हुआ।',
  zh: '在 {chain} 上收到新的转账。',
  ja: '{chain} で新しい受け取りがあります。',
  ko: '{chain}에서 새 입금이 도착했습니다.',
};

const CHAIN_LABEL: Record<string, string> = {
  'solana-mainnet': 'Solana', 'ton-mainnet': 'TON', 'btc-mainnet': 'Bitcoin', 'eth-mainnet': 'Ethereum', 'bnb-mainnet': 'BNB Chain', 'polygon-mainnet': 'Polygon',
  'base-mainnet': 'Base', 'arb-mainnet': 'Arbitrum', 'opt-mainnet': 'Optimism', 'avax-mainnet': 'Avalanche',
};
export const chainLabel = (slug: string): string => CHAIN_LABEL[slug] ?? slug.replace(/-mainnet$/, '');

export type PushMessage = { to: string; title: string; body: string; sound: null; priority: 'high'; channelId: string; data: { kind: 'received' } };

export function receivedMessage(token: string, lang: string, chains: string[]): PushMessage {
  const names = [...new Set(chains.map(chainLabel))].join(', ');
  return { to: token, title: TITLE, body: (BODY[lang] ?? BODY.en).replace('{chain}', names), sound: null, priority: 'high', channelId: 'default', data: { kind: 'received' } };
}

export const chunk = <T>(list: T[], n: number): T[][] => {
  const out: T[][] = [];
  for (let i = 0; i < list.length; i += n) out.push(list.slice(i, i + n));
  return out;
};

/** Jetons que le serveur d'Expo dit définitivement hors service (appli désinstallée) : à oublier. */
export function deadTokens(messages: { to: string }[], reply: unknown): string[] {
  const data = (reply as { data?: unknown } | null)?.data;
  if (!Array.isArray(data)) return [];
  const out: string[] = [];
  data.forEach((r, i) => {
    const x = r as { status?: string; details?: { error?: string } };
    if (x?.status === 'error' && x.details?.error === 'DeviceNotRegistered' && messages[i]) out.push(messages[i].to);
  });
  return out;
}

/* ── EVM : transferts reçus depuis un bloc ─────────────────────────────────── */

export const evmHeadBody = JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'eth_blockNumber', params: [] });

export function evmTransfersBody(address: string, fromBlock: number): string {
  return JSON.stringify({
    jsonrpc: '2.0', id: 2, method: 'alchemy_getAssetTransfers',
    params: [{ toAddress: address, fromBlock: `0x${Math.max(0, fromBlock).toString(16)}`, category: ['external', 'erc20'], excludeZeroValue: true, withMetadata: true, maxCount: '0xa', order: 'desc' }],
  });
}

/**
 * À la PREMIÈRE vérification d'une adresse on remonte d'une dizaine de minutes (en blocs) : un transfert
 * envoyé juste après l'activation, avant ce premier passage, serait sinon perdu. Seuls les transferts
 * postérieurs à l'inscription (`since`) comptent.
 */
export const LOOKBACK_BLOCKS: Record<string, number> = {
  'eth-mainnet': 60, 'bnb-mainnet': 250, 'polygon-mainnet': 300, 'base-mainnet': 300, 'arb-mainnet': 2400,
  'opt-mainnet': 300, 'avax-mainnet': 300,
};
export const lookbackBlocks = (slug: string): number => LOOKBACK_BLOCKS[slug] ?? 300;

export const parseHex = (v: unknown): number | null => (typeof v === 'string' && /^0x[0-9a-fA-F]{1,16}$/.test(v) ? parseInt(v, 16) : null);

/**
 * Transferts REÇUS qui méritent une notification : monnaie native (valeur > 0) ou un
 * jeton CONNU du réseau — les jetons inconnus sont presque toujours des envois
 * indésirables (« airdrops » de spam), qu'on ne notifie pas.
 */
export function countEvmReceived(slug: string, address: string, reply: unknown, sinceMs = 0): number {
  const transfers = (reply as { result?: { transfers?: unknown } } | null)?.result?.transfers;
  if (!Array.isArray(transfers)) return 0;
  const known = new Set((KNOWN_ERC20_BY_CHAIN[ALCHEMY_SLUGS[slug]] ?? []).map((a) => a.toLowerCase()));
  let n = 0;
  for (const t of transfers) {
    const x = t as { to?: string; category?: string; value?: number | null; rawContract?: { address?: string | null }; metadata?: { blockTimestamp?: string } };
    if ((x.to ?? '').toLowerCase() !== address.toLowerCase()) continue;
    if (sinceMs > 0) {
      const at = Date.parse(x.metadata?.blockTimestamp ?? '');
      if (!(at >= sinceMs)) continue;
    }
    if (!(typeof x.value === 'number' && x.value > 0)) continue;
    if (x.category === 'external') n += 1;
    else if (x.category === 'erc20' && known.has((x.rawContract?.address ?? '').toLowerCase())) n += 1;
  }
  return n;
}

/* ── Solana : signatures nouvelles, puis ce qui est vraiment REÇU ──────────── */

export function solSigsBody(address: string, until: string | null, limit: number): string {
  return JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'getSignaturesForAddress', params: [address, { limit, commitment: 'confirmed', ...(until ? { until } : {}) }] });
}

/**
 * Signatures réussies, de la plus récente à la plus ancienne ; `newest` = la plus récente (même en échec : le curseur
 * avance). `sinceMs` : ne garde que celles postérieures à l'inscription (première vérification).
 */
export function parseSolSigs(reply: unknown, sinceMs = 0): { newest: string | null; ok: string[] } {
  const list = (reply as { result?: unknown } | null)?.result;
  if (!Array.isArray(list) || !list.length) return { newest: null, ok: [] };
  const rows = list as { signature?: string; err?: unknown; blockTime?: number | null }[];
  const recent = (r: { blockTime?: number | null }) => sinceMs <= 0 || (typeof r.blockTime === 'number' && r.blockTime * 1000 >= sinceMs);
  return { newest: rows[0]?.signature ?? null, ok: rows.filter((r) => r.err == null && typeof r.signature === 'string' && recent(r)).map((r) => r.signature as string) };
}

export function solTxBody(signature: string): string {
  return JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'getTransaction', params: [signature, { encoding: 'jsonParsed', commitment: 'confirmed', maxSupportedTransactionVersion: 1 }] });
}

/** Jetons Solana qu'on notifie (USDC, USDT, XAUt0) : les autres sont du bruit. wSOL n'y est pas : mouvement interne des échanges. */
const SOL_MINTS = new Set([
  'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v',
  'Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB',
  'AymATz4TCL9sWNEEV9Kvyz45CHVhDZ6kUgjTJPzLpU9P',
]);
/** SOL reçu en dessous de ce seuil (0,0001) : poussière d'attaque, pas un transfert. */
export const SOL_DUST_LAMPORTS = 100_000;

/** La transaction a-t-elle AUGMENTÉ le solde de `owner` (SOL au-dessus du seuil, ou jeton connu) ? */
export function solReceived(owner: string, reply: unknown): boolean {
  const tx = (reply as { result?: unknown } | null)?.result as
    | { meta?: { err?: unknown; preBalances?: number[]; postBalances?: number[]; preTokenBalances?: TokBal[]; postTokenBalances?: TokBal[] }; transaction?: { message?: { accountKeys?: ({ pubkey?: string } | string)[] } } }
    | null
    | undefined;
  if (!tx?.meta || tx.meta.err != null) return false;
  const keys = (tx.transaction?.message?.accountKeys ?? []).map((k) => (typeof k === 'string' ? k : k?.pubkey ?? ''));
  const i = keys.indexOf(owner);
  if (i >= 0) {
    const gain = (tx.meta.postBalances?.[i] ?? 0) - (tx.meta.preBalances?.[i] ?? 0);
    if (gain >= SOL_DUST_LAMPORTS) return true;
  }
  const amount = (list: TokBal[] | undefined, mint: string) =>
    (list ?? []).filter((b) => b.owner === owner && b.mint === mint).reduce((a, b) => a + Number(b.uiTokenAmount?.amount ?? 0), 0);
  for (const mint of SOL_MINTS) {
    if (amount(tx.meta.postTokenBalances, mint) > amount(tx.meta.preTokenBalances, mint)) return true;
  }
  return false;
}

type TokBal = { owner?: string; mint?: string; uiTokenAmount?: { amount?: string } };


/* ── TON : événements du compte (TonAPI) ───────────────────────────────────── */

/** Adresse TON conviviale (base64url, 48 car.) ou brute → forme brute `0:hex` en minuscules ; `null` si illisible. */
export function tonRaw(address: string): string | null {
  const raw = /^(-?\d+):([0-9a-fA-F]{64})$/.exec(address);
  if (raw) return `${raw[1]}:${raw[2].toLowerCase()}`;
  if (!/^[A-Za-z0-9_-]{48}$/.test(address)) return null;
  const b64 = address.replace(/-/g, '+').replace(/_/g, '/');
  let bin: string;
  try {
    bin = atob(b64);
  } catch {
    return null;
  }
  if (bin.length !== 36) return null;
  const wc = bin.charCodeAt(1) > 127 ? bin.charCodeAt(1) - 256 : bin.charCodeAt(1);
  const hex = [...bin.slice(2, 34)].map((c) => c.charCodeAt(0).toString(16).padStart(2, '0')).join('');
  return `${wc}:${hex}`;
}

export const tonEventsUrl = (address: string): string => `https://tonapi.io/v2/accounts/${encodeURIComponent(address)}/events?limit=10&subject_only=true`;

/** TON reçu en dessous de ce seuil (0,01 TON) : poussière, pas un transfert. */
export const TON_DUST_NANO = 10_000_000;

/**
 * Événements TON reçus depuis `afterSec` (secondes). TON natif au-dessus du seuil, ou jeton de la liste blanche de
 * TonAPI (les autres sont du spam). `newest` : horodatage du plus récent événement terminé, pour avancer le curseur.
 */
export function parseTonReceived(ownerRaw: string, reply: unknown, afterSec: number): { newest: number | null; received: boolean } {
  const events = (reply as { events?: unknown } | null)?.events;
  if (!Array.isArray(events)) return { newest: null, received: false };
  let newest: number | null = null;
  let received = false;
  for (const e of events) {
    const ev = e as { timestamp?: number; in_progress?: boolean; actions?: { type?: string; status?: string; TonTransfer?: { recipient?: { address?: string }; amount?: number }; JettonTransfer?: { recipient?: { address?: string }; jetton?: { verification?: string } } }[] };
    if (ev.in_progress || typeof ev.timestamp !== 'number') continue;
    if (newest == null || ev.timestamp > newest) newest = ev.timestamp;
    if (ev.timestamp <= afterSec) continue;
    for (const a of ev.actions ?? []) {
      if (a.status !== 'ok') continue;
      if (a.type === 'TonTransfer' && a.TonTransfer?.recipient?.address === ownerRaw && Number(a.TonTransfer.amount ?? 0) >= TON_DUST_NANO) received = true;
      if (a.type === 'JettonTransfer' && a.JettonTransfer?.recipient?.address === ownerRaw && a.JettonTransfer.jetton?.verification === 'whitelist') received = true;
    }
  }
  return { newest, received };
}


/* ── Bitcoin : transactions de l'adresse (mempool.space, Blockstream en repli) ─ */

export const btcTxsUrls = (address: string): string[] => [
  `https://mempool.space/api/address/${encodeURIComponent(address)}/txs`,
  `https://blockstream.info/api/address/${encodeURIComponent(address)}/txs`,
];

/** BTC reçu en dessous de ce seuil (1 000 sats) : poussière, pas un transfert. */
export const BTC_DUST_SATS = 1_000;
/** Identifiants de transactions déjà vus, gardés dans le curseur. */
export const BTC_SEEN_MAX = 20;

type BtcTx = { txid?: string; vin?: { prevout?: { scriptpubkey_address?: string } }[]; vout?: { scriptpubkey_address?: string; value?: number }[]; status?: { confirmed?: boolean; block_time?: number } };

/**
 * Transactions BTC nouvelles (absentes de `seen`) qui PAYENT l'adresse. Une transaction où l'adresse figure aussi
 * en entrée est une DÉPENSE de l'utilisateur (le reste lui revient) : pas une réception. Non confirmée comprise :
 * la notification part dès l'apparition dans le mempool.
 * `sinceMs` (> 0, première vérification) : les transactions déjà confirmées avant l'inscription sont ignorées.
 * `seen` rendu = les identifiants à garder (les plus récents d'abord).
 */
export function parseBtcReceived(address: string, reply: unknown, seen: string[], sinceMs = 0): { received: boolean; seen: string[] } {
  if (!Array.isArray(reply)) return { received: false, seen };
  const txs = reply as BtcTx[];
  const known = new Set(seen);
  let received = false;
  for (const tx of txs) {
    if (typeof tx.txid !== 'string' || known.has(tx.txid)) continue;
    if (sinceMs > 0 && tx.status?.confirmed && !((tx.status.block_time ?? 0) * 1000 >= sinceMs)) continue;
    const spends = (tx.vin ?? []).some((i) => i.prevout?.scriptpubkey_address === address);
    const pays = (tx.vout ?? []).some((o) => o.scriptpubkey_address === address && (o.value ?? 0) >= BTC_DUST_SATS);
    if (pays && !spends) received = true;
  }
  const ids = txs.map((t) => t.txid).filter((t): t is string => typeof t === 'string');
  return { received, seen: [...new Set([...ids, ...seen])].slice(0, BTC_SEEN_MAX) };
}

/* ── Rythme de vérification : serré tant que l'app est ouverte, plus lâche sinon ─ */

/** L'app a été ouverte il y a moins de ça : le téléphone est « actif ». */
export const ACTIVE_WINDOW_MS = 15 * 60_000;
/** Délais entre deux vérifications d'une adresse (un peu moins que la minute / les 5 minutes : la tâche tourne toutes les minutes). */
export const ACTIVE_EVERY_MS = 55_000;
export const IDLE_EVERY_MS = 290_000;
export const pollEveryMs = (lastSeen: number, now: number): number => (lastSeen >= now - ACTIVE_WINDOW_MS ? ACTIVE_EVERY_MS : IDLE_EVERY_MS);
