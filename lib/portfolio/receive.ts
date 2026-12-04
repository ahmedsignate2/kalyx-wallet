/**
 * « Une réception a-t-elle eu lieu ? » — règle métier isolée (docs/08 §8).
 *
 * Extraite du store pour être testable sans monter AsyncStorage ni le réseau,
 * et parce que c'est la nuance la plus facile à casser de tout le moteur.
 */
import type { Holding } from './portfolioStore';

/**
 * Une réception s'est-elle produite entre deux instantanés ?
 *
 * On compare les QUANTITÉS (`raw`, en unités indivisibles), jamais le total en
 * fiat : un total qui monte peut venir du marché, et §8 est catégorique — une
 * variation de cours ne déclenche rien, ni impulsion ni couleur. Seule une
 * quantité qui augmente, ou un jeton vérifié qui apparaît, est un encaissement.
 *
 * Les jetons NON vérifiés sont ignorés : l'empoisonnement d'adresse consiste
 * précisément à envoyer de la poussière pour se faire remarquer. On ne va pas
 * célébrer une tentative d'arnaque.
 */
export function didReceive(before: Holding[], after: Holding[]): boolean {
  if (before.length === 0) return false; // premier chargement : rien à comparer
  const prev = new Map(before.map((h) => [h.id, h.raw]));
  for (const h of after) {
    if (!h.verified) continue;
    const was = prev.get(h.id);
    if (was === undefined ? h.raw > 0n : h.raw > was) return true;
  }
  return false;
}

/** Une hausse de quantité d'un jeton vérifié, pour la notification « Tu as reçu ». */
export interface Receipt {
  holding: Holding;
  /** Quantité reçue, en unités indivisibles. */
  delta: bigint;
}

/**
 * Ce qui est arrivé entre deux instantanés, SANS qu'on l'ait provoqué.
 *
 * Mêmes règles que `didReceive` (quantités, jetons vérifiés), plus deux gardes
 * contre les fausses joies : si un autre actif a BAISSÉ dans le même intervalle,
 * c'est un échange (on a donné quelque chose) et rien n'est notifié ; et un
 * réseau où l'app vient d'agir (envoi, échange, pont) est ignoré.
 */
export function receivedTokens(before: Holding[], after: Holding[], ownActivity: (chainId: string) => boolean = () => false): Receipt[] {
  if (before.length === 0) return [];
  const prev = new Map(before.map((h) => [h.id, h.raw]));
  const now = new Map(after.map((h) => [h.id, h.raw]));
  for (const h of before) {
    const n = now.get(h.id);
    if (n !== undefined && n < h.raw) return []; // une baisse : c'est un échange, pas une réception
  }
  const out: Receipt[] = [];
  for (const h of after) {
    if (!h.verified || ownActivity(h.chainId)) continue;
    const was = prev.get(h.id) ?? 0n;
    if (h.raw > was) out.push({ holding: h, delta: h.raw - was });
  }
  return out;
}
