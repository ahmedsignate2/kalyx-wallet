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
  it('jeton inconnu : aucun identifiant deviné', () => {
    expect(cgOfToken('solana', 'FakeUSDCmint1111111111111111111111111111111')).toBeUndefined();
    expect(cgOfToken('ethereum', undefined)).toBeUndefined();
  });
});
