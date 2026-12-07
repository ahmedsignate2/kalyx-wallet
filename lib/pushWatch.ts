/** Liste des adresses surveillées pour les notifications de réception (fonction pure, sans dépendance). */

/** Réseaux surveillés au plus par appareil (borne côté relais : 6 adresses). */
const MAX_WATCH = 6;

/** Identifiant de réseau de l'app → réseau du relais. */
export const PUSH_SLUG: Record<string, string> = {
  ethereum: 'eth-mainnet', base: 'base-mainnet', bnb: 'bnb-mainnet', polygon: 'polygon-mainnet',
  arbitrum: 'arb-mainnet', optimism: 'opt-mainnet', avalanche: 'avax-mainnet', solana: 'solana-mainnet', ton: 'ton-mainnet',
};

export type PushWatch = { chain: string; address: string };

/**
 * Adresses à surveiller : le compte actif, sur Solana et TON (si le compte en a une) et sur les réseaux EVM où
 * le portefeuille détient quelque chose. Sans information, Ethereum et Base. Au plus `MAX_WATCH`.
 */
export function watchList(opts: { evmAddress?: string; solAddress?: string; tonAddress?: string; heldChains: string[] }): PushWatch[] {
  const out: PushWatch[] = [];
  if (opts.solAddress) out.push({ chain: 'solana-mainnet', address: opts.solAddress });
  if (opts.tonAddress) out.push({ chain: 'ton-mainnet', address: opts.tonAddress });
  if (opts.evmAddress) {
    const held = opts.heldChains.map((c) => PUSH_SLUG[c]).filter((s): s is string => !!s && s !== 'solana-mainnet' && s !== 'ton-mainnet');
    const evm = [...new Set(held.length ? held : ['eth-mainnet', 'base-mainnet'])];
    for (const chain of evm) out.push({ chain, address: opts.evmAddress });
  }
  return out.slice(0, MAX_WATCH);
}
