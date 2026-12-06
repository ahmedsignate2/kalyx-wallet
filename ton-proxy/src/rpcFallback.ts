/**
 * SECOURS DU RELAIS RPC : quand Alchemy / Helius ne répondent pas (quota, panne,
 * délai), le relais interroge LUI-MÊME des nœuds publics, puis, en dernier
 * recours, rend la dernière réponse connue pour les écrans d'affichage.
 *
 * Fonctions pures (testées sans Cloudflare, `rpcFallback.test.ts`) : la liste des
 * nœuds, les méthodes que ces nœuds comprennent, la validation d'une réponse
 * JSON-RPC, et les méthodes dont une copie un peu ancienne est acceptable.
 */

/** Nœuds publics par réseau (même liste que l'app, réseaux principaux). `solana-mainnet` = Solana. */
export const PUBLIC_RPC: Record<string, string[]> = {
  'eth-mainnet': ['https://ethereum-rpc.publicnode.com', 'https://eth.drpc.org'],
  'bnb-mainnet': ['https://bsc-rpc.publicnode.com', 'https://bsc-dataseed.binance.org'],
  'polygon-mainnet': ['https://polygon-bor-rpc.publicnode.com', 'https://polygon.drpc.org'],
  'base-mainnet': ['https://base-rpc.publicnode.com', 'https://base.drpc.org', 'https://mainnet.base.org'],
  'arb-mainnet': ['https://arbitrum-one-rpc.publicnode.com', 'https://arbitrum.drpc.org', 'https://arb1.arbitrum.io/rpc'],
  'opt-mainnet': ['https://optimism-rpc.publicnode.com', 'https://optimism.drpc.org', 'https://mainnet.optimism.io'],
  'avax-mainnet': ['https://avalanche-c-chain-rpc.publicnode.com', 'https://avalanche.drpc.org', 'https://api.avax.network/ext/bc/C/rpc'],
  'linea-mainnet': ['https://linea-rpc.publicnode.com', 'https://linea.drpc.org'],
  'scroll-mainnet': ['https://scroll-rpc.publicnode.com', 'https://scroll.drpc.org'],
  'gnosis-mainnet': ['https://gnosis-rpc.publicnode.com', 'https://gnosis.drpc.org'],
  'mantle-mainnet': ['https://mantle-rpc.publicnode.com', 'https://mantle.drpc.org'],
  'celo-mainnet': ['https://celo-rpc.publicnode.com', 'https://celo.drpc.org'],
  'sonic-mainnet': ['https://sonic-rpc.publicnode.com', 'https://sonic.drpc.org'],
  'unichain-mainnet': ['https://mainnet.unichain.org', 'https://unichain.drpc.org'],
  'solana-mainnet': ['https://solana-rpc.publicnode.com', 'https://api.mainnet-beta.solana.com'],
};

/** Nœuds publics d'un réseau, `[]` si le réseau n'a pas de secours public (le relais répond alors comme avant). */
export const publicNodes = (slug: string): string[] => PUBLIC_RPC[slug] ?? [];

/**
 * Méthodes comprises par un nœud PUBLIC. Les méthodes propres à Alchemy
 * (`alchemy_*`, `eth_simulateV1`) et à Helius (`getAssetsByOwner`, `getAsset`)
 * n'existent pas chez eux : une requête qui en contient ne passe pas au secours.
 */
const PUBLIC_METHODS = new Set([
  'eth_call', 'eth_getBalance', 'eth_blockNumber', 'eth_chainId', 'eth_getTransactionCount', 'eth_estimateGas',
  'eth_gasPrice', 'eth_maxPriorityFeePerGas', 'eth_feeHistory', 'eth_getTransactionReceipt', 'eth_getTransactionByHash',
  'eth_getCode', 'eth_getBlockByNumber', 'eth_sendRawTransaction',
  'getBalance', 'getAccountInfo', 'getMultipleAccounts', 'getTokenAccountsByOwner', 'getTokenAccountBalance',
  'getSignaturesForAddress', 'getTransaction', 'getSignatureStatuses', 'getLatestBlockhash', 'getFeeForMessage',
  'getMinimumBalanceForRentExemption', 'getRecentPrioritizationFees', 'getSlot', 'getBlockHeight', 'getEpochInfo',
  'simulateTransaction', 'sendTransaction',
]);

/** Toutes les méthodes de la requête sont comprises par un nœud public. */
export const publicCanServe = (methods: string[]): boolean => methods.length > 0 && methods.every((m) => PUBLIC_METHODS.has(m));

/**
 * Méthodes d'AFFICHAGE : une copie de quelques minutes est acceptable quand plus
 * rien ne répond. Jamais les valeurs qui servent à construire ou diffuser une
 * transaction (nonce, frais, blockhash, simulation), ni les envois.
 */
const STALE_OK = new Set([
  'eth_getBalance', 'alchemy_getTokenBalances', 'alchemy_getTokenMetadata', 'alchemy_getAssetTransfers',
  'getBalance', 'getTokenAccountsByOwner', 'getSignaturesForAddress', 'getTransaction', 'getAssetsByOwner', 'getAsset',
]);

export const staleAllowed = (methods: string[]): boolean => methods.length > 0 && methods.every((m) => STALE_OK.has(m));

/** Âge maximal d'une copie rendue en dernier recours (secondes). */
export const STALE_SECONDS = 900;

/** Délai laissé à chaque nœud public (ms), en parallèle. */
export const FALLBACK_TIMEOUT_MS = 4_000;

type Rpc = { id?: unknown; result?: unknown; error?: unknown };

const okOne = (call: unknown, reply: unknown): boolean => {
  if (!reply || typeof reply !== 'object') return false;
  const r = reply as Rpc;
  const id = (call as { id?: unknown } | null)?.id;
  return r.error === undefined && r.result !== undefined && r.id === id;
};

/**
 * Réponse JSON-RPC exploitable : pour chaque appel, un `result` (pas d'`error`) avec le MÊME
 * `id`. Un lot doit revenir complet. Une réponse d'erreur d'un nœud public n'est pas une réponse.
 */
export function validReply(requestBody: string, replyText: string): boolean {
  let req: unknown;
  let rep: unknown;
  try {
    req = JSON.parse(requestBody);
    rep = JSON.parse(replyText);
  } catch {
    return false;
  }
  if (Array.isArray(req)) {
    if (!Array.isArray(rep) || rep.length !== req.length) return false;
    return req.every((c) => okOne(c, (rep as Rpc[]).find((x) => x && x.id === (c as { id?: unknown }).id)));
  }
  return okOne(req, rep);
}

/**
 * Premier nœud qui donne une réponse VALIDE, tous interrogés en parallèle (pas un
 * par un : un nœud mort ne coûte pas son délai). `null` si aucun ne répond.
 * `fetcher` est injecté (tests) ; en production c'est `fetch`.
 */
export async function raceNodes(
  nodes: string[],
  body: string,
  fetcher: (url: string, init: { method: string; headers: Record<string, string>; body: string; signal: AbortSignal }) => Promise<{ ok: boolean; text(): Promise<string> }>,
  timeoutMs = FALLBACK_TIMEOUT_MS,
): Promise<{ text: string; node: string } | null> {
  if (!nodes.length) return null;
  const stop = new AbortController();
  const timer = setTimeout(() => stop.abort(), timeoutMs);
  try {
    return await new Promise((resolve) => {
      let left = nodes.length;
      const done = () => {
        left -= 1;
        if (left === 0) resolve(null);
      };
      for (const node of nodes) {
        fetcher(node, { method: 'POST', headers: { 'content-type': 'application/json' }, body, signal: stop.signal })
          .then(async (res) => {
            const text = await res.text();
            if (res.ok && validReply(body, text)) resolve({ text, node });
            else done();
          })
          .catch(done);
      }
    });
  } finally {
    clearTimeout(timer);
    stop.abort();
  }
}
