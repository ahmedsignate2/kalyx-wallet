/**
 * Or Kalyx : XAUt0 (Tether Gold, 1 jeton = 1 once d'or en coffre suisse) sur Solana.
 *
 * Achat et vente passent par le routeur d'échange (Jupiter surtout) : frais réseau
 * de moins d'un centime, commission or « jusqu'à 2 % » (src/domain/swap/premium.ts).
 * Achat : payé en USDC Solana, sinon en SOL (réserve gardée pour les frais).
 * Sans assez de crypto : achat de SOL par carte (Stripe), puis l'achat d'or est
 * gardé « en attente » (montant en monnaie locale) et finalisé d'un appui.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import { GOLD_MINT_SOLANA, NATIVE_TOKEN, getBestQuote, getMarketsByIds, type SwapQuote } from '../src';
import { readSwapBalance } from './swapBalance';

export const GOLD_MINT = GOLD_MINT_SOLANA;
export const GOLD_DECIMALS = 6;
export const GOLD_COINGECKO_ID = 'tether-gold';
export const USDC_SOLANA = 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v';
/** Grammes dans une once troy. */
export const OZ_IN_G = 31.1034768;
/** SOL gardé pour les frais et le loyer des comptes (0,01 SOL). */
export const SOL_RESERVE = 10_000_000n;
/*
 * Réserve RÉDUITE quand le compte d'or existe déjà (on en détient) : plus de
 * loyer à payer pour le créer. Restent les frais (~0,000005 SOL), le compte
 * wSOL temporaire de l'échange (~0,00204 SOL, rendu dans la même transaction)
 * et le minimum pour que le compte reste valide (~0,00089 SOL) : 0,003 suffit.
 */
export const SOL_RESERVE_HOLDER = 3_000_000n;
export const solReserve = (bal: { gold?: bigint }): bigint => ((bal.gold ?? 0n) > 0n ? SOL_RESERVE_HOLDER : SOL_RESERVE);
const SOLANA = 'solana';

export const gramsOf = (raw: bigint): number => (Number(raw) / 10 ** GOLD_DECIMALS) * OZ_IN_G;
export const rawOfGrams = (g: number): bigint => (g > 0 && Number.isFinite(g) ? BigInt(Math.floor((g / OZ_IN_G) * 10 ** GOLD_DECIMALS)) : 0n);

export interface GoldBalances {
  gold: bigint;
  usdc: bigint;
  sol: bigint;
}

export async function readGoldBalances(owner: string): Promise<GoldBalances> {
  const [gold, usdc, sol] = await Promise.all([
    readSwapBalance(SOLANA, owner, GOLD_MINT, false),
    readSwapBalance(SOLANA, owner, USDC_SOLANA, false),
    readSwapBalance(SOLANA, owner, NATIVE_TOKEN, true),
  ]);
  return { gold, usdc, sol };
}

export interface GoldPrices {
  /** Prix d'une once d'or, d'un USDC et d'un SOL dans la monnaie de l'utilisateur. */
  goldOz: number;
  usdc: number;
  sol: number;
  /** Variation de l'or sur 24 h, en %. */
  change24h: number | null;
  /** Prix de l'once sur 7 jours (courbe de l'onglet Or). */
  spark: number[];
}

export async function readGoldPrices(fiat: string): Promise<GoldPrices | null> {
  const list = await getMarketsByIds(fiat.toLowerCase(), [GOLD_COINGECKO_ID, 'usd-coin', 'solana']);
  const p = (id: string) => list.find((c) => c.id === id);
  const g = p(GOLD_COINGECKO_ID), u = p('usd-coin'), s = p('solana');
  if (!g?.price || !u?.price || !s?.price) return null;
  return { goldOz: g.price, usdc: u.price, sol: s.price, change24h: Number.isFinite(g.change24h) ? g.change24h : null, spark: (g.sparkline ?? []).filter((n) => n > 0) };
}

export type GoldSource = { token: 'usdc' | 'sol'; amount: bigint };

/**
 * Avec quoi payer `fiatAmount` d'or : l'USDC d'abord, sinon le SOL au-dessus de la réserve.
 * null : pas assez (achat par carte). Pur, testé.
 */
type BuyBalances = Pick<GoldBalances, 'usdc' | 'sol'> & { gold?: bigint };

export function pickGoldSource(fiatAmount: number, bal: BuyBalances, prices: Pick<GoldPrices, 'usdc' | 'sol'>): GoldSource | null {
  if (!(fiatAmount > 0) || !(prices.usdc > 0) || !(prices.sol > 0)) return null;
  const usdc = BigInt(Math.ceil((fiatAmount / prices.usdc) * 1e6));
  if (usdc <= bal.usdc) return { token: 'usdc', amount: usdc };
  const sol = BigInt(Math.ceil((fiatAmount / prices.sol) * 1e9));
  if (sol + solReserve(bal) <= bal.sol) return { token: 'sol', amount: sol };
  return null;
}

/**
 * Le plus gros achat possible avec ce qu'on a (en devise, arrondi au centime
 * inférieur, moins un centime de marge pour le cours qui bouge) : au lieu d'un
 * refus sec, l'écran propose ce montant.
 */
export function maxGoldBuy(bal: BuyBalances, prices: Pick<GoldPrices, 'usdc' | 'sol'>): { fiat: number; asset: 'USDC' | 'SOL' } | null {
  if (!(prices.usdc > 0) || !(prices.sol > 0)) return null;
  const down = (v: number) => Math.max(0, Math.floor(v * 100) / 100 - 0.01);
  const usdc = down((Number(bal.usdc) / 1e6) * prices.usdc);
  const spare = bal.sol - solReserve(bal);
  const sol = spare > 0n ? down((Number(spare) / 1e9) * prices.sol) : 0;
  if (usdc <= 0 && sol <= 0) return null;
  return usdc >= sol ? { fiat: usdc, asset: 'USDC' } : { fiat: sol, asset: 'SOL' };
}

/** Devis d'achat (USDC ou SOL → or) ou de vente (or → USDC). */
export function quoteGold(owner: string, side: 'buy' | 'sell', from: GoldSource | { token: 'gold'; amount: bigint }): Promise<SwapQuote | null> {
  const fromInfo =
    from.token === 'usdc' ? { address: USDC_SOLANA, symbol: 'USDC', decimals: 6 } :
    from.token === 'sol' ? { address: NATIVE_TOKEN, symbol: 'SOL', decimals: 9 } :
    { address: GOLD_MINT, symbol: 'XAUt0', decimals: GOLD_DECIMALS };
  const toInfo = side === 'buy' ? { address: GOLD_MINT, symbol: 'XAUt0', decimals: GOLD_DECIMALS } : { address: USDC_SOLANA, symbol: 'USDC', decimals: 6 };
  return getBestQuote({
    fromChainId: SOLANA,
    toChainId: SOLANA,
    fromToken: fromInfo.address,
    toToken: toInfo.address,
    fromAmount: from.amount.toString(),
    fromAddress: owner,
    toAddress: owner,
    fromTokenInfo: fromInfo,
    toTokenInfo: toInfo,
  });
}

/* ── Achat par carte en attente ── */

const PENDING_KEY = 'kalyx.goldPending';
/** Au-delà, l'achat en attente est oublié (la personne a pu changer d'avis). */
const PENDING_TTL = 24 * 3600_000;

export interface GoldPending {
  owner: string;
  /** Montant d'or voulu, dans la monnaie de l'utilisateur (le cours du SOL bouge pendant l'attente). */
  fiatAmount: number;
  fiat: string;
  at: number;
}

export async function readGoldPending(owner: string): Promise<GoldPending | null> {
  try {
    const p = JSON.parse((await AsyncStorage.getItem(PENDING_KEY)) ?? 'null') as GoldPending | null;
    if (!p || p.owner !== owner || Date.now() - p.at > PENDING_TTL) return null;
    return p;
  } catch {
    return null;
  }
}

export async function writeGoldPending(p: GoldPending | null): Promise<void> {
  await (p ? AsyncStorage.setItem(PENDING_KEY, JSON.stringify(p)) : AsyncStorage.removeItem(PENDING_KEY)).catch(() => {});
}

/**
 * Finalisation : on paie le montant voulu si possible, sinon tout le SOL arrivé
 * (moins la réserve), car le cours a pu bouger. null : rien d'arrivé encore.
 */
export function pendingSource(p: GoldPending, bal: BuyBalances, prices: Pick<GoldPrices, 'usdc' | 'sol'>): GoldSource | null {
  const exact = pickGoldSource(p.fiatAmount, bal, prices);
  if (exact) return exact;
  const spare = bal.sol - solReserve(bal);
  const spareFiat = (Number(spare) / 1e9) * prices.sol;
  // Au moins la moitié du montant voulu : sinon le SOL n'est pas encore arrivé.
  return spare > 0n && spareFiat >= p.fiatAmount * 0.5 ? { token: 'sol', amount: spare } : null;
}

/**
 * COÛT TOTAL d'un achat ou d'une vente d'or, en % : écart entre la valeur
 * envoyée et la valeur reçue aux prix de référence (commission Kalyx + marché).
 * C'est lui qu'on affiche : la seule part Kalyx (1,86 %…) faisait croire à un
 * coût plus bas que le réel (~2 %). Mesure impossible ou aberrante : `fallback`.
 */
export function goldTotalCostPct(
  from: GoldSource | { token: 'gold'; amount: bigint },
  toAmount: bigint,
  prices: Pick<GoldPrices, 'goldOz' | 'usdc' | 'sol'>,
  fallback: number,
): number {
  const fiatOf = (token: 'usdc' | 'sol' | 'gold', raw: bigint) =>
    token === 'sol' ? (Number(raw) / 1e9) * prices.sol : token === 'usdc' ? (Number(raw) / 1e6) * prices.usdc : (Number(raw) / 10 ** GOLD_DECIMALS) * prices.goldOz;
  const sent = fiatOf(from.token, from.amount);
  const got = fiatOf(from.token === 'gold' ? 'usdc' : 'gold', toAmount);
  const pct = (1 - got / sent) * 100;
  return Number.isFinite(pct) && sent > 0 && pct >= 0 && pct <= 10 ? pct : fallback;
}
