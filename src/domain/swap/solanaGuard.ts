/**
 * CONTRÔLE DES SOLDES d'un échange Solana, sur la SIMULATION, avant la diffusion.
 *
 * La transaction d'un échange est fabriquée par un serveur tiers (Jupiter,
 * LI.FI). La simulation seule répond à « va-t-elle échouer ? » : un transfert
 * vers un inconnu, glissé dans la transaction, la passerait. On compare donc les
 * soldes du compte AVANT et APRÈS simulation à ce que l'utilisateur a demandé :
 *  - jeton d'entrée natif (SOL) : sortie de SOL ≤ montant + marge (frais, loyers) ;
 *  - jeton d'entrée SPL : sortie de ce jeton ≤ montant, sortie de SOL ≤ marge.
 * Au-delà, l'échange est refusé et jamais envoyé.
 */

/** Marge en lamports : frais, priorité, loyers des comptes de jeton créés (0,02 SOL). */
export const SOL_SLACK_LAMPORTS = 20_000_000n;

export interface SolanaBalanceExpect {
  /** Mint du jeton d'entrée ; `null` = SOL natif. */
  fromMint: string | null;
  fromAmount: bigint;
}

export interface SolanaBalances {
  lamports: bigint;
  /** Somme des comptes de jeton du mint d'entrée (0 si natif). */
  tokens: bigint;
}

export type SolanaBalanceVerdict = { ok: true } | { ok: false; reason: 'SOL_DRAIN' | 'TOKEN_DRAIN'; excess: bigint };

export function checkSolanaBalanceDeltas(pre: SolanaBalances, post: SolanaBalances, e: SolanaBalanceExpect): SolanaBalanceVerdict {
  const solOut = pre.lamports - post.lamports;
  const solAllowed = (e.fromMint === null ? e.fromAmount : 0n) + SOL_SLACK_LAMPORTS;
  if (solOut > solAllowed) return { ok: false, reason: 'SOL_DRAIN', excess: solOut - solAllowed };
  if (e.fromMint !== null) {
    const tokOut = pre.tokens - post.tokens;
    if (tokOut > e.fromAmount) return { ok: false, reason: 'TOKEN_DRAIN', excess: tokOut - e.fromAmount };
  }
  return { ok: true };
}

/** Soldes lus dans une réponse `simulateTransaction` (`accounts`, jsonParsed) : [compte, ...comptes de jeton]. */
export function balancesFromSimulation(accounts: unknown, tokenCount: number): SolanaBalances | null {
  if (!Array.isArray(accounts) || accounts.length !== 1 + tokenCount) return null;
  const owner = accounts[0] as { lamports?: number } | null;
  if (!owner || typeof owner.lamports !== 'number') return null;
  let tokens = 0n;
  for (let i = 1; i <= tokenCount; i++) {
    const amount = (accounts[i] as { data?: { parsed?: { info?: { tokenAmount?: { amount?: string } } } } } | null)?.data?.parsed?.info?.tokenAmount?.amount;
    // Un compte de jeton absent après simulation = fermé (soldé) : 0.
    tokens += accounts[i] == null ? 0n : /^\d+$/.test(amount ?? '') ? BigInt(amount!) : 0n;
  }
  return { lamports: BigInt(owner.lamports), tokens };
}
