/**
 * Lie l'adresse Solana d'un wallet à son adresse EVM (celle du parrainage), prouvé par les DEUX clés : sans ce lien, les
 * échanges Solana d'un filleul ne seraient rattachés à personne. Un déverrouillage, deux signatures.
 */
import { api } from './referral';
import { useWallet, type Unlock } from './walletStore';
import { linkMessage } from './walletLinkCode';

export { linkMessage } from './walletLinkCode';

/** Renvoie true si le relais a enregistré le lien (ou l'avait déjà). Ne lève jamais sauf annulation du déverrouillage. */
export async function linkWallets(unlock: Unlock, evm: string | undefined, sol: string | undefined): Promise<boolean> {
  if (!evm || !sol || !/^0x[0-9a-fA-F]{40}$/.test(evm)) return false;
  const msg = linkMessage(evm, sol);
  const w = useWallet.getState();
  const sigEvm = await w.signMessage(unlock, msg, { appFlow: true });
  const { signature } = await w.signSolanaMessage(unlock, msg, { appFlow: true });
  const r = await api<{ ok: boolean }>('/referral/link', { method: 'POST', body: JSON.stringify({ ref: evm.toLowerCase(), sol, sigEvm, sigSol: signature }) });
  return r.ok;
}
