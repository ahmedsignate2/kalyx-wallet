import { isPartnerCode, normalizePartnerCode, partnerMessage } from './partnerCode';

describe('inscription partenaire (côté app)', () => {
  it('reconnaît et normalise un code, comme le relais', () => {
    expect(normalizePartnerCode('kp 2345-6789 abcd efgh')).toBe('KP-2345-6789-ABCD-EFGH');
    expect(isPartnerCode('KP-2345-6789-ABCD-EFGH')).toBe(true);
    expect(isPartnerCode('N8CKTNV')).toBe(false);
    expect(isPartnerCode('KB-ABCDEFGH')).toBe(false);
    expect(isPartnerCode('KP-2345-6789-ABCD')).toBe(false);
  });
  it('le message signé est identique, octet pour octet, à celui du relais', () => {
    // Même valeur attendue que dans ton-proxy/src/partnerEnroll.test.ts : si l'un change, l'autre doit changer.
    expect(partnerMessage('kp-2345-6789-abcd-efgh', '0x84E90B03E29C28B22C645AD6C0BADC9574995EB3', 'h-partner-device-0000000000000000')).toBe(
      'Kalyx partner enrollment\nCode: KP-2345-6789-ABCD-EFGH\nWallet: 0x84e90b03e29c28b22c645ad6c0badc9574995eb3\nDevice: h-partner-device-0000000000000000',
    );
  });
});
