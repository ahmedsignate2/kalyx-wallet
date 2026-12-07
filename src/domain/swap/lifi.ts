/**
 * Swap & bridge via LI.FI (agrège DEX + bridges).
 *
 * On demande un devis (quote) qui contient la transaction à signer. LI.FI prend
 * ses frais par défaut ; on ajoute NOTRE fee intégrateur (0,5 %) reversé au
 * wallet configuré sur le portail LI.FI.
 *
 * La signature/exécution se fait via l'adapter EVM (lecture des clés isolée).
 */
import { withTimeout } from '../chains/net';
import { kalyxFeeFraction } from './feeRate';
import { SwapError } from './swapError';
import { RELAY_QUOTE_TIMEOUT_MS, relayOrDirect } from '../net/relay';

const API = 'https://li.quest/v1';
const KEY = (typeof process !== 'undefined' && process.env.EXPO_PUBLIC_LIFI_KEY) || '';
const TIMEOUT = 20_000;

/** Frais intégrateur Kalyx. */
export const KALYX_INTEGRATOR = 'nova'; // ⚠️ identifiant de l'intégration sur portal.li.fi (vérifié le 02/12/2026 : commission acceptée) — ne pas changer sans le portail
export const KALYX_FEE = '0.005'; // 0,5 % (taux standard ; le taux appliqué vient de feeRate.ts)
export const DEFAULT_SLIPPAGE = '0.005'; // 0,5 %
/** Adresse « token natif » côté LI.FI. */
export const NATIVE_TOKEN = '0x0000000000000000000000000000000000000000';

export interface EvmSwapTx {
  type: 'evm';
  to: string;
  data: string;
  value: bigint;
  chainId: number | string;
  gasLimit?: bigint;
  gasPrice?: bigint;
}

export interface SolanaSwapTx {
  type: 'solana';
  data: string; // base64 encoded transaction
}

export interface BitcoinSwapTx {
  type: 'bitcoin';
  data: string; // base64 encoded PSBT
}

/** Échange TON (STON.fi) : messages construits par l'app, routeur et portefeuille pTON à vérifier. */
export interface TonSwapTx {
  type: 'ton';
  messages: { to: string; amount: bigint; payload: string }[];
  /** Routeur STON.fi, forme brute. */
  router: string;
  /** Échange DEPUIS TON : portefeuille pTON du routeur (forme brute), revérifié sur la chaîne avant signature. */
  ptonWallet?: string;
}

export type SwapTxRequest = EvmSwapTx | SolanaSwapTx | BitcoinSwapTx | TonSwapTx;

export interface SwapTokenInfo {
  address: string;
  symbol: string;
  decimals: number;
  logo?: string;
}

export interface SwapQuote {
  fromAmount: bigint;
  toAmount: bigint;
  toAmountMin: bigint;
  fromToken: SwapTokenInfo;
  toToken: SwapTokenInfo;
  /** Adresse à approuver (spender) si on part d'un ERC-20 ; null pour natif. */
  approvalAddress: string | null;
  toolName: string;
  /** Frais réseau (gas) estimés en USD. */
  gasCostUsd: number;
  /** Frais réseau en token natif (plus petite unité) + infos du token. */
  gasCostNative: bigint;
  gasToken: SwapTokenInfo | null;
  /** Frais (LI.FI + intégrateur) en USD. */
  feeCostUsd: number;
  /** Durée d'exécution estimée (secondes). */
  durationSec: number;
  /** Valeurs USD d'entrée/sortie (pour l'impact prix). */
  fromAmountUsd: number;
  toAmountUsd: number;
  /** Slippage appliqué (fraction, ex. 0.005). */
  slippage: number;
  /**
   * Fraction du fee intégrateur Kalyx RÉELLEMENT inclus dans ce devis (0 si
   * absent). Diffère de la constante `KALYX_FEE` selon le fournisseur retenu
   * par `getBestQuote` : LI.FI l'applique quand `EXPO_PUBLIC_FEE_RECIPIENT_EVM`
   * est configuré, Relay aussi (appFees), Jupiter quand un compte de commission
   * existe pour le token d'entrée ou de sortie. Sert à ne jamais afficher un pourcentage de frais faux.
   */
  kalyxFeeApplied?: number;
  tx: SwapTxRequest;
}

function big(v: unknown): bigint {
  try {
    return BigInt(String(v ?? '0'));
  } catch {
    return 0n;
  }
}

function tokenOf(o: unknown): SwapTokenInfo {
  const c = (o ?? {}) as { address?: string; symbol?: string; decimals?: number; logoURI?: string };
  return {
    address: c.address ?? '',
    symbol: (c.symbol ?? '').toUpperCase(),
    decimals: typeof c.decimals === 'number' ? c.decimals : 18,
    logo: c.logoURI,
  };
}

/** Parse un devis LI.FI (pur, testé). Renvoie null si incomplet. */
export function parseSwapQuote(json: unknown): SwapQuote | null {
  const q = json as {
    estimate?: {
      fromAmount?: string;
      toAmount?: string;
      toAmountMin?: string;
      approvalAddress?: string;
      executionDuration?: number;
      fromAmountUSD?: string;
      toAmountUSD?: string;
      gasCosts?: { amountUSD?: string; amount?: string; token?: unknown }[];
      feeCosts?: { amountUSD?: string }[];
    };
    action?: { fromChainId?: number; fromToken?: unknown; toToken?: unknown; slippage?: number };
    transactionRequest?: { to?: string; data?: string; value?: string; chainId?: number; gasLimit?: string; gasPrice?: string };
    toolDetails?: { name?: string };
    tool?: string;
  };
  const tr = q?.transactionRequest;
  const est = q?.estimate;
  if (!tr?.data || !est) return null;

  const isSolana = q.action?.fromChainId === 1151111081099710;
  if (!isSolana && (!tr.to || typeof tr.chainId !== 'number')) return null;

  let txReq: SwapTxRequest;
  if (isSolana) {
    txReq = { type: 'solana', data: tr.data };
  } else {
    txReq = {
      type: 'evm',
      to: tr.to!,
      data: tr.data,
      value: big(tr.value),
      chainId: tr.chainId!,
      gasLimit: tr.gasLimit ? big(tr.gasLimit) : undefined,
      gasPrice: tr.gasPrice ? big(tr.gasPrice) : undefined,
    };
  }

  const approval = est.approvalAddress && est.approvalAddress !== '' ? est.approvalAddress : null;
  const sumUsd = (arr?: { amountUSD?: string }[]) =>
    (arr ?? []).reduce((s, c) => s + (Number(c.amountUSD) || 0), 0);
  return {
    fromAmount: big(est.fromAmount),
    toAmount: big(est.toAmount),
    toAmountMin: big(est.toAmountMin),
    fromToken: tokenOf(q.action?.fromToken),
    toToken: tokenOf(q.action?.toToken),
    approvalAddress: approval,
    toolName: q.toolDetails?.name ?? q.tool ?? 'LI.FI',
    gasCostUsd: sumUsd(est.gasCosts),
    gasCostNative: (est.gasCosts ?? []).reduce((s, c) => s + big(c.amount), 0n),
    gasToken: est.gasCosts?.[0]?.token ? tokenOf(est.gasCosts[0].token) : null,
    feeCostUsd: sumUsd(est.feeCosts),
    durationSec: Number(est.executionDuration) || 0,
    fromAmountUsd: Number(est.fromAmountUSD) || 0,
    toAmountUsd: Number(est.toAmountUSD) || 0,
    slippage: typeof q.action?.slippage === 'number' ? q.action.slippage : Number(DEFAULT_SLIPPAGE),
    tx: txReq,
  };
}

export interface QuoteParams {
  fromChainId: number | string;
  toChainId: number | string;
  fromToken: string; // adresse (NATIVE_TOKEN pour le natif)
  toToken: string;
  fromAmount: bigint; // plus petite unité
  fromAddress: string;
  toAddress?: string;
  /** Tolérance de glissement (fraction, ex. 0.005 = 0,5 %). Défaut : DEFAULT_SLIPPAGE. */
  slippage?: number;
  /** Earn : 0 % de frais Kalyx. */
  isEarn?: boolean;
  /** Commission imposée (or, ETH, BTC : voir premium.ts), prioritaire sur le taux du parrainage. */
  feeBps?: number;
  /** Échange d'or : Jupiter complète le coût du marché jusqu'à 2 % (premium.ts). */
  goldFee?: boolean;
}

/**
 * Traduit une réponse d'erreur LI.FI en SwapError précis (pur, testé).
 *
 * LI.FI renvoie souvent 404 « No available quotes » (code 1002) avec un détail
 * structuré : `errors.failed[].subpaths[].message` (« amount too small (min
 * ~0.0004 eth) ») et `errors.filteredOut[].reason` (« out of acceptable range
 * (min: X, max: Y) »). On en extrait le minimum/maximum pour l'afficher.
 */
export function parseLifiError(status: number, json: unknown): SwapError {
  const j = (json ?? {}) as {
    message?: unknown;
    code?: unknown;
    minAmount?: unknown;
    errors?: {
      failed?: { subpaths?: Record<string, { errorType?: string; message?: string }[]> }[];
      filteredOut?: { reason?: string }[];
    };
  };
  const msg = String(j.message ?? '');
  const lower = msg.toLowerCase();
  const code = Number(j.code);

  if (status === 429) return new SwapError('RATE_LIMITED', msg || 'Too many requests');
  if (status >= 500) return new SwapError('PROVIDER_UNAVAILABLE', msg || `LI.FI ${status}`);
  if (code === 1011 || lower.includes('deny list') || lower.includes('is invalid')) {
    return new SwapError('INVALID_TOKEN', msg);
  }
  if (lower.includes('invalid') && lower.includes('address')) return new SwapError('INVALID_ADDRESS', msg);
  if (lower.includes('slippage')) return new SwapError('SLIPPAGE_TOO_HIGH', msg);
  if (lower.includes('amount is too low') || lower.includes('minimum')) {
    return new SwapError('AMOUNT_BELOW_MINIMUM', msg, j.minAmount ? { min: String(j.minAmount) } : undefined);
  }

  // Détail des sous-routes : minimum lisible « (min ~0.0004081 eth) ».
  const messages: string[] = [];
  for (const f of j.errors?.failed ?? []) {
    for (const list of Object.values(f.subpaths ?? {})) for (const sp of list) if (sp.message) messages.push(sp.message);
  }
  for (const f of j.errors?.filteredOut ?? []) if (f.reason) messages.push(f.reason);
  const joined = messages.join(' | ');
  const mMin = joined.match(/min ~?([\d.]+)\s*([a-z0-9]+)/i);
  const tooSmall = /too small|below minimum|amount too low/i.test(joined);
  const tooLarge = /too (large|big)|above maximum|exceeds max/i.test(joined);
  if (tooSmall || (mMin && !tooLarge)) {
    return new SwapError('AMOUNT_BELOW_MINIMUM', msg, mMin ? { min: mMin[1], symbol: mMin[2].toUpperCase() } : undefined);
  }
  if (tooLarge) {
    const mMax = joined.match(/max ~?([\d.]+)\s*([a-z0-9]+)/i);
    return new SwapError('AMOUNT_ABOVE_MAXIMUM', msg, mMax ? { max: mMax[1], symbol: mMax[2].toUpperCase() } : undefined);
  }
  if (/liquidity/i.test(joined + lower)) return new SwapError('NO_LIQUIDITY', msg);
  return new SwapError('NO_ROUTE', msg || 'No route');
}

/** L'erreur vient-elle de la config des frais intégrateur (→ réessayer sans fee) ? */
function isFeeConfigError(e: SwapError): boolean {
  /*
   * La configuration des frais INTÉGRATEUR seulement. « fee » seul attrapait
   * « montant trop faible pour couvrir les frais » : on redemandait alors un
   * devis SANS frais Kalyx — latence doublée et frais perdus.
   */
  if (e.code === 'AMOUNT_BELOW_MINIMUM' || e.code === 'AMOUNT_ABOVE_MAXIMUM' || e.code === 'NO_LIQUIDITY') return false;
  // Validation du paramètre (« "fee" must be… », fee_percentage…) comprise.
  return /integrator|["']?fee["']? must|fee[ _-]?(config|recipient|percent|percentage|bps)|invalid fee/i.test(e.message);
}

/** Clé locale : en direct, comme avant. Sans clé : par le relais Kalyx (clé côté serveur), LI.FI public en repli. */
async function quoteFetch(qs: URLSearchParams, headers: Record<string, string>): Promise<Response> {
  const direct = () => fetch(`${API}/quote?${qs.toString()}`, { headers });
  if (KEY) return direct();
  return (await relayOrDirect('lifi', `/lifi/v1/quote?${qs.toString()}`, direct, undefined, RELAY_QUOTE_TIMEOUT_MS))!;
}

async function fetchQuote(params: QuoteParams, withFee: boolean): Promise<SwapQuote | null> {
  const FEE_RECIPIENT = (typeof process !== 'undefined' && process.env.EXPO_PUBLIC_FEE_RECIPIENT_EVM) || '';
  const qs = new URLSearchParams({
    fromChain: String(params.fromChainId),
    toChain: String(params.toChainId),
    fromToken: params.fromToken,
    toToken: params.toToken,
    fromAmount: params.fromAmount.toString(),
    fromAddress: params.fromAddress,
    integrator: KALYX_INTEGRATOR,
    slippage: String(params.slippage && params.slippage > 0 ? params.slippage : Number(DEFAULT_SLIPPAGE)),
  });
  if (params.toAddress) {
    qs.set('toAddress', params.toAddress);
  }

  const isEarn = params.isEarn === true;
  const EARN_FEE = '0'; // 0% pour le Staking/Earn
  const feeToSet = isEarn ? EARN_FEE : params.feeBps !== undefined ? String(params.feeBps / 10_000) : String(kalyxFeeFraction());
  const feeRequested = withFee && feeToSet !== '0';
  if (feeRequested) {
    qs.set('fee', feeToSet);
    if (FEE_RECIPIENT) qs.set('feeRecipient', FEE_RECIPIENT);
  }


  const headers: Record<string, string> = {
    'Accept': 'application/json',
    'User-Agent': 'KalyxWallet/0.0.1',
  };
  if (KEY) headers['x-lifi-api-key'] = KEY;

  let retries = 1;
  // eslint-disable-next-line no-constant-condition
  while (true) {
    try {
      const res = await withTimeout(
        quoteFetch(qs, headers),
        TIMEOUT,
        () => new Error('timeout'),
      );
      if (!res.ok) {
        // Retry on transient server errors (5xx, 429 rate-limit).
        if ((res.status >= 500 || res.status === 429) && retries > 0) {
          retries--;
          await new Promise((r) => setTimeout(r, 1500));
          continue;
        }
        const errJson = await res.json().catch(() => ({}));
        throw parseLifiError(res.status, errJson);
      }
      const parsed = parseSwapQuote(await res.json());
      if (!parsed) throw new SwapError('PROVIDER_UNAVAILABLE', 'Réponse LI.FI incomplète');
      // Si on arrive ici avec feeRequested, LI.FI a accepté la config (sinon
      // il aurait renvoyé une erreur "integrator"/"fee" interceptée plus bas).
      parsed.kalyxFeeApplied = feeRequested ? Number(feeToSet) : 0;
      return parsed;
    } catch (e) {
      if (e instanceof SwapError) throw e;
      // Retry once on timeout.
      if (retries > 0 && e instanceof Error && e.message === 'timeout') {
        retries--;
        await new Promise((r) => setTimeout(r, 1500));
        continue;
      }
      throw new SwapError('NETWORK', e instanceof Error ? e.message : 'network');
    }
  }
}

/**
 * Devis LI.FI. Lève un SwapError précis (jamais `null` silencieux) ; le repli
 * SANS fee intégrateur n'est tenté que si LI.FI refuse la config des frais
 * (portail incomplet) — pas sur un « no route », qui doublerait la latence.
 */
export async function getSwapQuote(params: QuoteParams): Promise<SwapQuote | null> {
  // Jamais de repli SANS commission : un échange gratuit passerait inaperçu. Si LI.FI refuse la configuration
  // des frais, l'erreur est remontée (le portail est vérifié : intégrateur « nova », adresses de réception).
  return fetchQuote(params, true);
}
