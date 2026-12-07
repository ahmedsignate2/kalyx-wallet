/**
 * PREUVE DE COMMISSION SUR LA BLOCKCHAIN — pour que la part du partenaire ne repose jamais sur ce que l'app déclare.
 *
 * Une commission n'existe que si elle est ARRIVÉE sur un compte de commission Kalyx, dans la transaction de l'échange.
 * Ici, seules les commissions payées en USDC ou USDT sont comptées : leur valeur en dollars est exacte, sans prix ni
 * estimation. Toute autre commission (SOL, ETH, frais retenus par LI.FI ou Relay.link, STON.fi) n'est PAS comptée
 * automatiquement : elle est signalée et se contrôle à la main.
 *
 * Module pur : on lui donne ce que les nœuds ont répondu (jsonParsed pour Solana, reçu pour EVM).
 */

/** USDC / USDT Solana : 6 décimales. */
export const SOLANA_STABLES: Record<string, { symbol: string; decimals: number }> = {
  EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v: { symbol: 'USDC', decimals: 6 },
  Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB: { symbol: 'USDT', decimals: 6 },
};

/** USDC / USDT EVM par chainId (adresses en minuscules ; mêmes adresses que src/domain/tokens/knownTokens.ts). BNB : 18 décimales. */
export const EVM_STABLES: Record<number, Record<string, { symbol: string; decimals: number }>> = {
  1: { '0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48': { symbol: 'USDC', decimals: 6 }, '0xdac17f958d2ee523a2206206994597c13d831ec7': { symbol: 'USDT', decimals: 6 } },
  10: { '0x0b2c639c533813f4aa9d7837caf62653d097ff85': { symbol: 'USDC', decimals: 6 }, '0x94b008aa00579c1307b0ef2c499ad98a8ce58e58': { symbol: 'USDT', decimals: 6 } },
  137: { '0x3c499c542cef5e3811e1192ce70d8cc03d5c3359': { symbol: 'USDC', decimals: 6 }, '0xc2132d05d31c914a87c6611c10748aeb04b58e8f': { symbol: 'USDT', decimals: 6 } },
  8453: { '0x833589fcd6edb6e08f4c7c32d4f71b54bda02913': { symbol: 'USDC', decimals: 6 } },
  42161: { '0xaf88d065e77c8cc2239327c5edb3a432268e5831': { symbol: 'USDC', decimals: 6 }, '0xfd086bc7cd5c481dcc9c85ebe478a1c0b69fcbb9': { symbol: 'USDT', decimals: 6 } },
  56: { '0x8ac76a51cc950d9822d68b83fe1ad97b32cd580d': { symbol: 'USDC', decimals: 18 }, '0x55d398326f99059ff775485246999027b3197955': { symbol: 'USDT', decimals: 18 } },
};

/** Topic 0 de `Transfer(address,address,uint256)`. */
export const TRANSFER_TOPIC = '0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef';

/** `cents` : commission en centimes (arrondi bas, ce qui sert au calcul de la part). `micros` : la même, exacte au millionième de dollar. */
export type Proof = { ok: true; cents: number; micros: number; detail: string } | { ok: false; reason: string };

/** Unités entières d'un jeton à `decimals` décimales, en centimes entiers (arrondi vers le bas). */
export function unitsToCents(units: bigint, decimals: number): number {
  if (units <= 0n || !Number.isInteger(decimals) || decimals < 2 || decimals > 36) return 0;
  return Number((units * 100n) / 10n ** BigInt(decimals));
}

/** Même chose en millionièmes de dollar (6 décimales) : exact pour tous les stables, sans arrondi au centime. */
export function unitsToMicros(units: bigint, decimals: number): number {
  if (units <= 0n || !Number.isInteger(decimals) || decimals < 2 || decimals > 36) return 0;
  return Number((units * 1_000_000n) / 10n ** BigInt(decimals));
}

/* ── Solana ─────────────────────────────────────────────────────────────── */

type Bal = { accountIndex?: number; mint?: string; owner?: string; uiTokenAmount?: { amount?: string; decimals?: number } };
type SolTx = {
  meta?: { err?: unknown; preTokenBalances?: Bal[]; postTokenBalances?: Bal[] } | null;
  transaction?: { message?: { accountKeys?: { pubkey?: string; signer?: boolean }[] } };
};

const big = (s: unknown): bigint => {
  try {
    return typeof s === 'string' && /^\d+$/.test(s) ? BigInt(s) : 0n;
  } catch {
    return 0n;
  }
};

/**
 * Commission réellement reçue par `feeOwner` dans cette transaction Solana, payée en USDC ou USDT.
 *  - la transaction a réussi ;
 *  - c'est `referee` qui l'a signée en premier (payeur) : l'échange est bien le sien ;
 *  - `referee` n'est pas le portefeuille de commission lui-même ;
 *  - la hausse du solde stable du compte de commission est la commission.
 */
export function solanaCommission(tx: unknown, feeOwner: string, referee: string): Proof {
  const t = tx as SolTx | null;
  if (!t || !t.meta) return { ok: false, reason: 'transaction introuvable' };
  if (t.meta.err != null) return { ok: false, reason: 'transaction échouée' };
  const keys = t.transaction?.message?.accountKeys ?? [];
  if (keys[0]?.pubkey !== referee || keys[0]?.signer !== true) return { ok: false, reason: 'le payeur n\'est pas le filleul' };
  if (referee === feeOwner) return { ok: false, reason: 'le filleul est le portefeuille de commission' };
  const pre = new Map<string, Bal>();
  for (const b of t.meta.preTokenBalances ?? []) pre.set(`${b.accountIndex}:${b.mint}`, b);
  let units = 0n;
  let decimals = 0;
  let symbol = '';
  let otherGain = false;
  for (const b of t.meta.postTokenBalances ?? []) {
    if (b.owner !== feeOwner || typeof b.mint !== 'string') continue;
    const before = pre.get(`${b.accountIndex}:${b.mint}`);
    const delta = big(b.uiTokenAmount?.amount) - big(before?.uiTokenAmount?.amount);
    const stable = SOLANA_STABLES[b.mint];
    if (stable) {
      if (delta > 0n) {
        units += delta;
        decimals = stable.decimals;
        symbol = stable.symbol;
      }
    } else if (delta > 0n) otherGain = true;
  }
  if (units > 0n) return { ok: true, cents: unitsToCents(units, decimals), micros: unitsToMicros(units, decimals), detail: `${units} unités ${symbol}` };
  return { ok: false, reason: otherGain ? 'commission payée dans un autre jeton (SOL…) : à contrôler à la main' : 'aucune commission reçue dans cette transaction' };
}

/* ── EVM ────────────────────────────────────────────────────────────────── */

type Log = { address?: string; topics?: string[]; data?: string };
type Receipt = { status?: string; from?: string; logs?: Log[] };

const topicAddr = (t: string | undefined): string => (typeof t === 'string' && /^0x[0-9a-fA-F]{64}$/.test(t) ? `0x${t.slice(26)}`.toLowerCase() : '');

/**
 * Commission reçue par `feeOwner` dans ce reçu EVM : transferts USDC / USDT vers son adresse. `from` est l'expéditeur de
 * la transaction (`eth_getTransactionByHash`). Les commissions que LI.FI retient dans son contrat (sans transfert vers le
 * portefeuille) ou que Relay.link accumule hors chaîne ne se voient pas ici : elles sont refusées pour contrôle à la main.
 */
export function evmCommission(receipt: unknown, from: unknown, chainId: number, feeOwner: string, referee: string): Proof {
  const r = receipt as Receipt | null;
  if (!r || !Array.isArray(r.logs)) return { ok: false, reason: 'reçu introuvable' };
  if (r.status !== '0x1') return { ok: false, reason: 'transaction échouée' };
  if (typeof from !== 'string' || from.toLowerCase() !== referee.toLowerCase()) return { ok: false, reason: "l'expéditeur n'est pas le filleul" };
  if (referee.toLowerCase() === feeOwner.toLowerCase()) return { ok: false, reason: 'le filleul est le portefeuille de commission' };
  const stables = EVM_STABLES[chainId];
  if (!stables) return { ok: false, reason: 'réseau non pris en charge pour la preuve : à contrôler à la main' };
  const owner = feeOwner.toLowerCase();
  let cents = 0;
  let micros = 0;
  const parts: string[] = [];
  for (const l of r.logs) {
    if (!l.topics || l.topics.length !== 3 || l.topics[0] !== TRANSFER_TOPIC) continue;
    const token = stables[String(l.address ?? '').toLowerCase()];
    if (!token) continue;
    if (topicAddr(l.topics[2]) !== owner) continue;
    if (typeof l.data !== 'string' || !/^0x[0-9a-fA-F]{64}$/.test(l.data)) continue;
    const units = BigInt(l.data);
    cents += unitsToCents(units, token.decimals);
    micros += unitsToMicros(units, token.decimals);
    parts.push(`${units} unités ${token.symbol}`);
  }
  if (cents > 0) return { ok: true, cents, micros, detail: parts.join(' + ') };
  return { ok: false, reason: 'aucune commission en USDC / USDT reçue dans cette transaction : à contrôler à la main' };
}
