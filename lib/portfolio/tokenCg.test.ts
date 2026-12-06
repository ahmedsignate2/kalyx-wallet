import { cgOfToken } from './tokenCg';

describe('identifiant CoinGecko des jetons connus', () => {
  it('l’or sur Solana et l’USDC ont leur identifiant (variation 24 h, historique)', () => {
    expect(cgOfToken('solana', 'AymATz4TCL9sWNEEV9Kvyz45CHVhDZ6kUgjTJPzLpU9P')).toBe('tether-gold');
    expect(cgOfToken('solana', 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v')).toBe('usd-coin');
  });
  it('contrat EVM sans tenir compte de la casse ; mint Solana exact', () => {
    expect(cgOfToken('ethereum', '0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48')).toBe('usd-coin');
    expect(cgOfToken('solana', 'epjfwdd5aufqssqem2qn1xzybapc8g4wegGkZwyTDt1v')).toBeUndefined();
  });
  it('stablecoins et jetons courants sur Base, Avalanche et BNB', () => {
    expect(cgOfToken('base', '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913')).toBe('usd-coin');
    expect(cgOfToken('avalanche', '0x2b2C81e08f1Af8835a78Bb2A90AE924ACE0eA4bE')).toBe('benqi-liquid-staked-avax');
    expect(cgOfToken('bnb', '0x55d398326f99059fF775485246999027B3197955')).toBe('tether');
  });
  it('jeton inconnu : aucun identifiant deviné', () => {
    expect(cgOfToken('solana', 'FakeUSDCmint1111111111111111111111111111111')).toBeUndefined();
    expect(cgOfToken('ethereum', undefined)).toBeUndefined();
  });
});
