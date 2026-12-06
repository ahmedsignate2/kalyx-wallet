/**
 * Contrats LI.FI officiels par réseau EVM (liste relevée sur li.quest/v1/chains).
 * Fichier PUR, sans dépendance : l'app (garde des devis) et le relais (vérification
 * des swaps du parrainage) l'importent tous les deux.
 */

export const DIAMOND = '0x1231deb6f5749ef6ce6943a275a1d3e7486f4eae';

/** Contrat LI.FI par Chain ID EVM (hors cas général `DIAMOND`). */
const LIFI_DIAMONDS: Record<number, string> = {
  999: '0x0a0758d937d1059c356d4714e57f5df0239bce1a',
  1088: '0x24ca98fb6972f5ee05f0db00595c7f68d9fafd68',
  130: '0x864b314d4c5a0399368609581d3e8933a63b9232',
  1868: '0x864b314d4c5a0399368609581d3e8933a63b9232',
  57073: '0x864b314d4c5a0399368609581d3e8933a63b9232',
  14: '0x198fc70dfe05e755c81e54bd67bff3f729344b9b',
  2020: '0x452cf1b8597e6319cd21abd847312bf17e26d8d1',
  60808: '0x452cf1b8597e6319cd21abd847312bf17e26d8d1',
  2741: '0x4f8c9056bb8a3616693a76922fa35d53c056e5b3',
  2818: '0xf7ab42d00d2399f8a4fba2f15466be40709fe307',
  324: '0x341e94069f53234fe6dabef707ad424830525715',
  33139: '0x2dea447e7dc6cd2f10b31bf10dcb30f87e838417',
  42793: '0x977474593c982cfa8b197cae302e6d01f789435b',
  43111: '0x026f252016a7c47cdef1f05a3fc9e20c92a49c37',
  59144: '0xde1e598b81620773454588b85d6b5d4eec32573e',
  80094: '0xf909c4ae16622898b885b89d7f839e0244851c66',
  8217: '0x1255d17c1bc2f764d087536410879f2d0d8772fd',
  98866: '0x6f5c8bb0c5fe4eceac40ee1c238eab6bbb29761c',
};
/** Réseaux où LI.FI utilise le contrat général. */
const GENERIC = new Set([1, 42161, 8453, 56, 10, 137, 43114, 100, 1135, 122, 1329, 13371, 146, 1625, 204, 25, 252, 288, 30, 34443, 42220, 480, 5000, 534352, 81457]);

export function lifiContractFor(evmChainId: number): string | null {
  return LIFI_DIAMONDS[evmChainId] ?? (GENERIC.has(evmChainId) ? DIAMOND : null);
}
