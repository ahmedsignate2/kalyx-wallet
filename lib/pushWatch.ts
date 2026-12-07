/** Liste des adresses surveillées pour les notifications de réception (fonction pure, sans dépendance). */

/** Réseaux surveillés au plus par appareil (borne côté relais : 8 adresses). */
const MAX_WATCH = 8;

/** Identifiant de réseau de l'app → réseau du relais. */
export const PUSH_SLUG: Record<string, string> = {
  ethereum: 'eth-mainnet', base: 'base-mainnet', bnb: 'bnb-mainnet', polygon: 'polygon-mainnet',
  arbitrum: 'arb-mainnet', optimism: 'opt-mainnet', avalanche: 'avax-mainnet', solana: 'solana-mainnet', ton: 'ton-mainnet', bitcoin: 'btc-mainnet',
};

export type PushWatch = { chain: string; address: string };

/**
 * Adresses à surveiller : le compte actif, sur Solana, TON et Bitcoin (si le compte en a une) et sur Ethereum, Base et les autres
 * réseaux EVM où le portefeuille détient quelque chose. Au plus `MAX_WATCH`.
 */
export function watchList(opts: { evmAddress?: string; solAddress?: string; tonAddress?: string; btcAddress?: string; heldChains: string[] }): PushWatch[] {
  const out: PushWatch[] = [];
  if (opts.solAddress) out.push({ chain: 'solana-mainnet', address: opts.solAddress });
  if (opts.tonAddress) out.push({ chain: 'ton-mainnet', address: opts.tonAddress });
  if (opts.btcAddress) out.push({ chain: 'btc-mainnet', address: opts.btcAddress });
  if (opts.evmAddress) {
    const held = opts.heldChains.map((c) => PUSH_SLUG[c]).filter((s): s is string => !!s && s !== 'solana-mainnet' && s !== 'ton-mainnet' && s !== 'btc-mainnet');
    // Ethereum et Base toujours : un premier dépôt arrive sur un réseau où le solde est encore nul, donc « non détenu ».
    const evm = [...new Set(['eth-mainnet', 'base-mainnet', ...held])];
    for (const chain of evm) out.push({ chain, address: opts.evmAddress });
  }
  return out.slice(0, MAX_WATCH);
}
