/**
 * Commission Kalyx appliquée aux swaps, en points de base (50 = 0,50 %).
 *
 * Par défaut le taux standard ; le parrainage peut l'abaisser pour un wallet
 * (taux fourni par le relais, voir lib/referral.ts). Tous les fournisseurs
 * (LI.FI, Jupiter, Relay, STON.fi) lisent ce taux au moment du devis.
 */
export const STANDARD_FEE_BPS = 50;
let override: number | null = null;

/** Fixe le taux du wallet actif (null = taux standard). Borné entre 0 et le standard. */
export function setKalyxFeeBps(bps: number | null): void {
  override = bps === null || !Number.isFinite(bps) ? null : Math.min(Math.max(Math.round(bps), 0), STANDARD_FEE_BPS);
}

export const kalyxFeeBps = (): number => override ?? STANDARD_FEE_BPS;
export const kalyxFeeFraction = (): number => kalyxFeeBps() / 10_000;
