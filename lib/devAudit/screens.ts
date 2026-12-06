/**
 * BALAYAGE DES ÉCRANS (version test) : l'app ouvre chaque écran seule,
 * attend qu'il s'affiche, note les erreurs JavaScript et le capture.
 *
 * Écrans EXCLUS volontairement : ceux qui montrent un secret (phrase, clé),
 * changent le PIN, créent ou importent un wallet, ouvrent la caméra, ou
 * révèlent le code de contrainte. Aucun bouton n'est appuyé : on regarde.
 */
import { router } from 'expo-router';
import { captureCurrentScreen } from './capture';

export const SWEEP_ROUTES: string[] = [
  '/home', '/markets', '/earn', '/activity', '/browser', '/menu',
  '/send', '/receive', '/swap', '/buy', '/market', '/insights', '/token/bitcoin',
  '/history', '/tracking', '/notifications', '/price-alerts',
  '/accounts', '/wallets', '/contacts', '/whitelist',
  '/settings', '/security', '/networks', '/add-token', '/language',
  '/approvals', '/connected-sites', '/walletconnect', '/extensions',
  '/ai-settings', '/perks', '/invite', '/kalyx-nfts',
  '/profile', '/support', '/support-history', '/feature-request', '/faq', '/about', '/legal', '/licenses', '/journal', '/developer',
];

/** `shots` : la page de haut en bas (une image par hauteur d'écran) ; `full` faux = page partielle. */
export interface ScreenResult { route: string; ms: number; errors: string[]; shots: string[]; full: boolean }

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

export async function runScreenSweep(onProgress: (r: ScreenResult, done: number) => void, opts?: { capture?: boolean; dwellMs?: number }): Promise<ScreenResult[]> {
  const out: ScreenResult[] = [];
  const errors: string[] = [];
  // Erreurs pendant l'affichage : console.error (avertissements de React, ErrorBoundary) et erreurs JS globales.
  const origError = console.error;
  console.error = (...args: unknown[]) => {
    // Bruit de l'outil de capture de l'aperçu web (html2canvas : images d'un autre domaine), pas de l'app.
    if (typeof args[0] === 'string' && /^#\d+ \d+ms /.test(args[0])) return origError(...args);
    errors.push(args.map((a) => (a instanceof Error ? a.message : typeof a === 'string' ? a : '')).join(' ').slice(0, 200));
    origError(...args);
  };
  const eu = (globalThis as { ErrorUtils?: { getGlobalHandler: () => (e: Error, fatal?: boolean) => void; setGlobalHandler: (h: (e: Error, fatal?: boolean) => void) => void } }).ErrorUtils;
  const origHandler = eu?.getGlobalHandler();
  eu?.setGlobalHandler((e, fatal) => { errors.push(`ERREUR GLOBALE : ${e?.message ?? e}`); origHandler?.(e, fatal); });
  try {
    for (const route of SWEEP_ROUTES) {
      errors.length = 0;
      const started = Date.now();
      try {
        router.push(route as never);
        await wait(opts?.dwellMs ?? 1800);
      } catch (e) {
        errors.push(`navigation : ${e instanceof Error ? e.message : String(e)}`);
      }
      const cap = opts?.capture === false ? null : await captureCurrentScreen();
      const r = { route, ms: Date.now() - started, errors: [...new Set(errors)].slice(0, 5), shots: cap?.parts ?? [], full: cap?.full ?? false };
      out.push(r);
      onProgress(r, out.length);
      try { if (router.canGoBack()) router.back(); } catch { /* pile vide */ }
      await wait(300);
    }
  } finally {
    console.error = origError;
    if (eu && origHandler) eu.setGlobalHandler(origHandler);
    try { router.navigate('/dev-audit' as never); } catch { /* */ }
  }
  return out;
}

export const VISUAL_PROMPT = `Tu es l'expert UX/UI qui teste Kalyx Wallet (wallet crypto, mobile, thème sombre ou clair). Voici des captures d'écrans de l'app ; une page longue est découpée en plusieurs images numérotées (1/3, 2/3…) qui se chevauchent légèrement, du haut vers le bas. Pour CHAQUE écran, liste uniquement les défauts visibles, avec l'écran concerné :
- bouton ou zone tactile trop petite, mal placée, ou cachée (par la barre de navigation, le clavier…) ;
- éléments qui se chevauchent, texte coupé ou qui déborde, alignements cassés ;
- contraste insuffisant, texte illisible ;
- texte non traduit, clé technique affichée (ex. « aiCopy »), langue mélangée ;
- information trompeuse ou manquante pour un wallet (montant sans devise, frais cachés, action risquée sans avertissement).
Classe chaque défaut : Critique / Important / Mineur. Si un écran n'a pas de défaut visible, écris « RAS ». N'invente rien que l'image ne montre pas. Réponds en français, en Markdown.`;
