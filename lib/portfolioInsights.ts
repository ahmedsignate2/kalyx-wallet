/**
 * ANALYSE DU PORTEFEUILLE — calculée par l'app, expliquée par l'IA.
 *
 * Les chiffres (répartition, concentration, ce qui a fait bouger le total)
 * sont calculés ICI, par du code, à partir des soldes et des cours déjà
 * chargés sur l'accueil. L'IA ne fait que les expliquer : un petit modèle
 * (celui que l'utilisateur apporte avec sa clé) se trompe dans les calculs,
 * le code non. Ça permet aussi de dire clairement ce qui est réel (soldes,
 * cours) et ce qui ne l'est pas.
 *
 * Aucune recommandation d'achat ou de vente : des faits.
 */
import type { Holding } from './portfolio/holdings';
import { isStablecoin } from '../src';

export interface AllocationSlice {
  symbol: string;
  fiat: number;
  /** Part du total, en %. */
  pct: number;
}

export interface Mover {
  symbol: string;
  /** Variation en devise sur 24 h (signée). */
  abs: number;
  /** Variation du cours sur 24 h, en %. */
  pct: number;
}

export interface PortfolioInsights {
  total: number;
  /** Variation du total sur 24 h (devise et %), si connue. */
  /** `coverage` : part de la valeur dont la variation est connue (%, 100 = tout). */
  change: { abs: number; pct: number; coverage: number } | null;
  /** Actifs regroupés par symbole (l'USDC de trois réseaux = un seul USDC), du plus gros au plus petit. */
  allocation: AllocationSlice[];
  /** Plus grosse position. */
  top: AllocationSlice | null;
  concentration: 'high' | 'medium' | 'low';
  /** Part des stablecoins (USDC, USDT…), en %. */
  stablePct: number;
  /** Ce qui a le plus fait bouger le total sur 24 h, du plus fort au plus faible. */
  movers: Mover[];
  /** Positions sans cours connu : leur valeur n'est pas comptée. */
  unpriced: number;
  /** Variation du COURS sur 24 h de chaque actif détenu (%, sans seuil de montant), par valeur détenue. */
  prices24?: { symbol: string; pct: number }[];
}

/** Positions sous ce seuil (en devise) ignorées : la poussière ne fait pas une répartition. */
const DUST = 0.01;

export function computeInsights(holdings: Holding[]): PortfolioInsights | null {
  const real = holdings.filter((h) => h.verified && h.raw > 0n);
  const priced = real.filter((h) => h.price > 0 && h.fiat >= DUST);
  const unpriced = real.filter((h) => !(h.price > 0)).length;
  const total = priced.reduce((a, h) => a + h.fiat, 0);
  if (!(total > 0)) return null;

  const bySymbol = new Map<string, { fiat: number; change: number; known: boolean; prev: number }>();
  /** Symbole tel qu'écrit par le jeton (« XAUt0 », pas « XAUT0 ») ; la clé, elle, ignore la casse. */
  const label = new Map<string, string>();
  for (const h of priced) {
    const key = h.symbol.toUpperCase();
    if (!label.has(key)) label.set(key, h.symbol);
    const cur = bySymbol.get(key) ?? { fiat: 0, change: 0, known: true, prev: 0 };
    cur.fiat += h.fiat;
    if (h.change24h == null || !Number.isFinite(h.change24h) || h.change24h <= -100) {
      cur.known = false;
    } else {
      const prev = h.fiat / (1 + h.change24h / 100);
      cur.prev += prev;
      cur.change += h.fiat - prev;
    }
    bySymbol.set(key, cur);
  }

  const allocation = [...bySymbol.entries()]
    .map(([key, v]) => ({ symbol: label.get(key) ?? key, fiat: v.fiat, pct: (v.fiat / total) * 100 }))
    .sort((a, b) => b.fiat - a.fiat);
  const top = allocation[0] ?? null;

  const movers = [...bySymbol.entries()]
    .filter(([, v]) => v.known && v.prev > 0 && Math.abs(v.change) >= DUST)
    .map(([key, v]) => ({ symbol: label.get(key) ?? key, abs: v.change, pct: (v.change / v.prev) * 100 }))
    .sort((a, b) => Math.abs(b.abs) - Math.abs(a.abs));

  // Variation du total : calculée sur les actifs dont la variation est connue, si ils couvrent
  // au moins MIN_COVERAGE % de la valeur (sinon elle serait fausse) ; la part couverte est indiquée.
  const knownFiat = [...bySymbol.values()].filter((v) => v.known).reduce((a, v) => a + v.fiat, 0);
  const coverage = (knownFiat / total) * 100;
  const prevTotal = [...bySymbol.values()].reduce((a, v) => a + v.prev, 0);
  const changeAbs = [...bySymbol.values()].reduce((a, v) => a + v.change, 0);
  const change = coverage >= MIN_COVERAGE && prevTotal > 0 ? { abs: changeAbs, pct: (changeAbs / prevTotal) * 100, coverage } : null;

  const stablePct = allocation.filter((a) => isStablecoin(a.symbol)).reduce((a, s) => a + s.pct, 0);
  // Un portefeuille 100 % stablecoin n'est pas « concentré » au sens du risque de cours.
  const riskTop = top && !isStablecoin(top.symbol) ? top.pct : 0;
  const concentration = allocation.length > 1 || riskTop > 0 ? (riskTop >= 60 ? 'high' : riskTop >= 35 ? 'medium' : 'low') : 'low';

  const prices24 = [...bySymbol.entries()]
    .filter(([, v]) => v.known && v.prev > 0)
    .sort(([, a], [, b]) => b.fiat - a.fiat)
    .slice(0, 10)
    .map(([key, v]) => ({ symbol: label.get(key) ?? key, pct: ((v.fiat - v.prev) / v.prev) * 100 }));

  return { total, change, allocation, top, concentration, stablePct, movers: movers.slice(0, 4), unpriced, prices24 };
}

const n2 = (v: number) => v.toFixed(2);

/**
 * Bloc de données pour la consigne de l'IA. Étiqueté comme RÉEL et calculé :
 * le modèle doit s'en servir tel quel, sans recalculer ni compléter.
 */
export function insightsForAi(ins: PortfolioInsights | null, fiatCode: string): string {
  if (!ins) return 'ANALYSE DU PORTEFEUILLE : aucune position avec un cours connu (portefeuille vide ou cours indisponibles). Si on te demande une analyse, dis-le simplement.';
  const cur = fiatCode.toUpperCase();
  const lines = [
    `ANALYSE DU PORTEFEUILLE (chiffres RÉELS calculés par l'app à partir des soldes on-chain et des cours CoinGecko ; devise : ${cur}) :`,
    `- Valeur totale : ${n2(ins.total)} ${cur}`,
    `- Variation sur 24 h : ${ins.change ? `${ins.change.abs >= 0 ? '+' : ''}${n2(ins.change.abs)} ${cur} (${ins.change.pct >= 0 ? '+' : ''}${n2(ins.change.pct)} %)` : 'inconnue (une variation de cours manque)'}`,
    `- Répartition : ${ins.allocation.slice(0, 8).map((a) => `${a.symbol} ${n2(a.pct)} % (${n2(a.fiat)} ${cur})`).join(', ')}`,
    `- Concentration : ${ins.concentration === 'high' ? 'élevée' : ins.concentration === 'medium' ? 'moyenne' : 'faible'}${ins.top ? ` (plus grosse position : ${ins.top.symbol}, ${n2(ins.top.pct)} %)` : ''}`,
    `- Part des stablecoins : ${n2(ins.stablePct)} %`,
    `- Ce qui a fait bouger le total sur 24 h : ${ins.movers.length ? ins.movers.map((m) => `${m.symbol} ${m.abs >= 0 ? '+' : ''}${n2(m.abs)} ${cur} (cours ${m.pct >= 0 ? '+' : ''}${n2(m.pct)} %)`).join(', ') : 'aucune variation notable'}`,
    ins.prices24?.length
      ? `- Cours sur 24 h des actifs détenus (sert aussi quand on demande si « les cryptos », « le marché » ou « les réseaux » montent ou baissent) : ${ins.prices24.map((p) => `${p.symbol} ${p.pct >= 0 ? '+' : ''}${n2(p.pct)} %`).join(', ')}. Tu ne connais pas le reste du marché : dis-le si on te demande un actif non détenu.`
      : '',
    ins.unpriced ? `- ${ins.unpriced} position(s) sans cours connu : non comptée(s) dans le total.` : '',
    `RÈGLES POUR CES DONNÉES : utilise ces chiffres tels quels, ne les recalcule pas et n'en invente pas d'autres. Tu sais toujours d'où vient chaque chiffre : calculé par l'app (ci-dessus) ou non disponible. Ne te rétracte que si le MÊME chiffre pour la MÊME période a changé ; une donnée qui n'est plus chargée n'est pas une donnée fausse. Ces chiffres suivent les cours en direct et se rafraîchissent entre deux messages : un léger écart avec un chiffre donné plus tôt (par exemple 69,63 % puis 69,59 %) est un mouvement de cours normal, pas une erreur. Donne le chiffre actuel avec « à l'instant », sans parler de correction ni t'excuser. Explique le « pourquoi » à partir de la ligne « Ce qui a fait bouger ». Tu peux décrire la concentration et le risque qu'elle représente, mais ne recommande JAMAIS d'acheter, de vendre ou de rééquilibrer. Si une donnée manque (cause d'une baisse de marché, actualité), dis que tu ne sais pas plutôt que d'inventer.`,
  ];
  return lines.filter(Boolean).join('\n');
}

/** Répartition par blockchain (Ethereum, Solana…), de la plus grosse à la plus petite. */
export function chainAllocation(holdings: Holding[]): { chainId: string; fiat: number; pct: number }[] {
  const priced = holdings.filter((h) => h.verified && h.raw > 0n && h.price > 0 && h.fiat >= DUST);
  const total = priced.reduce((a, h) => a + h.fiat, 0);
  if (!(total > 0)) return [];
  const by = new Map<string, number>();
  for (const h of priced) by.set(h.chainId, (by.get(h.chainId) ?? 0) + h.fiat);
  return [...by.entries()].map(([chainId, fiat]) => ({ chainId, fiat, pct: (fiat / total) * 100 })).sort((a, b) => b.fiat - a.fiat);
}

export interface PeriodPerf {
  abs: number;
  pct: number;
  /** Contributions par actif, de la plus forte à la plus faible (positives et négatives). */
  movers: Mover[];
  /** Part de la valeur couverte par un historique de cours, en %. */
  coverage: number;
  /** Valeur de départ (début de période) des actifs couverts : la base du pourcentage. */
  base: number;
  /** Valeur actuelle des mêmes actifs couverts. */
  covered: number;
}

/**
 * Au-delà de cette part de valeur sans historique de cours, la performance
 * n'est PAS calculée : « données insuffisantes », plutôt qu'un chiffre faux.
 * 90 % : un petit jeton sans cours (2 % du portefeuille) ne doit pas masquer
 * le reste ; l'écran indique alors la part réellement couverte.
 */
export const MIN_COVERAGE = 90;

/**
 * Performance sur une période (7 j, 30 j), À SOLDES ACTUELS : ce que valaient
 * les quantités détenues aujourd'hui au cours d'il y a N jours. Les achats,
 * ventes et envois de la période ne sont pas connus (pas d'historique des
 * soldes) : c'est la variation de valeur des actifs détenus, pas un rendement.
 * `past` : cours de chaque actif (id CoinGecko) au début de la période.
 */
export function periodPerformance(holdings: Holding[], past: Record<string, number>): PeriodPerf | null {
  const priced = holdings.filter((h) => h.verified && h.raw > 0n && h.price > 0 && h.fiat >= DUST);
  const total = priced.reduce((a, h) => a + h.fiat, 0);
  if (!(total > 0)) return null;
  let covered = 0;
  let prevSum = 0;
  const by = new Map<string, { now: number; prev: number }>();
  const label = new Map<string, string>();
  for (const h of priced) {
    if (!label.has(h.symbol.toUpperCase())) label.set(h.symbol.toUpperCase(), h.symbol);
    const p = h.coingeckoId ? past[h.coingeckoId] : undefined;
    if (!(p && p > 0 && Number.isFinite(p))) continue;
    const prev = h.amount * p;
    covered += h.fiat;
    prevSum += prev;
    const key = h.symbol.toUpperCase();
    const cur = by.get(key) ?? { now: 0, prev: 0 };
    cur.now += h.fiat;
    cur.prev += prev;
    by.set(key, cur);
  }
  const coverage = (covered / total) * 100;
  if (coverage < MIN_COVERAGE || !(prevSum > 0)) return null;
  const abs = covered - prevSum;
  const movers = [...by.entries()]
    .filter(([, v]) => v.prev > 0 && Math.abs(v.now - v.prev) >= DUST)
    .map(([key, v]) => ({ symbol: label.get(key) ?? key, abs: v.now - v.prev, pct: ((v.now - v.prev) / v.prev) * 100 }))
    .sort((a, b) => Math.abs(b.abs) - Math.abs(a.abs));
  return { abs, pct: (abs / prevSum) * 100, movers, coverage, base: prevSum, covered };
}

/** Lignes 7 j / 30 j à ajouter au bloc de l'IA (ou « données insuffisantes »). */
export function periodsForAi(periods: { d7?: PeriodPerf | null; d30?: PeriodPerf | null }, fiatCode: string): string {
  const cur = fiatCode.toUpperCase();
  // Petits montants : 4 décimales, sinon les arrondis au centime font croire à des incohérences entre le total et ses parties.
  const amt = (v: number) => `${v >= 0 ? '+' : ''}${Math.abs(v) < 1 ? v.toFixed(4) : n2(v)} ${cur}`;
  const rest = (p: PeriodPerf) => p.abs - p.movers.reduce((a, m) => a + m.abs, 0);
  const line = (label: string, p: PeriodPerf | null | undefined) =>
    p === undefined ? '' : p === null
      ? `- Variation sur ${label} : données insuffisantes (historique de cours manquant) — ne l'estime pas.`
      : `- Variation sur ${label} (à soldes actuels, hors achats/ventes de la période) : ${amt(p.abs)} (${p.pct >= 0 ? '+' : ''}${n2(p.pct)} %). ` +
        `Méthode : % = variation ÷ valeur de départ des actifs ayant un historique de cours (valeur de départ ${n2(p.base)} ${cur}, valeur actuelle de ces mêmes actifs ${n2(p.covered)} ${cur}, soit ${n2(p.coverage)} % du portefeuille ; le reste n'a pas d'historique et n'entre pas dans ce calcul). ` +
        `Contributions de tous les actifs couverts (leur somme = la variation) : ${[...p.movers.map((m) => `${m.symbol} ${amt(m.abs)}`), ...(Math.abs(rest(p)) >= 0.00005 ? [`autres petits mouvements ${amt(rest(p))}`] : [])].join(', ') || 'aucune'}.`;
  return [line('7 jours', periods.d7), line('30 jours', periods.d30)].filter(Boolean).join('\n');
}

/**
 * Variations 7 j / 30 j absentes À CET INSTANT (pas encore chargées). L'IA doit le savoir précisément : un chiffre donné plus
 * tôt dans la conversation était juste, il n'est simplement plus sous ses yeux. Sans cette phrase, elle conclut « mes chiffres
 * étaient faux » et se rétracte à tort.
 */
export const periodsMissingForAi = (): string =>
  "- Variation sur 7 et 30 jours : NON CHARGÉE en ce moment (ce n'est pas une erreur de ta part). Si tu as donné des chiffres sur 7 ou 30 jours plus tôt dans cette conversation, ils étaient justes à ce moment-là : ne dis pas qu'ils étaient faux et ne demande pas de les ignorer, dis seulement que tu ne les as plus sous les yeux. N'en donne pas de nouveaux de tête : si la question en a besoin, demande-les avec <PERFORMANCE/>.";

/**
 * FRAIS KALYX, tirés des constantes du code (pas de la mémoire du modèle) :
 * l'assistant citait « 0,5 % » sans source, puis se rétractait. Les taux
 * viennent de src/domain/swap (feeRate, premium).
 */
export function feesForAi(rates: { standardBps: number; currentBps: number; premiumBps: number; goldTargetBps: number }): string {
  const pct = (bps: number) => `${(bps / 100).toFixed(2).replace(/\.?0+$/, '')} %`;
  return [
    'FRAIS KALYX (valeurs RÉELLES lues dans le code de l\'app, à citer telles quelles) :',
    `- Échange (swap) : commission Kalyx de ${pct(rates.standardBps)} (taux standard) ; taux actuel de cet utilisateur : ${pct(rates.currentBps)} (le parrainage peut le réduire). S'y ajoutent les frais réseau et ceux du fournisseur de route, affichés avant validation.`,
    `- Échanges impliquant ETH ou BTC : ${pct(rates.premiumBps)} fixe, sans réduction de parrainage.`,
    `- Or (XAUt0) : coût total visé ${pct(rates.goldTargetBps)} ; la commission Kalyx complète le coût du marché jusqu'à ce total.`,
    '- Achat par carte (Stripe) : aucune commission Kalyx ; les frais de Stripe et du réseau sont affichés avant le paiement.',
    '- Envoi et réception : aucune commission Kalyx, seulement les frais du réseau.',
  ].join('\n');
}
