/**
 * Cours d'il y a 7 et 30 jours des actifs détenus (CoinGecko, déjà utilisé par
 * la courbe de l'accueil). Gardés en mémoire : l'assistant les réutilise pour
 * expliquer la performance sans refaire d'appel.
 */
import type { Holding } from './portfolio/holdings';
import { getMarketChartPoints } from '../src/domain/prices/coingecko';
import { periodPerformance, type PeriodPerf } from './portfolioInsights';

/** Au plus ce nombre d'actifs interrogés (les plus gros) : l'API gratuite limite le débit. */
const MAX_IDS = 12;

export interface PeriodsResult { d7: PeriodPerf | null; d30: PeriodPerf | null; at: number }

let last: { key: string; res: PeriodsResult } | null = null;
/** Dernier résultat calculé (pour la consigne de l'assistant), s'il correspond à ces soldes. */
export const lastPeriods = (key: string): PeriodsResult | null => (last && last.key === key ? last.res : null);

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/*
 * TROIS REQUÊTES À LA FOIS, puis UNE relance des manquants. Vingt-quatre
 * appels lancés d'un coup déclenchaient la limite de débit de CoinGecko :
 * des cours manquaient, et l'écran affichait « données insuffisantes » à tort.
 */
async function pastPrices(ids: string[], fiat: string, days: string): Promise<Record<string, number>> {
  const out: Record<string, number> = {};
  const one = async (id: string) => {
    const pts = await getMarketChartPoints(id, fiat.toLowerCase(), days).catch(() => []);
    const first = pts[0]?.v;
    if (first && first > 0) out[id] = first;
  };
  for (let i = 0; i < ids.length; i += 3) await Promise.all(ids.slice(i, i + 3).map(one));
  const missing = ids.filter((id) => !(id in out));
  if (missing.length) {
    await sleep(1500);
    for (const id of missing) await one(id);
  }
  return out;
}

export async function loadPeriods(holdings: Holding[], fiat: string, key: string): Promise<PeriodsResult> {
  const ids = [...new Set(
    holdings.filter((h) => h.verified && h.price > 0 && h.coingeckoId).sort((a, b) => b.fiat - a.fiat).map((h) => h.coingeckoId!),
  )].slice(0, MAX_IDS);
  const p7 = await pastPrices(ids, fiat, '7');
  const p30 = await pastPrices(ids, fiat, '30');
  const res = { d7: periodPerformance(holdings, p7), d30: periodPerformance(holdings, p30), at: Date.now() };
  last = { key, res };
  return res;
}
