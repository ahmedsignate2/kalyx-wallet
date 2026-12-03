import { GOLD_FALLBACK_BPS, GOLD_MINT_SOLANA, GOLD_TARGET_BPS, PREMIUM_FEE_BPS, goldFeeBps, premiumFee, premiumKind } from './premium';

const USDC_SOL = 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v';
const ZERO = '0x0000000000000000000000000000000000000000';

describe('premiumKind', () => {
  it('reconnaît l’or, l’ETH et le BTC par contrat', () => {
    expect(premiumKind({ token: GOLD_MINT_SOLANA })).toBe('gold');
    expect(premiumKind({ token: '0x45804880De22913dAFE09f4980848ECE6EcbAf78' })).toBe('gold');
    expect(premiumKind({ token: '0xC02aaA39b223FE8D0A0e5C4F27eAD9083C756Cc2' })).toBe('eth');
    expect(premiumKind({ token: '0x2260FAC5E5542a773Aa44fBCfeDf7C193bc2C599' })).toBe('btc');
    expect(premiumKind({ token: 'cbbtcf3aa214zXHbiAZQwf4122FBYbraNdFqgw4iMij' })).toBe('btc');
  });
  it('natif : dépend de la monnaie de la chaîne', () => {
    expect(premiumKind({ token: ZERO, nativeSymbol: 'ETH' })).toBe('eth');
    expect(premiumKind({ token: ZERO, nativeSymbol: 'POL' })).toBeNull();
    expect(premiumKind({ token: '11111111111111111111111111111111', nativeSymbol: 'SOL' })).toBeNull();
  });
  it('symbole en repli, natif jamais jugé sur un symbole de jeton', () => {
    expect(premiumKind({ token: 'X', symbol: 'wbtc' })).toBe('btc');
    expect(premiumKind({ token: ZERO, nativeSymbol: 'BNB', symbol: 'ETH' })).toBeNull();
  });
});

describe('premiumFee', () => {
  it('couple normal : null (taux du parrainage)', () => {
    expect(premiumFee({ token: USDC_SOL, symbol: 'USDC' }, { token: '11111111111111111111111111111111', nativeSymbol: 'SOL' })).toBeNull();
  });
  it('ETH ou BTC d’un côté : taux fixe', () => {
    expect(premiumFee({ token: USDC_SOL }, { token: ZERO, nativeSymbol: 'ETH' })).toEqual({ bps: PREMIUM_FEE_BPS, gold: false });
  });
  it('l’or l’emporte', () => {
    expect(premiumFee({ token: ZERO, nativeSymbol: 'ETH' }, { token: GOLD_MINT_SOLANA })).toEqual({ bps: GOLD_FALLBACK_BPS, gold: true });
  });
});

describe('goldFeeBps', () => {
  const base = { inDecimals: 6, outDecimals: 6, inUsd: 1, outUsd: 3741 };
  it('complète le coût du marché jusqu’à 2 %', () => {
    // 100 USDC → 0,026721 XAUt0 à 3741 $ : coût ≈ 3,7 bps.
    expect(goldFeeBps({ ...base, inAmount: 100_000_000n, outAmount: 26_721n })).toBe(196);
  });
  it('marché plus cher que la cible : 0', () => {
    expect(goldFeeBps({ ...base, inAmount: 100_000_000n, outAmount: 26_000n })).toBe(0);
  });
  it('prix absent ou aberrant : taux de repli', () => {
    expect(goldFeeBps({ ...base, inUsd: null, inAmount: 1n, outAmount: 1n })).toBe(GOLD_FALLBACK_BPS);
    expect(goldFeeBps({ ...base, inAmount: 100_000_000n, outAmount: 10_000n })).toBe(GOLD_FALLBACK_BPS);
  });
  it('jamais au-dessus de la cible', () => {
    expect(goldFeeBps({ ...base, inAmount: 100_000_000n, outAmount: 27_000n })).toBeLessThanOrEqual(GOLD_TARGET_BPS);
  });
});
