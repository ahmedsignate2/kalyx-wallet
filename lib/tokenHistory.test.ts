import { filterTokenTxs } from './tokenHistory';
import { tokenDeltaTx } from '../src/domain/chains/solHistory';

const tx = (o: Partial<import('../src').TxSummary>) => ({ chain: 'ethereum', hash: Math.random().toString(), from: 'a', to: 'b', value: 1n, timestamp: 1, direction: 'out' as const, status: 'success' as const, ...o });

describe('historique d’un jeton', () => {
  it('jeton : garde son contrat (et la jambe d’un échange), quelle que soit la casse', () => {
    const txs = [tx({ contract: '0xAbC', asset: 'USDC' }), tx({ contract: '0xdef', asset: 'USDT' }), tx({ asset: 'ETH' }), tx({ legs: [{ direction: 'in', value: 2n, contract: '0xabc' }] })];
    expect(filterTokenTxs(txs, { contract: '0xabc', symbol: 'USDC' }, { nativeSymbol: 'ETH' })).toHaveLength(2);
  });
  it('natif : seulement les mouvements sans contrat', () => {
    const txs = [tx({ contract: '0xabc', asset: 'USDC' }), tx({ asset: 'ETH' }), tx({})];
    expect(filterTokenTxs(txs, { symbol: 'ETH' }, { nativeSymbol: 'ETH' })).toHaveLength(2);
  });
  it('Solana : un versement qui ne touche que le compte de jeton est vu (commission)', () => {
    const owner = 'Own1111111111111111111111111111111111111111';
    const mint = 'So11111111111111111111111111111111111111112';
    const r = tokenDeltaTx(owner, mint, 'sig', {
      blockTime: 100,
      meta: {
        preTokenBalances: [{ mint, owner, uiTokenAmount: { amount: '1000', decimals: 9 } }, { mint, owner: 'Pay', uiTokenAmount: { amount: '5000', decimals: 9 } }],
        postTokenBalances: [{ mint, owner, uiTokenAmount: { amount: '1361', decimals: 9 } }, { mint, owner: 'Pay', uiTokenAmount: { amount: '4639', decimals: 9 } }],
      },
    }, 'wSOL');
    expect(r).toMatchObject({ direction: 'in', value: 361n, asset: 'wSOL', decimals: 9, from: 'Pay', to: owner, timestamp: 100 });
  });
  it('Solana : aucune variation de ce jeton → rien', () => {
    expect(tokenDeltaTx('o', 'm', 's', { meta: { preTokenBalances: [], postTokenBalances: [] } })).toBeNull();
  });
});
