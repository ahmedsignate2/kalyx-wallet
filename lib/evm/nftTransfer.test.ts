import { nftRecipientError, nftTransferData } from './nftTransfer';

const A = '0x' + '1'.repeat(40);
const B = '0x' + '2'.repeat(40);
const C = '0x' + '3'.repeat(40);

describe('transfert de NFT EVM', () => {
  it('ERC-721 : safeTransferFrom(from, to, id)', () => {
    const d = nftTransferData('ERC721', A, B, '255');
    expect(d.slice(0, 10)).toBe('0x42842e0e');
    expect(d.length).toBe(10 + 64 * 3);
    expect(d.slice(-64)).toBe('ff'.padStart(64, '0'));
    expect(d.slice(10, 74)).toBe('1'.repeat(40).padStart(64, '0'));
  });
  it('ERC-1155 : quantité 1 et données vides', () => {
    const d = nftTransferData('ERC1155', A, B, '7');
    expect(d.slice(0, 10)).toBe('0xf242432a');
    expect(d.length).toBe(10 + 64 * 6);
    const words = d.slice(10).match(/.{64}/g)!;
    expect(BigInt('0x' + words[2])).toBe(7n);
    expect(BigInt('0x' + words[3])).toBe(1n);
    expect(BigInt('0x' + words[4])).toBe(0xa0n);
    expect(BigInt('0x' + words[5])).toBe(0n);
  });
  it('identifiants énormes (ENS, hash) acceptés', () => {
    const id = (2n ** 255n + 12345n).toString();
    expect(BigInt('0x' + nftTransferData('ERC721', A, B, id).slice(-64))).toBe(BigInt(id));
  });
  it('refuse adresse invalide, soi-même et le contrat', () => {
    expect(() => nftTransferData('ERC721', A, '0x12', '1')).toThrow();
    expect(nftRecipientError('bob', A, C)).toBe('nftSendBadAddress');
    expect(nftRecipientError(A.toUpperCase().replace('0X', '0x'), A, C)).toBe('nftSendSelf');
    expect(nftRecipientError(C, A, C)).toBe('nftSendToContract');
    expect(nftRecipientError(B, A, C)).toBeNull();
  });
});
