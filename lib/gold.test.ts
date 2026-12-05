jest.mock('@react-native-async-storage/async-storage', () => require('@react-native-async-storage/async-storage/jest/async-storage-mock'));
jest.mock('./swapBalance', () => ({ readSwapBalance: jest.fn() }));
jest.mock('../src', () => ({ GOLD_MINT_SOLANA: 'AymATz4TCL9sWNEEV9Kvyz45CHVhDZ6kUgjTJPzLpU9P', NATIVE_TOKEN: '0x0000000000000000000000000000000000000000', getBestQuote: jest.fn(), getMarketsByIds: jest.fn() }));

import { OZ_IN_G, SOL_RESERVE, gramsOf, pendingSource, pickGoldSource, maxGoldBuy, goldTotalCostPct, rawOfGrams, readGoldPending, writeGoldPending } from './gold';

const prices = { usdc: 0.95, sol: 60 };

describe('grammes', () => {
  it('1 jeton = 1 once', () => {
    expect(gramsOf(1_000_000n)).toBeCloseTo(OZ_IN_G, 6);
    expect(rawOfGrams(OZ_IN_G)).toBe(1_000_000n);
    expect(rawOfGrams(-1)).toBe(0n);
  });
});

describe('pickGoldSource', () => {
  it('USDC d’abord', () => {
    expect(pickGoldSource(10, { usdc: 20_000_000n, sol: 10n ** 9n }, prices)).toEqual({ token: 'usdc', amount: 10_526_316n });
  });
  it('sinon SOL, en gardant la réserve', () => {
    const s = pickGoldSource(30, { usdc: 0n, sol: 10n ** 9n }, prices);
    expect(s).toEqual({ token: 'sol', amount: 500_000_000n });
    expect(pickGoldSource(60, { usdc: 0n, sol: 10n ** 9n }, prices)).toBeNull(); // 1 SOL pile : la réserve manque
  });
  it('montant nul : rien', () => {
    expect(pickGoldSource(0, { usdc: 10n ** 9n, sol: 10n ** 9n }, prices)).toBeNull();
  });
});

describe('achat par carte en attente', () => {
  const p = { owner: 'me', fiatAmount: 50, fiat: 'eur', at: Date.now() };
  it('montant exact si possible', () => {
    expect(pendingSource(p, { usdc: 0n, sol: 2n * 10n ** 9n }, prices)?.token).toBe('sol');
  });
  it('cours qui a bougé : tout le SOL arrivé, moins la réserve', () => {
    const sol = 800_000_000n; // 48 € : un peu moins que voulu
    expect(pendingSource(p, { usdc: 0n, sol }, prices)).toEqual({ token: 'sol', amount: sol - SOL_RESERVE });
  });
  it('rien d’arrivé : null', () => {
    expect(pendingSource(p, { usdc: 0n, sol: 20_000_000n }, prices)).toBeNull();
  });
  it('stockage : par compte, oublié après 24 h', async () => {
    await writeGoldPending(p);
    expect(await readGoldPending('me')).toEqual(p);
    expect(await readGoldPending('other')).toBeNull();
    await writeGoldPending({ ...p, at: Date.now() - 25 * 3600_000 });
    expect(await readGoldPending('me')).toBeNull();
    await writeGoldPending(null);
    expect(await readGoldPending('me')).toBeNull();
  });
});

describe('réserve SOL et achat maximal', () => {
  const pr = { usdc: 0.92, sol: 58.2 };
  it('déjà détenteur d’or : réserve réduite, 1 € devient possible avec 0,02131 SOL', () => {
    const bal = { usdc: 95_010n, sol: 21_310_000n };
    expect(pickGoldSource(1, bal, pr)).toBeNull(); // compte d'or à créer : réserve pleine
    expect(pickGoldSource(1, { ...bal, gold: 281n }, pr)?.token).toBe('sol');
  });
  it('propose le plus gros achat possible, sans dépasser', () => {
    const bal = { usdc: 95_010n, sol: 21_310_000n, gold: 281n };
    const m = maxGoldBuy(bal, pr)!;
    expect(m.asset).toBe('SOL');
    expect(m.fiat).toBeCloseTo(1.05, 2);
    expect(pickGoldSource(m.fiat, bal, pr)).not.toBeNull();
    expect(maxGoldBuy({ usdc: 0n, sol: 1_000_000n }, pr)).toBeNull();
  });
});

describe('coût total affiché', () => {
  const pr = { goldOz: 3460, usdc: 0.92, sol: 58.2 };
  it('achat : part Kalyx + marché, ~2 %', () => {
    // 100 € en SOL → or reçu valant 98 € : 2 % au total.
    const sol = BigInt(Math.round((100 / pr.sol) * 1e9));
    const gold = BigInt(Math.round((98 / pr.goldOz) * 1e6));
    expect(goldTotalCostPct({ token: 'sol', amount: sol }, gold, pr, 1.86)).toBeCloseTo(2, 1);
  });
  it('vente : or → USDC', () => {
    const gold = BigInt(Math.round((10 / pr.goldOz) * 1e6));
    const usdc = BigInt(Math.round((9.8 / pr.usdc) * 1e6));
    expect(goldTotalCostPct({ token: 'gold', amount: gold }, usdc, pr, 1.9)).toBeCloseTo(2, 0);
  });
  it('mesure aberrante : on retombe sur la part Kalyx', () => {
    expect(goldTotalCostPct({ token: 'usdc', amount: 1_000_000n }, 1n, pr, 1.9)).toBe(1.9);
  });
});
