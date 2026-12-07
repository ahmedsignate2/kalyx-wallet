/**
 * Notifications de RÉCEPTION (push) : l'app dit au relais quelle adresse surveiller et où envoyer
 * la notification ; le relais la prévient d'un transfert reçu, sans montant ni adresse dans le texte
 * (voir ton-proxy/src/push.ts). Aucun effet sans relais, sans module natif, sans permission, ni
 * Firebase (Android) : tout échec est silencieux.
 *
 * VIE PRIVÉE : le relais apprend « ce jeton surveille ces adresses publiques ». C'est dit dans
 * l'écran Réglages, et la surveillance s'arrête dès que l'interrupteur est coupé.
 */
import { useSettings } from './settingsStore';
import { useWallet } from './walletStore';
import { getPushToken, notifPermissionGranted } from './notifications';
import { isDecoySession } from './sessionMode';
import { RELAY_URL } from '../src/domain/net/relay';
import { watchList } from './pushWatch';
import { addressForChain } from './accountAddress';

async function post(path: string, body: unknown): Promise<boolean> {
  if (!RELAY_URL) return false;
  try {
    const res = await fetch(`${RELAY_URL}${path}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
    return res.ok;
  } catch {
    return false;
  }
}

/** Inscrit (ou met à jour) la surveillance. `interactive` : peut demander la permission (depuis les Réglages). */
export async function syncPush(interactive = false): Promise<boolean> {
  if (isDecoySession()) return false;
  const st = useWallet.getState();
  const acc = st.accounts.find((a) => a.index === st.activeAccountIndex) ?? st.accounts[0];
  if (!acc) return false;
  if (!interactive && !(await notifPermissionGranted())) return false;
  const token = await getPushToken();
  if (!token) return false;
  let held: string[] = [];
  try {
    const { usePortfolioStore } = require('./portfolio') as typeof import('./portfolio');
    held = [...new Set(usePortfolioStore.getState().holdings.filter((h) => h.raw > 0n).map((h) => h.chainId))];
  } catch {
    /* pas de portefeuille chargé : réseaux par défaut */
  }
  const ton = addressForChain(acc, { family: 'ton', testnet: false });
  const watch = watchList({ evmAddress: acc.evmAddress || undefined, solAddress: acc.solAddress, tonAddress: ton || undefined, btcAddress: acc.btcAddress || undefined, heldChains: held });
  if (!watch.length) return false;
  return post('/push/register', { token, lang: useSettings.getState().language, watch });
}

/** Arrête la surveillance de cet appareil. */
export async function stopPush(): Promise<void> {
  const token = await getPushToken().catch(() => null);
  if (token) await post('/push/unregister', { token });
}

/** Au lancement, déverrouillé : remet la surveillance à jour si l'utilisateur l'a activée. Jamais intrusif. */
export async function syncPushIfEnabled(): Promise<void> {
  if (!useSettings.getState().notifTx) return;
  await syncPush(false).catch(() => false);
}
