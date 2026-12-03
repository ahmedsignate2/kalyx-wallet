/**
 * Commission des échanges « premium » : or, ETH et BTC.
 *
 * Sur ces actifs, pas de réduction de parrainage ni de premier échange gratuit :
 *  - ETH / BTC : taux fixe PREMIUM_FEE_BPS ;
 *  - or : on complète jusqu'à GOLD_TARGET_BPS de coût total (marché + Kalyx).
 *    Jupiter mesure le coût du marché (voir goldFeeBps) ; sans mesure possible,
 *    GOLD_FALLBACK_BPS.
 */

export const PREMIUM_FEE_BPS = 60; // 0,60 %
export const GOLD_TARGET_BPS = 200; // 2 % de coût total visé sur l'or
export const GOLD_FALLBACK_BPS = 190; // prix introuvable : taux fixe, jamais 0 par erreur

/** Or tokenisé : XAUt0 (Tether Gold) sur Solana. */
export const GOLD_MINT_SOLANA = 'AymATz4TCL9sWNEEV9Kvyz45CHVhDZ6kUgjTJPzLpU9P';

const NATIVE = new Set(['0x0000000000000000000000000000000000000000', '0xeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee', '11111111111111111111111111111111', 'so11111111111111111111111111111111111111112']);

/** Contrats connus (minuscules). Les adresses EVM de cbBTC sont les mêmes sur Ethereum et Base. */
const GOLD = new Set([
  GOLD_MINT_SOLANA.toLowerCase(),
  '0x68749665ff8d2d112fa859aa293f07a622782f38', // XAUT (Ethereum)
  '0x45804880de22913dafe09f4980848ece6ecbaf78', // PAXG (Ethereum)
]);
const ETH = new Set([
  '0xc02aaa39b223fe8d0a0e5c4f27ead9083c756cc2', // WETH Ethereum
  '0x4200000000000000000000000000000000000006', // WETH Base / Optimism
  '0x82af49447d8a07e3bd95bd0d56f35241523fbab1', // WETH Arbitrum
  '7vfcxtuxx5wjv5jadk17duj4ksgau7utnkj4b963voxs', // WETH (Wormhole) Solana
]);
const BTC = new Set([
  '0x2260fac5e5542a773aa44fbcfedf7c193bc2c599', // WBTC Ethereum
  '0xcbb7c0000ab88b473b1f5afd9ef808440eed33bf', // cbBTC Ethereum / Base
  '0x18084fba666a33d37592fa2633fd49a74dd93a88', // tBTC Ethereum
  'cbbtcf3aa214zxhbiazqwf4122fbybrandfqgw4imij', // cbBTC Solana
  '3nz9jmvbmgaqocybic2c7lqcjscmgsaz6vqqtdzcqmjh', // WBTC (Wormhole) Solana
]);
const GOLD_SYMBOLS = new Set(['XAUT', 'XAUT0', 'PAXG']);
const ETH_SYMBOLS = new Set(['ETH', 'WETH']);
const BTC_SYMBOLS = new Set(['BTC', 'WBTC', 'CBBTC', 'TBTC']);

export interface PremiumSide {
  token: string;
  /** Symbole de la monnaie native de la chaîne (ETH, SOL, BTC…). */
  nativeSymbol?: string;
  symbol?: string;
}

export type PremiumKind = 'gold' | 'eth' | 'btc';

export function premiumKind(side: PremiumSide): PremiumKind | null {
  const t = side.token.toLowerCase();
  const sym = (NATIVE.has(t) ? side.nativeSymbol : side.symbol)?.toUpperCase() ?? '';
  if (GOLD.has(t) || GOLD_SYMBOLS.has(sym)) return 'gold';
  if (ETH.has(t) || ETH_SYMBOLS.has(sym)) return 'eth';
  if (BTC.has(t) || BTC_SYMBOLS.has(sym)) return 'btc';
  return null;
}

/** Commission imposée pour ce couple, ou null (taux normal, parrainage compris). L'or l'emporte. */
export function premiumFee(from: PremiumSide, to: PremiumSide): { bps: number; gold: boolean } | null {
  const kinds = [premiumKind(from), premiumKind(to)];
  if (kinds.includes('gold')) return { bps: GOLD_FALLBACK_BPS, gold: true };
  if (kinds.some((k) => k !== null)) return { bps: PREMIUM_FEE_BPS, gold: false };
  return null;
}

/**
 * Or : commission qui complète le coût du marché jusqu'à GOLD_TARGET_BPS.
 * Coût du marché = 1 − valeur reçue / valeur envoyée, aux prix de référence.
 * Prix absent ou mesure aberrante : GOLD_FALLBACK_BPS.
 */
export function goldFeeBps(m: { inAmount: bigint; outAmount: bigint; inDecimals: number; outDecimals: number; inUsd: number | null; outUsd: number | null }): number {
  if (!m.inUsd || !m.outUsd || m.inAmount <= 0n || m.outAmount <= 0n) return GOLD_FALLBACK_BPS;
  const sent = (Number(m.inAmount) / 10 ** m.inDecimals) * m.inUsd;
  const got = (Number(m.outAmount) / 10 ** m.outDecimals) * m.outUsd;
  if (!Number.isFinite(sent) || !Number.isFinite(got) || sent <= 0) return GOLD_FALLBACK_BPS;
  const costBps = Math.max(0, (1 - got / sent) * 10_000);
  if (costBps > GOLD_TARGET_BPS * 5) return GOLD_FALLBACK_BPS; // prix périmé ou faux : on ne s'y fie pas
  return Math.max(0, Math.min(GOLD_TARGET_BPS, Math.round(GOLD_TARGET_BPS - costBps)));
}
