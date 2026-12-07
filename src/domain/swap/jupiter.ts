/**
 * Jupiter (Solana) — 2ᵉ source de devis intra-Solana, en concurrence avec LI.FI.
 *
 * Endpoint public `lite-api.jup.ag/swap/v1` (l'ancien `quote-api.jup.ag/v6` est
 * mort depuis 2025). Sans clé : ~60 req/min, suffisant pour un wallet.
 * La tx renvoyée est une VersionedTransaction base64 (ALT incluses), avec
 * compute-unit dynamique et frais de priorité plafonnés (0,002 SOL) pour passer
 * même en période de congestion.
 */
import { withTimeout } from '../chains/net';
import { SwapError } from './swapError';
import { type SwapQuote, type QuoteParams, NATIVE_TOKEN } from './lifi';
import { kalyxFeeBps } from './feeRate';
import { goldFeeBps } from './premium';
import { getAssociatedTokenAddress } from '../../crypto/solPda';
import { getAdapter } from '../chains/registry';
import type { SolanaChainAdapter } from '../chains/SolanaChainAdapter';

const JUPITER_API = 'https://lite-api.jup.ag/swap/v1';
const TIMEOUT = 15_000;
const WSOL = 'So11111111111111111111111111111111111111112';
const SOL_NATIVE = '11111111111111111111111111111111';

function toMint(addr: string): string {
  return addr === NATIVE_TOKEN || addr === SOL_NATIVE ? WSOL : addr;
}

/**
 * Fee intégrateur Kalyx sur Solana : depuis janvier 2025, l'API Swap de Jupiter
 * n'exige plus de Referral Program — il suffit de passer `platformFeeBps` au
 * devis et un `feeAccount` (compte de token, pas une adresse wallet) au swap
 * (https://developers.jup.ag/docs/swap/v1/add-fees-to-swap). En ExactIn (notre
 * seul mode), ce compte doit correspondre au mint d'ENTRÉE ou de SORTIE : ATA
 * wSOL de EXPO_PUBLIC_FEE_RECIPIENT_SOLANA, ou ATA du token échangé s'il existe.
 * ⚠️ Ce compte doit être INITIALISÉ on-chain au préalable (Jupiter l'exige) —
 * sinon la transaction de swap échoue à la soumission. Une simple adresse
 * wallet qui n'a jamais détenu de wSOL n'a pas cet ATA par défaut.
 */
const FEE_RECIPIENT_SOLANA = (typeof process !== 'undefined' && process.env.EXPO_PUBLIC_FEE_RECIPIENT_SOLANA) || '';
/** Existence on-chain des comptes de commission : vrai une fois pour toutes, faux revérifié après 10 min. */
const feeAtaSeen = new Map<string, number>();
async function feeAtaExists(ata: string): Promise<boolean> {
  const seen = feeAtaSeen.get(ata);
  if (seen === Infinity) return true;
  if (seen && Date.now() - seen < 600_000) return false;
  try {
    const res = await withTimeout(
      (getAdapter('solana') as unknown as SolanaChainAdapter).rpc<{ value?: unknown }>('getAccountInfo', [ata, { encoding: 'base64' }]),
      2500,
      () => new Error('timeout'),
    );
    const ok = res?.value != null;
    feeAtaSeen.set(ata, ok ? Infinity : Date.now());
    return ok;
  } catch {
    return false; // RPC lent ou en panne : pas de commission plutôt qu'un swap bloqué
  }
}

/**
 * Compte de commission pour ce swap : wSOL d'abord, sinon le token d'entrée ou de
 * sortie (USDC, USDT…), à condition que le compte existe déjà on-chain. Un compte
 * absent ferait échouer le swap : on s'en passe alors.
 */
async function feeAccountFor(fromMint: string, toMint_: string): Promise<string | null> {
  if (!FEE_RECIPIENT_SOLANA) return null;
  const mints = [fromMint, toMint_].sort((a, b) => Number(b === WSOL) - Number(a === WSOL));
  for (const mint of mints) {
    let ata: string;
    try {
      ata = getAssociatedTokenAddress(mint, FEE_RECIPIENT_SOLANA);
    } catch {
      return null; // adresse de repli mal formée : on ne bloque jamais un swap pour ça
    }
    if (await feeAtaExists(ata)) return ata;
  }
  return null;
}

/** Traduit une erreur Jupiter (pur). */
export function parseJupiterError(status: number, json: unknown): SwapError {
  const j = (json ?? {}) as { error?: string; errorCode?: string };
  const msg = String(j.error ?? '');
  const code = String(j.errorCode ?? '');
  if (status === 429) return new SwapError('RATE_LIMITED', msg || 'Too many requests');
  if (status >= 500) return new SwapError('PROVIDER_UNAVAILABLE', msg || `Jupiter ${status}`);
  if (code === 'NO_ROUTES_FOUND' || /no routes?/i.test(msg)) return new SwapError('NO_ROUTE', msg);
  if (/cannot be parsed|invalid/i.test(msg)) return new SwapError('INVALID_TOKEN', msg);
  if (/amount/i.test(msg)) return new SwapError('AMOUNT_BELOW_MINIMUM', msg);
  return new SwapError('NO_ROUTE', msg || `Jupiter ${status}`);
}

/** Prix Jupiter (USD, décimales) gardés 15 s : le devis d'or en fait deux de suite. */
const PRICE_TTL = 15_000;
export interface JupiterPrice { usdPrice: number; decimals: number; change24h: number | null }
const priceCache = new Map<string, JupiterPrice & { at: number }>();
export async function jupiterPrices(mints: string[]): Promise<Record<string, JupiterPrice>> {
  const now = Date.now();
  const out: Record<string, JupiterPrice> = {};
  const missing = mints.filter((m) => {
    const c = priceCache.get(m);
    if (c && now - c.at < PRICE_TTL) out[m] = c;
    return !out[m];
  });
  if (missing.length === 0) return out;
  try {
    const res = await withTimeout(fetch(`https://lite-api.jup.ag/price/v3?ids=${missing.join(',')}`), 8_000, () => new Error('timeout'));
    if (!res.ok) return out;
    const data = (await res.json()) as Record<string, { usdPrice?: number; decimals?: number; priceChange24h?: number }>;
    for (const m of missing) {
      const p = data?.[m];
      if (p && typeof p.usdPrice === 'number' && p.usdPrice > 0 && typeof p.decimals === 'number') {
        const v = { at: now, usdPrice: p.usdPrice, decimals: p.decimals, change24h: p.priceChange24h ?? null };
        priceCache.set(m, v);
        out[m] = v;
      }
    }
  } catch {
    // Prix indisponible : l'appelant prend son taux de repli.
  }
  return out;
}

export async function getJupiterQuote(params: QuoteParams): Promise<SwapQuote | null> {
  const slippageBps = Math.round((params.slippage && params.slippage > 0 ? params.slippage : 0.005) * 10_000);
  const inputMint = toMint(params.fromToken);
  const outputMint = toMint(params.toToken);
  const quoteUrl = (feeBps: number) => {
    const url = new URL(`${JUPITER_API}/quote`);
    url.searchParams.set('inputMint', inputMint);
    url.searchParams.set('outputMint', outputMint);
    url.searchParams.set('amount', params.fromAmount.toString());
    url.searchParams.set('slippageBps', String(slippageBps));
    if (feeBps > 0) url.searchParams.set('platformFeeBps', String(feeBps));
    return url.toString();
  };
  const fetchQuote = async (feeBps: number) => {
    const res = await withTimeout(fetch(quoteUrl(feeBps)), TIMEOUT, () => new Error('timeout'));
    if (!res.ok) throw parseJupiterError(res.status, await res.json().catch(() => ({})));
    const data = await res.json();
    if (!data?.outAmount) throw new SwapError('NO_ROUTE', 'Jupiter: devis vide');
    return data;
  };

  try {
    let feeBps = params.isEarn ? 0 : params.feeBps ?? kalyxFeeBps();
    // Or : devis sans commission pour mesurer le coût du marché, puis commission qui complète jusqu'à 2 %.
    if (params.goldFee && !params.isEarn) {
      const [bare, prices] = await Promise.all([fetchQuote(0), jupiterPrices([inputMint, outputMint])]);
      feeBps = goldFeeBps({
        inAmount: params.fromAmount,
        outAmount: BigInt(bare.outAmount),
        inDecimals: prices[inputMint]?.decimals ?? 0,
        outDecimals: prices[outputMint]?.decimals ?? 0,
        inUsd: prices[inputMint]?.usdPrice ?? null,
        outUsd: prices[outputMint]?.usdPrice ?? null,
      });
    }
    const feeAccount = feeBps === 0 ? null : await feeAccountFor(inputMint, outputMint);
    /*
     * Pas de compte de commission pour cette paire (ni SOL, ni USDC, ni USDT) : Jupiter ne pourrait prélever RIEN, et
     * son prix, sans commission, battrait celui de LI.FI qui en prend une. On renonce donc à Jupiter pour cette paire
     * plutôt que de laisser passer un échange gratuit ; LI.FI couvre Solana.
     */
    if (feeBps > 0 && !feeAccount) throw new SwapError('NO_ROUTE', 'Jupiter : pas de compte de commission pour cette paire');
    const data = await fetchQuote(feeAccount ? feeBps : 0);
    // Le fee n'est réellement appliqué que si Jupiter le confirme dans sa réponse.
    const appliedFeeBps = feeAccount ? Number(data.platformFee?.feeBps ?? 0) : 0;

    const swapRes = await withTimeout(
      fetch(`${JUPITER_API}/swap`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          quoteResponse: data,
          userPublicKey: params.fromAddress,
          wrapAndUnwrapSol: true,
          dynamicComputeUnitLimit: true,
          prioritizationFeeLamports: { priorityLevelWithMaxLamports: { maxLamports: 2_000_000, priorityLevel: 'high' } },
          ...(appliedFeeBps > 0 && feeAccount ? { feeAccount } : {}),
        }),
      }),
      TIMEOUT,
      () => new Error('timeout'),
    );
    if (!swapRes.ok) throw parseJupiterError(swapRes.status, await swapRes.json().catch(() => ({})));
    const swapData = await swapRes.json();
    if (!swapData?.swapTransaction) throw new SwapError('PROVIDER_UNAVAILABLE', 'Jupiter: transaction absente');
    if (swapData.simulationError?.error) {
      throw new SwapError('NO_ROUTE', `Jupiter: ${swapData.simulationError.error}`);
    }

    const prioLamports = BigInt(swapData.prioritizationFeeLamports ?? 0);
    return {
      fromAmount: params.fromAmount,
      toAmount: BigInt(data.outAmount),
      toAmountMin: BigInt(data.otherAmountThreshold || data.outAmount),
      // Décimales/symbole complétés par le routeur (Jupiter ne les renvoie pas).
      fromToken: { address: params.fromToken, symbol: '', decimals: -1 },
      toToken: { address: params.toToken, symbol: '', decimals: -1 },
      approvalAddress: null,
      toolName: 'Jupiter',
      gasCostUsd: 0,
      gasCostNative: 5_000n + prioLamports, // frais de base + priorité
      gasToken: { address: SOL_NATIVE, symbol: 'SOL', decimals: 9 },
      feeCostUsd: 0,
      durationSec: 5,
      fromAmountUsd: 0,
      toAmountUsd: 0,
      slippage: slippageBps / 10_000,
      tx: { type: 'solana', data: swapData.swapTransaction },
      kalyxFeeApplied: appliedFeeBps > 0 ? appliedFeeBps / 10_000 : 0,
    };
  } catch (e) {
    if (e instanceof SwapError) throw e;
    throw new SwapError('NETWORK', e instanceof Error ? e.message : 'network');
  }
}
