/**
 * ACCORD PARTENAIRE (2026-12) — relevé de la part de commission reversée à UNE personne, pendant UNE période.
 *
 * Module pur : il ne touche ni au réseau ni à la base. On lui donne des lignes lues dans D1 et il rend le relevé.
 * Le relais ne verse jamais d'argent (voir referral.ts) : ce relevé sert à payer à la main, après contrôle.
 *
 * Règles, toutes appliquées ici :
 *  - un filleul ne compte que s'il a saisi le code du partenaire PENDANT la période ;
 *  - jamais le partenaire lui-même, jamais un appareil du partenaire, jamais un parrain du partenaire ;
 *  - un échange ne compte que s'il est dans la période, vérifié par le relais, et que le swap vaut au moins le minimum (5 $) ;
 *  - la part du partenaire est un pourcentage de la commission, et le total versé ne dépasse jamais le plafond ;
 *  - tous les montants sont des entiers en CENTIMES : aucune erreur d'arrondi flottant.
 */
import { addrKey } from './referral.ts';

export type Deal = {
  /** Adresse du partenaire (celle de son code de parrainage). */
  partner: string;
  /** Début inclus et fin exclue, en millisecondes. */
  startMs: number;
  endMs: number;
  /** Part de la commission reversée, en points de base (5000 = 50 %). */
  shareBps: number;
  /** Un swap qui vaut moins que ce montant ne compte pas (dollars). Le minimum porte sur le swap, pas sur la commission. */
  minSwapUsd: number;
  /** Total maximal reversé au partenaire (centimes). */
  capCents: number;
  /** Au-delà, le montant déclaré par l'app est jugé suspect et l'échange est mis de côté (dollars). */
  maxSwapUsd: number;
};

/** Valeurs de l'accord décidé : 50 % de la commission, swaps d'au moins 5 $, 200 $ au plus au total. */
export const DEFAULT_DEAL = { shareBps: 5000, minSwapUsd: 5, capCents: 20_000, maxSwapUsd: 100_000 } as const;

export type LinkRow = { address: string; referrer: string; device: string; created_at: number };
export type SwapRow = { tx: string; address: string; usd: number; applied_bps: number; created_at: number };

export type Counted = { tx: string; referee: string; at: number; usd: number; appliedBps: number; commissionCents: number; shareCents: number };
export type Excluded = { tx: string; referee: string; reason: string };
export type RefereeNote = { address: string; reason: string };

export type Statement = {
  counted: Counted[];
  excluded: Excluded[];
  /** Filleuls refusés, avec la raison. */
  refusedReferees: RefereeNote[];
  eligibleReferees: string[];
  /** Somme des commissions des échanges retenus (avant partage et plafond). */
  commissionCents: number;
  /** Ce que le partenaire reçoit : jamais plus que le plafond. */
  payoutCents: number;
  capReached: boolean;
  warnings: string[];
};

const validDeal = (d: Deal): string | null => {
  if (!d.partner || !Number.isFinite(d.startMs) || !Number.isFinite(d.endMs) || !(d.endMs > d.startMs)) return 'période invalide';
  if (!Number.isInteger(d.shareBps) || d.shareBps < 0 || d.shareBps > 10_000) return 'part invalide';
  if (!(d.minSwapUsd >= 0) || !Number.isFinite(d.minSwapUsd)) return 'minimum invalide';
  if (!Number.isInteger(d.capCents) || d.capCents < 0) return 'plafond invalide';
  if (!(d.maxSwapUsd > 0)) return 'montant maximal invalide';
  return null;
};

/**
 * Le swap vaut-il au moins `minUsd` ? On part de la commission lue sur la chaîne : commission = swap × taux.
 * Avec la valeur exacte en millionièmes de dollar : micros ≥ minUsd × bps × 100, sans arrondi (tolérance d'un millionième).
 * Sans elle, repli sur les centimes avec un centime de marge pour ne pas écarter à tort un swap pile au minimum.
 */
export function minSwapOk(cents: number, micros: number | undefined, bps: number, minUsd: number): boolean {
  if (typeof micros === 'number' && Number.isFinite(micros) && micros > 0) return micros + 1 >= minUsd * bps * 100;
  return ((cents + 1) * 100) / bps >= minUsd;
}

const inWindow = (t: number, d: Deal) => Number.isFinite(t) && t >= d.startMs && t < d.endMs;

/** Commission en centimes : montant en centimes × taux, arrondi vers le bas (on ne verse jamais un centime de trop). */
export const commissionCents = (usd: number, appliedBps: number): number => Math.floor((Math.round(usd * 100) * appliedBps) / 10_000);

/**
 * `partnerDevices` : appareils connus du partenaire (déclarés à l'inscription de son code, ou saisis par lui comme filleul).
 * `links` et `swaps` : lignes de D1, sans filtre : c'est ce module qui filtre.
 * `blocked` : filleuls écartés pour une raison trouvée ailleurs (argent échangé avec le partenaire, vu sur la chaîne).
 * `proofs` : commission RÉELLEMENT reçue pour chaque transaction, lue sur la blockchain (voir commissionProof.ts), en centimes.
 *   Quand il est fourni, c'est la seule source du montant : ce que l'app a déclaré (`usd`, `applied_bps`) ne sert plus,
 *   et un échange sans preuve est écarté. Sans `proofs`, le montant est une ESTIMATION (usd × taux) : à ne pas payer tel quel.
 */
export function statement(deal: Deal, links: LinkRow[], swaps: SwapRow[], partnerDevices: string[], blocked: RefereeNote[] = [], proofs?: Record<string, number>, proofMicros?: Record<string, number>): Statement {
  const out: Statement = { counted: [], excluded: [], refusedReferees: [], eligibleReferees: [], commissionCents: 0, payoutCents: 0, capReached: false, warnings: [] };
  const bad = validDeal(deal);
  if (bad) {
    out.warnings.push(bad);
    return out;
  }
  const partner = addrKey(deal.partner);
  const devices = new Set(partnerDevices.map((d) => d.trim()).filter(Boolean));
  // Les appareils avec lesquels le partenaire a lui-même saisi un code comptent aussi comme les siens.
  for (const l of links) if (addrKey(l.address) === partner) devices.add(l.device);
  // Ceux qui ont parrainé le partenaire ne peuvent pas être ses filleuls (boucle).
  const partnerReferrers = new Set(links.filter((l) => addrKey(l.address) === partner).map((l) => addrKey(l.referrer)));
  if (devices.size === 0) out.warnings.push("aucun appareil connu pour le partenaire : le contrôle « même appareil » est impossible, à régler avant de payer");

  const blockedBy = new Map(blocked.map((b) => [addrKey(b.address), b.reason]));
  const seenDevices = new Set<string>();
  const eligible = new Set<string>();
  for (const l of links) {
    if (addrKey(l.referrer) !== partner) continue;
    const a = addrKey(l.address);
    const refuse = (reason: string) => out.refusedReferees.push({ address: a, reason });
    if (a === partner) refuse('le partenaire lui-même');
    else if (blockedBy.has(a)) refuse(blockedBy.get(a)!);
    else if (!inWindow(l.created_at, deal)) refuse('inscrit hors de la période');
    else if (devices.has(l.device)) refuse('même appareil que le partenaire');
    else if (partnerReferrers.has(a)) refuse('a parrainé le partenaire');
    else if (seenDevices.has(l.device)) refuse('appareil déjà utilisé par un autre filleul');
    else {
      seenDevices.add(l.device);
      eligible.add(a);
    }
  }
  out.eligibleReferees = [...eligible];

  const seenTx = new Set<string>();
  const ordered = [...swaps].sort((x, y) => x.created_at - y.created_at || (x.tx < y.tx ? -1 : x.tx > y.tx ? 1 : 0));
  let remaining = deal.capCents;
  for (const s of ordered) {
    const a = addrKey(s.address);
    if (!eligible.has(a)) continue;
    const skip = (reason: string) => out.excluded.push({ tx: s.tx, referee: a, reason });
    if (seenTx.has(s.tx)) {
      skip('transaction en double');
      continue;
    }
    seenTx.add(s.tx);
    if (!inWindow(s.created_at, deal)) skip('hors de la période');
    else {
      let c: number | null = null;
      if (proofs) {
        const proven = proofs[s.tx];
        if (!(typeof proven === 'number' && Number.isInteger(proven) && proven > 0)) skip('commission non prouvée sur la blockchain');
        else if (!(Number.isInteger(s.applied_bps) && s.applied_bps > 0 && s.applied_bps <= 1000)) skip('taux invalide');
        // Le montant déclaré par l'app n'est pas fiable : on déduit la valeur du swap de la commission lue sur la chaîne.
        // Borne haute (+1 centime) pour ne pas écarter à tort un swap pile au minimum à cause de l'arrondi.
        else if (!minSwapOk(proven, proofMicros?.[s.tx], s.applied_bps, deal.minSwapUsd)) skip('swap sous le minimum');
        else c = proven;
      } else if (!(typeof s.usd === 'number' && Number.isFinite(s.usd) && s.usd > 0)) skip('montant invalide');
      else if (s.usd > deal.maxSwapUsd) skip('montant déclaré suspect, à vérifier à la main');
      else if (!(Number.isInteger(s.applied_bps) && s.applied_bps >= 0 && s.applied_bps <= 1000)) skip('taux invalide');
      else if (s.usd < deal.minSwapUsd) skip(`swap sous le minimum (${s.usd.toFixed(2)} $)`);
      else c = commissionCents(s.usd, s.applied_bps);
      if (c !== null) {
        if (c <= 0) skip('aucune commission sur cet échange');
        else if (remaining <= 0) skip('plafond atteint');
        else {
          const share = Math.min(Math.floor((c * deal.shareBps) / 10_000), remaining);
          remaining -= share;
          out.commissionCents += c;
          out.payoutCents += share;
          out.counted.push({ tx: s.tx, referee: a, at: s.created_at, usd: s.usd, appliedBps: s.applied_bps, commissionCents: c, shareCents: share });
        }
      }
    }
  }
  out.capReached = remaining <= 0 && deal.capCents > 0;
  return out;
}

/** Ligne lisible pour le relevé. */
export const dollars = (cents: number): string => `${(cents / 100).toFixed(2)} $`;
