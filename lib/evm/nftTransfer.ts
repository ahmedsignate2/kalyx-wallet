/**
 * Transfert d'un NFT EVM (ERC-721 ou ERC-1155) : calldata de `safeTransferFrom`,
 * construit à la main (pur, testé) pour ne dépendre d'aucune ABI externe.
 *  - ERC-721  : safeTransferFrom(address from, address to, uint256 tokenId)       0x42842e0e
 *  - ERC-1155 : safeTransferFrom(address, address, uint256 id, uint256 1, bytes "") 0xf242432a
 */
const hex32 = (v: bigint) => v.toString(16).padStart(64, '0');
const addr32 = (a: string) => a.toLowerCase().replace(/^0x/, '').padStart(64, '0');
const isAddr = (a: string) => /^0x[0-9a-fA-F]{40}$/.test(a);

export type NftStandard = 'ERC721' | 'ERC1155';

export function nftTransferData(standard: NftStandard, from: string, to: string, tokenId: string): string {
  if (!isAddr(from) || !isAddr(to)) throw new Error('nftSendBadAddress');
  let id: bigint;
  try {
    id = BigInt(tokenId);
  } catch {
    throw new Error('nftSendBadAddress');
  }
  if (id < 0n) throw new Error('nftSendBadAddress');
  if (standard === 'ERC721') return `0x42842e0e${addr32(from)}${addr32(to)}${hex32(id)}`;
  // id, quantité 1, offset des données (5 × 32 = 0xa0), longueur 0.
  return `0xf242432a${addr32(from)}${addr32(to)}${hex32(id)}${hex32(1n)}${hex32(0xa0n)}${hex32(0n)}`;
}

/** Destinataire acceptable : adresse EVM, ni soi-même, ni le contrat du NFT (perte assurée). */
export function nftRecipientError(to: string, from: string, contract: string): 'nftSendBadAddress' | 'nftSendSelf' | 'nftSendToContract' | null {
  const t = to.trim();
  if (!isAddr(t)) return 'nftSendBadAddress';
  if (t.toLowerCase() === from.toLowerCase()) return 'nftSendSelf';
  if (t.toLowerCase() === contract.toLowerCase()) return 'nftSendToContract';
  return null;
}
