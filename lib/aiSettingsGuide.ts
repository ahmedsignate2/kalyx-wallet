/**
 * CONFIGURATION DE L'UTILISATEUR, EXPLIQUÉE À L'ASSISTANT — pour qu'il trouve QUEL réglage bloque quelque chose.
 *
 * Chaque réglage est donné avec sa valeur ACTUELLE (lue à l'instant du message), ce qu'il change ou bloque, et l'écran
 * où on le modifie (ROUTE_ID de lib/aiAppMap.ts). Rien de secret : ni adresse, ni phrase, ni code. Le code de contrainte
 * n'est jamais mentionné (personne ne doit pouvoir savoir s'il existe). Module pur : la valeur arrive en paramètre.
 */
export interface ConfigSnapshot {
  uiMode: 'beginner' | 'expert' | string;
  showTestnets: boolean;
  securityScan: boolean;
  privacyGuard: boolean;
  clipConnect: boolean;
  aiToolsEnabled: boolean;
  notifTx: boolean;
  notifPrice: boolean;
  biometricEnabled: boolean;
  autoLockMinutes: number;
  hapticsEnabled: boolean;
  soundEnabled: boolean;
  debugJournalEnabled: boolean;
  fiat: string;
  themePref: string;
  /** Liste blanche des destinataires (undefined = pas encore lue). */
  whitelist?: { enabled: boolean; entries: number; pendingEntries: number; disableAt: number | null };
  /** Réseaux dont l'utilisateur a épinglé un RPC à la main. */
  pinnedRpcNetworks: string[];
}

const on = (b: boolean) => (b ? 'ACTIVÉ' : 'désactivé');
const when = (ms: number) => new Date(ms).toISOString().slice(0, 16).replace('T', ' ') + ' UTC';

export function settingsForAi(c: ConfigSnapshot, now = Date.now()): string {
  const wl = c.whitelist;
  const wlLine = !wl
    ? '- Liste blanche des destinataires : état non lu (ne suppose rien).'
    : !wl.enabled
      ? '- Liste blanche des destinataires : désactivée (aucune restriction d\'envoi).'
      : `- Liste blanche des destinataires : ACTIVÉE (${wl.entries} adresse(s), dont ${wl.pendingEntries} pas encore utilisable(s))${wl.disableAt ? `, désactivation demandée, effective le ${when(wl.disableAt)}${wl.disableAt <= now ? ' (échue, appliquée au prochain chargement)' : ''}` : ''}. ` +
        "BLOQUE : les envois vers une adresse hors de la liste ; une adresse ajoutée n'est utilisable qu'après 24 h ; TOUTE transaction ou signature demandée par une dApp (navigateur, WalletConnect, TON Connect, Solana Pay) ; l'affichage de la phrase, de la clé privée et la sauvegarde. RESTE PERMIS : échange (swap), Earn, révocation, accélération, envoi vers ses propres comptes. La désactiver prend 24 h (protection contre un voleur qui connaît le code). Écran : WHITELIST.";
  const lines = [
    'CONFIGURATION ACTUELLE DE L\'UTILISATEUR (valeurs RÉELLES lues à l\'instant de ce message ; elles peuvent avoir changé depuis tes réponses précédentes) :',
    wlLine,
    `- Mode d'affichage : ${c.uiMode === 'expert' ? 'expert' : 'débutant'}. En débutant, les écrans Développeur et Extensions sont cachés du menu. Se change en haut du menu (onglet Menu).`,
    `- Réseaux de test : ${c.showTestnets ? 'affichés' : 'cachés'}. Cachés, Sepolia, Base Sepolia, Monad Testnet et Solana Devnet n'apparaissent pas dans le sélecteur de réseau. Écran : DEVELOPER (mode expert).`,
    `- Analyse de sécurité des sites (GoPlus) : ${on(c.securityScan)}. Désactivée, le navigateur ne vérifie plus la réputation des sites visités. Écran : EXTENSIONS (mode expert).`,
    `- Écran privé : ${on(c.privacyGuard)}. Activé, le contenu est masqué dans les apps récentes. Écran : SETTINGS.`,
    `- Liens copiés (WalletConnect / TON Connect) : ${on(c.clipConnect)}. Activé, un lien copié est proposé à l'ouverture de l'app (Android affiche un message de lecture du presse-papiers). Écran : SETTINGS.`,
    `- Outils de l'assistant (recherche web, historique) : ${on(c.aiToolsEnabled)}. Désactivés, tu n'as pas la recherche web (les cours de marché et les frais réseau restent disponibles). Écran : AI_SETTINGS.`,
    `- Notifications de transactions : ${on(c.notifTx)} ; alertes de prix : ${on(c.notifPrice)}. Désactivées, aucune notification n'arrive, même si le téléphone les autorise. Écran : NOTIFICATIONS (et les autorisations du téléphone).`,
    `- Biométrie : ${on(c.biometricEnabled)}. Désactivée, le code est demandé à chaque déverrouillage et signature. Écran : SETTINGS.`,
    `- Verrouillage automatique : ${c.autoLockMinutes > 0 ? `après ${c.autoLockMinutes} min` : 'immédiat'}. Écran : SETTINGS.`,
    `- Vibrations : ${on(c.hapticsEnabled)} ; sons : ${on(c.soundEnabled)}. Écran : SETTINGS.`,
    `- Journal technique : ${on(c.debugJournalEnabled)}. Désactivé, tu n'as plus de journal pour diagnostiquer un problème. Écran : DEVELOPER (mode expert).`,
    `- Devise : ${c.fiat.toUpperCase()} ; thème : ${c.themePref}. Écran : SETTINGS.`,
    c.pinnedRpcNetworks.length
      ? `- RPC épinglé à la main sur : ${c.pinnedRpcNetworks.join(', ')}. Si ce serveur est en panne, ces réseaux échouent (soldes vides, envois impossibles) au lieu de passer au suivant. Écran : NETWORKS.`
      : '- RPC : aucun épinglé (l\'app choisit le serveur qui répond).',
    'DÉPANNAGE : quand l\'utilisateur dit que quelque chose ne marche pas, vérifie D\'ABORD si un réglage ci-dessus l\'explique (ex. envoi refusé + liste blanche activée ; dApp qui ne signe pas + liste blanche ; plus de notifications + notifications désactivées ; écran introuvable + mode débutant ; réseau de test absent + réseaux de test cachés ; un seul réseau en panne + RPC épinglé). Si oui, nomme le réglage, sa valeur actuelle, ce qu\'il bloque, et propose le bouton de l\'écran où le changer. Si aucun réglage ne l\'explique, dis-le et passe au journal technique. Ne dis jamais qu\'un réglage est activé si la valeur ci-dessus dit le contraire.',
  ];
  return lines.join('\n');
}
