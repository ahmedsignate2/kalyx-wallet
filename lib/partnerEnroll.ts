/**
 * Inscription d'un partenaire : un code à usage unique `KP-XXXX-XXXX-XXXX-XXXX`, saisi dans le même écran que les codes de
 * parrainage, depuis un wallet NEUF. Le wallet SIGNE le code, son adresse et l'appareil : le relais sait ainsi que
 * c'est bien ce wallet (il en a la clé) et refuse tout wallet déjà utilisé. Voir ton-proxy/src/partnerEnroll.ts.
 */
import { api, deviceId } from './referral';
import { normalizePartnerCode, partnerMessage } from './partnerCode';
import { useWallet, type Unlock } from './walletStore';

export { isPartnerCode, normalizePartnerCode, partnerMessage } from './partnerCode';

export type PartnerError = 'code' | 'new' | 'wait' | 'network';

/** Renvoie l'erreur, ou null si l'inscription a réussi. La signature demande le déverrouillage du wallet. */
export async function enrollPartner(unlock: Unlock, code: string, address: string): Promise<PartnerError | null> {
  const c = normalizePartnerCode(code);
  if (!c || !/^0x[0-9a-fA-F]{40}$/.test(address)) return 'code';
  const device = await deviceId();
  const sig = await useWallet.getState().signMessage(unlock, partnerMessage(c, address, device), { appFlow: true });
  const r = await api<{ ok: boolean }>('/partner/enroll', { method: 'POST', body: JSON.stringify({ code: c, address: address.toLowerCase(), device, sig }) });
  if (r.ok) return null;
  if (r.error === 'wallet not new') return 'new';
  if (r.status === 429) return 'wait';
  if (r.status === 404 || r.status === 400 || r.status === 409) return 'code';
  return 'network';
}
