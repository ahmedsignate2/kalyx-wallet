/**
 * SUGGESTIONS AUTOMATIQUES DE L'ASSISTANT — choisies par du code, à partir de l'état RÉEL du wallet.
 *
 * Avant : quatre suggestions presque identiques pour tout le monde, dont « Créer un ticket support » même sans aucun
 * problème. Maintenant : un réservoir classé par pertinence (un problème à traiter d'abord, puis ce qui a bougé, puis ce
 * qui se passe sur le portefeuille, puis les questions utiles en tout temps), dont on ne montre que les premières
 * qui n'ont pas déjà été posées dans la conversation. Module pur : pas de React, pas de texte (clés i18n).
 */
export type SuggestionIcon = 'market' | 'defi' | 'security' | 'support' | 'info' | 'exchange';

export type SuggestionId = 'support' | 'backup' | 'move24' | 'perf' | 'concentration' | 'move30' | 'top' | 'fees' | 'balance' | 'security';

export interface SuggestionFacts {
  /** Variation du total sur 24 h, en %, ou null si inconnue. */
  changePct: number | null;
  concentration: 'high' | 'medium' | 'low' | null;
  topSymbol: string | null;
  /** Variation sur 30 jours, en %, ou null (pas chargée ou données insuffisantes). */
  d30Pct: number | null;
  /** Phrase de récupération non vérifiée, ou sauvegarde à refaire. */
  backupAtRisk: boolean;
  /** Erreurs récentes dans le journal technique. */
  hasErrors: boolean;
}

export interface Suggestion {
  id: SuggestionId;
  icon: SuggestionIcon;
  /** Clé de texte (lib/i18n.ts). */
  key: string;
  /** Valeurs à insérer dans le texte : { pct } ou { symbol }. */
  vars?: { pct?: number; symbol?: string };
}

/** Seuils en dessous desquels une variation n'est pas une raison de poser la question. */
export const MIN_MOVE_24H = 0.1;
export const MIN_MOVE_30D = 2;

/** Toutes les suggestions utiles maintenant, de la plus pertinente à la moins pertinente. */
export function suggestionPool(f: SuggestionFacts): Suggestion[] {
  const out: Suggestion[] = [];
  if (f.hasErrors) out.push({ id: 'support', icon: 'support', key: 'aiSuggestionSupport' });
  if (f.backupAtRisk) out.push({ id: 'backup', icon: 'security', key: 'aiSugBackup' });
  if (f.changePct !== null && Math.abs(f.changePct) >= MIN_MOVE_24H) out.push({ id: 'move24', icon: 'market', key: f.changePct < 0 ? 'aiSugWhyDown' : 'aiSugWhyUp', vars: { pct: Math.abs(f.changePct) } });
  else out.push({ id: 'perf', icon: 'market', key: 'aiSuggestionPerformance' });
  if (f.concentration && f.concentration !== 'low' && f.topSymbol) out.push({ id: 'concentration', icon: 'defi', key: 'aiSugConcentration', vars: { symbol: f.topSymbol } });
  if (f.d30Pct !== null && Math.abs(f.d30Pct) >= MIN_MOVE_30D) out.push({ id: 'move30', icon: 'market', key: 'aiSugMove30', vars: { pct: Math.abs(f.d30Pct) } });
  if (f.topSymbol) out.push({ id: 'top', icon: 'info', key: 'aiSugTop', vars: { symbol: f.topSymbol } });
  out.push({ id: 'fees', icon: 'exchange', key: 'aiSugFees' });
  if (!out.some((s) => s.id === 'concentration')) out.push({ id: 'balance', icon: 'defi', key: 'aiSuggestionBalance' });
  out.push({ id: 'security', icon: 'security', key: 'aiSuggestionSecurity' });
  // Le support n'est proposé qu'en dernier recours quand il n'y a aucune erreur : la saisie libre le permet de toute façon.
  if (!f.hasErrors) out.push({ id: 'support', icon: 'support', key: 'aiSuggestionSupport' });
  return out;
}

/**
 * Les `max` premières suggestions dont le texte n'a pas déjà été posé dans la conversation.
 * `labelOf` donne le texte affiché d'une suggestion ; `asked` dit si ce texte a déjà été envoyé.
 */
export function pickSuggestions(f: SuggestionFacts, labelOf: (s: Suggestion) => string, asked: (label: string) => boolean, max = 4): Suggestion[] {
  return suggestionPool(f).filter((s) => !asked(labelOf(s))).slice(0, max);
}
