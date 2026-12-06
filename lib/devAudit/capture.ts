/**
 * Capture d'écran pour l'audit visuel (version test). Le module natif
 * (react-native-view-shot) n'existe que dans un APK construit après son ajout :
 * on vérifie sa PRÉSENCE avant de charger le paquet, qui plante à l'import
 * sinon (TurboModuleRegistry.getEnforcing). Sur l'ancien APK : rien, sans crash.
 *
 * PAGE ENTIÈRE : l'écran fait défiler sa zone principale (voir captureTarget)
 * et capture chaque hauteur d'écran, du haut jusqu'en bas. Plusieurs images au
 * format d'un téléphone plutôt qu'une seule très haute : l'IA réduit les images
 * trop longues jusqu'à rendre le texte illisible.
 */
import { Dimensions, Image, NativeModules, PixelRatio, Platform, TurboModuleRegistry } from 'react-native';
import { captureTarget } from './captureTarget';

/** Au-delà, la page est coupée (les écrans très longs répètent des lignes de liste). */
export const MAX_PARTS = 5;

export function captureAvailable(): boolean {
  if (Platform.OS === 'web') return true;
  try {
    return TurboModuleRegistry.get('RNViewShot') != null || NativeModules.RNViewShot != null;
  } catch {
    return false;
  }
}

type Shot = typeof import('react-native-view-shot');
type Scrollable = {
  scrollTo?: (o: { x?: number; y: number; animated: boolean }) => void;
  scrollToOffset?: (o: { offset: number; animated: boolean }) => void;
  getScrollResponder?: () => Scrollable | null;
  getScrollableNode?: () => unknown;
  getNativeScrollRef?: () => Scrollable | null;
  _component?: Scrollable | null;
};

/** Composant animé (Reanimated) : la vraie ScrollView est derrière. */
const unwrap = (t: Scrollable): Scrollable => t.getNativeScrollRef?.() ?? t._component ?? t;

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
const clean = (out: unknown) => (typeof out === 'string' ? out.replace(/^data:image\/\w+;base64,/, '') : null);

function scrollTo(t0: Scrollable, y: number): boolean {
  const t = t0.scrollTo || t0.scrollToOffset ? t0 : unwrap(t0);
  if (t.scrollToOffset) { t.scrollToOffset({ offset: y, animated: false }); return true; }
  if (t.scrollTo) { t.scrollTo({ y, animated: false }); return true; }
  const r = t.getScrollResponder?.();
  if (r?.scrollTo) { r.scrollTo({ y, animated: false }); return true; }
  return false;
}

/** Hauteur totale du contenu défilant, en points ; null si inconnue. */
async function contentHeight(shot: Shot, t: Scrollable): Promise<number | null> {
  if (Platform.OS === 'web') {
    const n = (t.getScrollableNode?.() ?? t.getScrollResponder?.()?.getScrollableNode?.()) as { scrollHeight?: number } | null;
    return n?.scrollHeight ?? null;
  }
  // Natif : la bibliothèque sait dessiner TOUT le contenu ; on n'en garde que la taille.
  const uri = await shot.captureRef(t as never, { format: 'jpg', quality: 0.1, result: 'tmpfile', snapshotContentContainer: true } as never);
  try {
    const px = await new Promise<number>((ok, ko) => Image.getSize(uri, (_w, h) => ok(h), ko));
    return px / PixelRatio.get();
  } finally {
    try { shot.releaseCapture(uri); } catch { /* fichier temporaire */ }
  }
}

const screenNow = async (shot: Shot) => clean(await shot.captureScreen({ format: 'jpg', quality: 0.55, result: 'base64', width: 390 } as never));

/**
 * Captures de la page affichée, de haut en bas (JPEG base64 sans préfixe).
 * `full` : la page entière est couverte ; faux = seulement ce qui est visible
 * (écran sans zone défilante déclarée) ou coupée après MAX_PARTS images.
 */
export async function captureCurrentScreen(): Promise<{ parts: string[]; full: boolean } | null> {
  if (!captureAvailable()) return null;
  let shot: Shot;
  try {
    shot = require('react-native-view-shot') as Shot;
  } catch {
    return null;
  }
  const t = captureTarget() as Scrollable | null;
  try {
    const total = t ? await contentHeight(shot, t).catch(() => null) : null;
    const view = Dimensions.get('window').height;
    if (!t || !total || total <= view + 4 || !scrollTo(t, 0)) {
      const one = await screenNow(shot);
      return one ? { parts: [one], full: !!t && total != null && total <= view + 4 } : null;
    }
    // Pas de 85 % de l'écran : chaque image chevauche un peu la précédente (rien ne tombe entre deux).
    const step = Math.round(view * 0.85);
    const need = Math.ceil((total - view) / step) + 1;
    const parts: string[] = [];
    for (let i = 0; i < Math.min(need, MAX_PARTS); i++) {
      scrollTo(t, Math.min(i * step, total - view));
      await wait(450);
      const p = await screenNow(shot);
      if (p) parts.push(p);
    }
    scrollTo(t, 0);
    return parts.length ? { parts, full: need <= MAX_PARTS } : null;
  } catch {
    try { const one = await screenNow(shot); return one ? { parts: [one], full: false } : null; } catch { return null; }
  }
}
