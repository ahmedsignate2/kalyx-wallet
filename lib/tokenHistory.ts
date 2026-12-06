/**
 * HISTORIQUE D'UN JETON (fiche jeton) : seulement les mouvements de CE jeton.
 *
 * - Jeton SPL (Solana) : lu sur ses comptes de jeton, qui seuls voient les
 *   versements faits par un programme (commission, distribution) — voir
 *   SolanaChainAdapter.getTokenHistory.
 * - Ailleurs : l'historique de l'adresse, filtré sur le contrat du jeton (ou la
 *   jambe d'un échange qui le concerne) ; pour un natif, les mouvements sans
 *   contrat.
 */
import { getAdapter, type ChainConfig, type TxSummary } from '../src';

export type TokenRef = { contract?: string; symbol: string; decimals?: number };

const same = (a?: string, b?: string) => !!a && !!b && a.toLowerCase() === b.toLowerCase();

/** Pur : garde les transactions qui touchent ce jeton (testé). */
export function filterTokenTxs(txs: TxSummary[], token: TokenRef, chain: Pick<ChainConfig, 'nativeSymbol'>): TxSummary[] {
  if (token.contract) {
    return txs.filter((tx) => same(tx.contract, token.contract) || !!tx.legs?.some((l) => same(l.contract, token.contract)));
  }
  const native = chain.nativeSymbol.toUpperCase();
  return txs.filter((tx) => !tx.contract && (!tx.asset || ['NATIVE', native].includes(tx.asset.toUpperCase())));
}

export async function loadTokenHistory(chain: ChainConfig, owner: string, token: TokenRef, limit = 20): Promise<TxSummary[]> {
  const adapter = getAdapter(chain.id) as ReturnType<typeof getAdapter> & { getTokenHistory?: (a: string, m: string, l?: number, s?: string) => Promise<TxSummary[]> };
  if (chain.family === 'solana' && token.contract && adapter.getTokenHistory) {
    return adapter.getTokenHistory(owner, token.contract, limit, token.symbol);
  }
  return filterTokenTxs(await adapter.getHistory(owner), token, chain).slice(0, limit);
}
