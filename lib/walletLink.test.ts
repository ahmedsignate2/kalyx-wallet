import { linkMessage } from './walletLinkCode';

describe('lien EVM ↔ Solana (côté app)', () => {
  it('le texte signé est identique, octet pour octet, à celui du relais', () => {
    // Même valeur attendue que dans ton-proxy/src/walletLink.test.ts.
    expect(linkMessage('0x84E90B03E29C28B22C645AD6C0BADC9574995EB3', 'So11111111111111111111111111111111111111112')).toBe(
      'Kalyx wallet link\nEVM: 0x84e90b03e29c28b22c645ad6c0badc9574995eb3\nSolana: So11111111111111111111111111111111111111112',
    );
  });
});
