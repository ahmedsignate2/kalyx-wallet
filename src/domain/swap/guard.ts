/**
 * CONTRÔLE D'UN DEVIS avant qu'il puisse être signé.
 *
 * La transaction d'un échange est construite ENTIÈREMENT par le serveur de
 * l'agrégateur (LI.FI, Jupiter) : destinataire du contrat, données, montant,
 * adresse à autoriser. L'app la signait telle quelle. Une API compromise ou
 * détournée pouvait donc faire approuver ses jetons à n'importe quel contrat,
 * ou livrer le résultat de l'échange à une autre adresse — et l'écran aurait
 * affiché le devis honnête.
 *
 * Ce qui est vérifié, sans faire confiance au serveur :
 *  - EVM : réseau = celui demandé ; contrat appelé ET adresse autorisée = le
 *    contrat LI.FI officiel de ce réseau (liste relevée le 28/09 sur
 *    li.quest/v1/chains) ; jeton et montant = ceux demandés ; l'adresse de
 *    réception figure dans les données (vérifié sur des devis réels : échange,
 *    pont EVM et pont vers Solana).
 *  - Solana : c'est bien nous qui payons les frais (la transaction nous
 *    concerne) ; montant = celui demandé. La simulation obligatoire avant envoi
 *    reste en place dans `submitSolanaSigned` (lib/solanaSubmit.ts), qui contrôle aussi
 *    les mouvements de soldes (voir `checkSolanaBalanceDeltas`).
 *
 * Un devis qui échoue est ÉCARTÉ, jamais signé. Relay (désactivé, sans clé)
 * n'a pas de contrat listé : ses devis EVM seraient écartés tant qu'on ne les
 * a pas relevés.
 */
import { base58 } from '@scure/base';
import { describeSolanaTransaction } from '../wc/solanaTx';
import type { SwapQuote } from './lifi';
import { STONFI_ROUTERS, tonSwapPaysUser } from './stonfi';

import { lifiContractFor } from './lifiContracts';

export { lifiContractFor };

const NATIVE_EVM = new Set(['0x0000000000000000000000000000000000000000', '0xeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee']);
const sameToken = (a: string, b: string) => {
  const x = a.toLowerCase();
  const y = b.toLowerCase();
  return x === y || (NATIVE_EVM.has(x) && NATIVE_EVM.has(y));
};

export interface SwapExpectation {
  /** Chain ID EVM de départ ; absent si le départ est Solana. */
  fromEvmChainId?: number;
  fromToken: string;
  fromAmount: bigint;
  /** Adresse qui paie (et signe). */
  fromAddress: string;
  /** Adresse qui reçoit, au format de la chaîne d'arrivée. */
  toAddress: string;
  /** Jeton d'arrivée choisi (EVM, hex) : un devis vers un autre jeton est refusé. */
  toToken?: string;
}

export type SwapQuoteRefusal =
  | 'WRONG_CHAIN'
  | 'UNKNOWN_CONTRACT'
  | 'UNKNOWN_SPENDER'
  | 'WRONG_TOKEN'
  | 'WRONG_AMOUNT'
  | 'RECEIVER_MISSING'
  | 'NOT_OUR_TX';

/** Adresse de réception telle qu'elle apparaît dans des données EVM (hex, sans 0x). */
function receiverHex(addr: string): string | null {
  if (/^0x[0-9a-fA-F]{40}$/.test(addr)) return addr.slice(2).toLowerCase();
  try {
    const b = base58.decode(addr);
    if (b.length === 32) return Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');
  } catch {
    /* ni EVM ni Solana */
  }
  return null;
}

/** Adresse « hors EVM » de LI.FI : le vrai destinataire (Solana…) est alors dans les données du pont. */
const NON_EVM_RECEIVER = '11f111f111f111f111f111f111f111f111f111f1';

/**
 * DESTINATAIRE lu dans les données d'un devis LI.FI, selon deux structures connues :
 *  - échange sur un réseau (`swapTokens…`) : (id, intégrateur, référent, DESTINATAIRE, montant, …) → 4e mot ;
 *  - pont (`startBridgeTokensVia…`, `swapAndStart…`) : le 1er mot pointe une `BridgeData`
 *    (id, pont, intégrateur, référent, jeton, DESTINATAIRE, montant…) → 6e mot de la structure.
 * Renvoie null pour toute autre forme : l'appelant garde alors son contrôle de présence.
 */
export function decodeLifiReceiver(data: string): string | null {
  const hex = data.replace(/^0x/, '').toLowerCase();
  if (hex.length < 8 + 64 * 6 || !/^[0-9a-f]+$/.test(hex)) return null;
  const body = hex.slice(8);
  const words: string[] = [];
  for (let i = 0; i + 64 <= body.length; i += 64) words.push(body.slice(i, i + 64));
  const isOffset = (w?: string) => !!w && /^0{58}[0-9a-f]{6}$/.test(w) && parseInt(w, 16) % 32 === 0 && parseInt(w, 16) >= 32 && parseInt(w, 16) < 0x4000;
  const isAddress = (w?: string) => !!w && /^0{24}[0-9a-f]{40}$/.test(w);
  // Pont : structure BridgeData pointée par le 1er mot.
  if (isOffset(words[0])) {
    const t = parseInt(words[0], 16) / 32;
    if (isOffset(words[t + 1]) && isOffset(words[t + 2]) && isAddress(words[t + 5])) return words[t + 5].slice(24);
  }
  // Échange sur un réseau : adresse au 4e mot, décalages aux 2e et 3e.
  if (isOffset(words[1]) && isOffset(words[2]) && isAddress(words[3])) return words[3].slice(24);
  return null;
}

export function checkSwapQuote(q: SwapQuote, e: SwapExpectation): { ok: true } | { ok: false; reason: SwapQuoteRefusal } {
  if (q.fromAmount !== e.fromAmount) return { ok: false, reason: 'WRONG_AMOUNT' };

  if (q.tx.type === 'evm') {
    if (e.fromEvmChainId === undefined || Number(q.tx.chainId) !== e.fromEvmChainId) return { ok: false, reason: 'WRONG_CHAIN' };
    const contract = lifiContractFor(e.fromEvmChainId);
    if (!contract || q.tx.to.toLowerCase() !== contract) return { ok: false, reason: 'UNKNOWN_CONTRACT' };
    if (q.approvalAddress && q.approvalAddress.toLowerCase() !== contract) return { ok: false, reason: 'UNKNOWN_SPENDER' };
    if (!sameToken(q.fromToken.address, e.fromToken)) return { ok: false, reason: 'WRONG_TOKEN' };
    // Jeton d'ARRIVÉE aussi : un devis vers un autre jeton (même symbole, autre contrat) ferait signer autre chose que le choix affiché.
    const isHex = (a?: string) => !!a && /^0x[0-9a-fA-F]{40}$/.test(a);
    if (isHex(e.toToken) && isHex(q.toToken?.address) && !sameToken(q.toToken.address, e.toToken!)) return { ok: false, reason: 'WRONG_TOKEN' };
    const recv = receiverHex(e.toAddress);
    if (!recv || !q.tx.data.toLowerCase().includes(recv)) return { ok: false, reason: 'RECEIVER_MISSING' };
    // Le destinataire LU dans la structure doit être le nôtre (la simple présence de l'adresse ailleurs dans les
    // données ne prouve rien). Destination non EVM : le contrôle de présence ci-dessus reste le seul.
    const decoded = decodeLifiReceiver(q.tx.data);
    if (decoded && recv.length === 40 && decoded !== NON_EVM_RECEIVER && decoded !== recv) return { ok: false, reason: 'RECEIVER_MISSING' };
    return { ok: true };
  }

  if (q.tx.type === 'ton') {
    // STON.fi : routeur officiel, un seul message, et tout revient à nous (relu dans le message).
    if (!STONFI_ROUTERS.has(q.tx.router) || q.tx.messages.length !== 1) return { ok: false, reason: 'UNKNOWN_CONTRACT' };
    if (!tonSwapPaysUser(q.tx.messages[0], e.fromAddress, q.tx.router)) return { ok: false, reason: 'RECEIVER_MISSING' };
    return { ok: true };
  }

  if (q.tx.type === 'bitcoin') return { ok: false, reason: 'NOT_OUR_TX' };

  // Solana : la transaction doit être payée (et donc signée en premier) par nous.
  const d = describeSolanaTransaction(q.tx.data, e.fromAddress);
  if (!d || d.feePayer !== e.fromAddress) return { ok: false, reason: 'NOT_OUR_TX' };
  /*
   * Un autre signataire dont la signature MANQUE : la transaction ne partirait
   * qu'au moment où ce tiers le déciderait, notre signature en poche. Un
   * échange se signe seul (ou arrive déjà co-signé par le service de pont).
   */
  if (d.signaturesPresent.some((present, i) => i > 0 && !present)) return { ok: false, reason: 'NOT_OUR_TX' };
  return { ok: true };
}
