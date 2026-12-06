import { checkSolanaBalanceDeltas, balancesFromSimulation, SOL_SLACK_LAMPORTS } from './solanaGuard';

const SOL = 1_000_000_000n;
describe('contrôle des soldes d’un échange Solana', () => {
  it('SOL → jeton : sortie = montant + frais, acceptée', () => {
    const r = checkSolanaBalanceDeltas({ lamports: 5n * SOL, tokens: 0n }, { lamports: 4n * SOL - 5_000_000n, tokens: 0n }, { fromMint: null, fromAmount: SOL });
    expect(r.ok).toBe(true);
  });
  it('SOL → jeton : un transfert caché de plus que la marge est refusé', () => {
    const r = checkSolanaBalanceDeltas({ lamports: 5n * SOL, tokens: 0n }, { lamports: 3n * SOL, tokens: 0n }, { fromMint: null, fromAmount: SOL });
    expect(r).toMatchObject({ ok: false, reason: 'SOL_DRAIN' });
  });
  it('jeton → SOL : le SOL ne doit presque pas bouger, le jeton pas plus que le montant', () => {
    const e = { fromMint: 'EPjF', fromAmount: 100n };
    expect(checkSolanaBalanceDeltas({ lamports: SOL, tokens: 500n }, { lamports: SOL - 2_000_000n, tokens: 400n }, e).ok).toBe(true);
    expect(checkSolanaBalanceDeltas({ lamports: SOL, tokens: 500n }, { lamports: SOL, tokens: 399n }, e)).toMatchObject({ ok: false, reason: 'TOKEN_DRAIN', excess: 1n });
    expect(checkSolanaBalanceDeltas({ lamports: SOL, tokens: 500n }, { lamports: SOL - SOL_SLACK_LAMPORTS - 1n, tokens: 400n }, e)).toMatchObject({ ok: false, reason: 'SOL_DRAIN' });
  });
  it('un solde qui monte (réception) n’est jamais un problème', () => {
    expect(checkSolanaBalanceDeltas({ lamports: SOL, tokens: 0n }, { lamports: 2n * SOL, tokens: 0n }, { fromMint: 'X', fromAmount: 1n }).ok).toBe(true);
  });
  it('lecture de la simulation : comptes manquants ou mal formés → null', () => {
    expect(balancesFromSimulation(undefined, 0)).toBeNull();
    expect(balancesFromSimulation([{ lamports: 5 }], 1)).toBeNull();
    expect(balancesFromSimulation([{ lamports: 5 }, { data: { parsed: { info: { tokenAmount: { amount: '42' } } } } }], 1)).toEqual({ lamports: 5n, tokens: 42n });
    expect(balancesFromSimulation([{ lamports: 5 }, null], 1)).toEqual({ lamports: 5n, tokens: 0n });
  });
});
