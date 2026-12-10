/**
 * DIAGNOSTIC EN DIRECT POUR L'ASSISTANT — ce qui marche et ce qui ne marche pas, mesuré au moment de la question.
 *
 * Notifications (autorisation du téléphone, réglage, jeton), relais Kalyx (joignable, services en pause), serveurs RPC
 * (santé par réseau), dernier chargement des soldes (erreurs par réseau). Sans ces mesures, l'assistant ne pouvait que
 * deviner. Aucune adresse, aucune clé, aucune URL à jeton : des états et des compteurs.
 */
export type PermissionState = 'granted' | 'denied' | 'unavailable';

export interface Diagnostics {
  at: number;
  notif: { permission: PermissionState; notifTx: boolean; notifPrice: boolean; token: boolean | null; tokenCause?: 'firebase' | 'network' | 'module' | 'other'; tokenDetail?: string };
  relay: { configured: boolean; reachable: boolean | null; ms: number | null; error?: string; pausedServices: string[] };
  /** Par réseau : serveurs en échec récent / total, et celui qui répond. */
  rpc: { network: string; total: number; failed: number; good: boolean; pinned: boolean }[];
  /** Dernier chargement des soldes (lib/portfolio/diagnostics.ts), déjà sans clé ni adresse. */
  balances: { at: number; error?: string; nativesFailed: string[]; tokenErrors: string[]; prices: { asked: number; got: number } } | null;
}

const ago = (now: number, t: number) => {
  const s = Math.max(0, Math.round((now - t) / 1000));
  return s < 90 ? `il y a ${s} s` : s < 5400 ? `il y a ${Math.round(s / 60)} min` : `il y a ${Math.round(s / 3600)} h`;
};

function tokenWhy(cause?: string, detail?: string): string {
  if (cause === 'firebase') return "CETTE VERSION DE L'APP N'A PAS LA CONFIGURATION FIREBASE (problème côté Kalyx, corrigé dans une prochaine version ; rien à faire côté utilisateur : ni Internet, ni services Google, ni réglage n'y changent rien)";
  if (cause === 'network') return 'service de notifications du téléphone injoignable (Internet ou services Google)';
  if (cause === 'module') return 'module de notifications absent de cette version';
  return `cause inconnue${detail ? ` (${detail})` : ''} : ne devine pas, propose un ticket`;
}

export function diagnosticsForAi(d: Diagnostics, now = d.at): string {
  const n = d.notif;
  const notif =
    n.permission === 'unavailable'
      ? 'module de notifications indisponible sur cet appareil (aucune notification possible)'
      : n.permission === 'denied'
        ? 'AUTORISATION REFUSÉE par le téléphone : aucune notification ne peut s\'afficher, quels que soient les réglages de l\'app (à autoriser dans les réglages du téléphone, Applications > Kalyx > Notifications)'
        : `autorisées par le téléphone ; réglage transactions ${n.notifTx ? 'activé' : 'DÉSACTIVÉ'}, alertes de prix ${n.notifPrice ? 'activé' : 'DÉSACTIVÉ'}${n.token === false ? ` ; jeton de notification NON obtenu : ${tokenWhy(n.tokenCause, n.tokenDetail)}` : n.token ? ' ; jeton de notification obtenu' : ''}`;
  const r = d.relay;
  const relay = !r.configured
    ? 'non configuré dans cette version'
    : r.reachable === null
      ? 'non testé'
      : r.reachable
        ? `joignable (${r.ms} ms)${r.pausedServices.length ? ` ; services mis en pause par l'app après un échec : ${r.pausedServices.join(', ')} (l'app passe alors par l'accès direct)` : ''}`
        : `INJOIGNABLE (${r.error ?? 'pas de réponse'}) : notifications de réception, parrainage et certains devis passent par lui`;
  const rpcBad = d.rpc.filter((x) => x.failed > 0 || !x.good);
  const rpc = d.rpc.length === 0
    ? 'aucune mesure encore'
    : rpcBad.length === 0
      ? `tous les réseaux mesurés répondent (${d.rpc.map((x) => x.network).join(', ')})`
      : d.rpc.map((x) => `${x.network} : ${x.failed}/${x.total} serveur(s) en échec récent${x.good ? ', un serveur répond' : ', AUCUN serveur n\'a répondu récemment'}${x.pinned ? ', serveur épinglé à la main' : ''}`).join(' ; ');
  const b = d.balances;
  const balances = !b
    ? 'aucun chargement mesuré depuis l\'ouverture de l\'app'
    : `dernier chargement ${ago(now, b.at)} : ${b.error ? `ERREUR (${b.error})` : 'réussi'}` +
      `${b.nativesFailed.length ? ` ; soldes natifs en échec : ${b.nativesFailed.join(', ')}` : ''}` +
      `${b.tokenErrors.length ? ` ; jetons en échec : ${b.tokenErrors.join(', ')}` : ''}` +
      ` ; prix obtenus ${b.prices.got}/${b.prices.asked}`;
  return [
    `DIAGNOSTIC EN DIRECT (mesuré à ${new Date(d.at).toISOString().slice(11, 19)} UTC, juste avant ce message) :`,
    `- Notifications : ${notif}.`,
    `- Relais Kalyx : ${relay}.`,
    `- Serveurs RPC : ${rpc}.`,
    `- Soldes : ${balances}.`,
    "UTILISE CE DIAGNOSTIC quand l'utilisateur signale un problème (pas de notification, solde faux ou vide, réseau qui ne marche pas, devis impossible) : cite la mesure qui l'explique, puis le réglage ou l'écran concerné. N'invente aucune cause qui n'est pas mesurée ici ou dans la configuration ; si rien ne l'explique, dis-le.",
  ].join('\n');
}
