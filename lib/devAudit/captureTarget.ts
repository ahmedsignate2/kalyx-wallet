/**
 * ZONE DÉFILANTE DE L'ÉCRAN AFFICHÉ (audit de développement, version test).
 *
 * Pour capturer une page entière, de haut en bas, la capture doit viser la
 * zone qui défile (ScrollView, FlatList…) et non l'écran. Chaque écran qui
 * défile appelle `useCaptureTarget()` et pose la référence reçue sur sa zone
 * principale ; seul l'écran AU PREMIER PLAN (focus de navigation) est retenu.
 *
 * Hors audit (vraie app, ou version test sans l'interrupteur) : référence
 * inerte, rien n'est enregistré.
 */
import { useCallback, useRef } from 'react';
import { useFocusEffect } from 'expo-router';
import { devAuditEnabled } from './gate';

let current: unknown = null;

/** La zone défilante de l'écran au premier plan, ou null (l'écran ne défile pas). */
export const captureTarget = (): unknown => current;

const ON = devAuditEnabled();

/** Référence à poser sur la zone défilante principale de l'écran. */
export function useCaptureTarget<T = unknown>(): (node: T | null) => void {
  const node = useRef<T | null>(null);
  useFocusEffect(
    useCallback(() => {
      if (!ON) return undefined;
      current = node.current;
      return () => {
        if (current === node.current) current = null;
      };
    }, []),
  );
  return useCallback((n: T | null) => {
    node.current = n;
    // Écran déjà au premier plan quand la zone est montée (rendu après le focus).
    if (ON && n && current === null) current = n;
  }, []);
}

/** Audit actif : les listes montent plus de lignes, pour que la capture de la page entière ne soit pas trouée. */
export const AUDIT_LIST_PROPS = ON ? { windowSize: 41, initialNumToRender: 60, maxToRenderPerBatch: 60, removeClippedSubviews: false } : {};
