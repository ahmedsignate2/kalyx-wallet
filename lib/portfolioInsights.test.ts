import { computeInsights, insightsForAi, periodsMissingForAi } from './portfolioInsights';
import type { Holding } from './portfolio/holdings';

const h = (symbol: string, fiat: number, change24h: number | null, chainId = 'ethereum', verified = true): Holding => ({
  id: `${chainId}:${symbol}`, chainId, kind: 'native', symbol, name: symbol, decimals: 6, raw: 1n, amount: 1, price: fiat, fiat, change24h, verified,
});

describe('computeInsights', () => {
  it('répartition, concentration et ce qui a fait bouger le total', () => {
    const ins = computeInsights([h('BTC', 600, -5), h('ETH', 300, 10), h('USDC', 100, 0)])!;
    expect(ins.total).toBe(1000);
    expect(ins.allocation.map((a) => [a.symbol, Math.round(a.pct)])).toEqual([['BTC', 60], ['ETH', 30], ['USDC', 10]]);
    expect(ins.concentration).toBe('high');
    expect(Math.round(ins.stablePct)).toBe(10);
    // BTC : 600 aujourd'hui à −5 % → 631,58 hier → −31,58 ; ETH : 300 à +10 % → +27,27
    expect(ins.movers[0].symbol).toBe('BTC');
    expect(ins.movers[0].abs).toBeCloseTo(-31.58, 1);
    expect(ins.change!.abs).toBeCloseTo(-31.58 + 27.27, 1);
  });
  it('regroupe un même actif sur plusieurs réseaux', () => {
    const ins = computeInsights([h('USDC', 50, 0, 'ethereum'), h('USDC', 50, 0, 'solana'), h('SOL', 100, 2, 'solana')])!;
    expect(ins.allocation.find((a) => a.symbol === 'USDC')!.pct).toBeCloseTo(50);
  });
  it('variation du total inconnue si un cours n’a pas de variation : on ne l’invente pas', () => {
    expect(computeInsights([h('BTC', 100, 2), h('XYZ', 100, null)])!.change).toBeNull();
  });
  it('ignore les jetons non vérifiés (spam) ; rien de chiffrable → null', () => {
    expect(computeInsights([h('SCAM', 1000, 5, 'ethereum', false)])).toBeNull();
    expect(insightsForAi(null, 'eur')).toMatch(/aucune position/);
  });
  it('le bloc pour l’IA est en devise de l’utilisateur et interdit les recommandations', () => {
    const txt = insightsForAi(computeInsights([h('BTC', 600, -5), h('ETH', 400, 1)]), 'eur');
    expect(txt).toMatch(/1000\.00 EUR/);
    expect(txt).toMatch(/JAMAIS d'acheter/);
    expect(txt).not.toMatch(/\$/);
  });
});

describe('performance 7 j / 30 j et répartition par réseau', () => {
  const H = (symbol: string, amount: number, price: number, id: string | undefined, chainId = 'ethereum'): Holding => ({
    id: `${chainId}:${symbol}`, chainId, kind: 'native', symbol, name: symbol, decimals: 6, raw: 1n, amount, price, fiat: amount * price, change24h: 0, verified: true, coingeckoId: id,
  });
  const { periodPerformance, chainAllocation, periodsForAi } = require('./portfolioInsights');
  it('variation à soldes actuels, et contributions positives et négatives', () => {
    const p = periodPerformance([H('BTC', 1, 900, 'bitcoin'), H('ETH', 10, 11, 'ethereum')], { bitcoin: 1000, ethereum: 10 });
    expect(p.abs).toBeCloseTo(-90); // BTC −100, ETH +10
    expect(p.pct).toBeCloseTo((-90 / 1100) * 100);
    expect(p.movers.map((m: { symbol: string }) => m.symbol)).toEqual(['BTC', 'ETH']);
    expect(p.movers[1].abs).toBeCloseTo(10);
  });
  it('historique manquant sur une vraie part du portefeuille → données insuffisantes (null), jamais un chiffre inventé', () => {
    expect(periodPerformance([H('BTC', 1, 800, 'bitcoin'), H('ABC', 1, 200, undefined)], { bitcoin: 1000 })).toBeNull();
    expect(periodsForAi({ d7: null }, 'eur')).toMatch(/données insuffisantes/);
  });
  it('un petit jeton sans historique (2 %) ne masque plus la performance ; la couverture est indiquée', () => {
    const r = periodPerformance([H('BTC', 1, 980, 'bitcoin'), H('ABC', 1, 20, undefined)], { bitcoin: 1000 });
    expect(r).not.toBeNull();
    expect(Math.round(r!.coverage)).toBe(98);
  });
  it('par réseau', () => {
    const c = chainAllocation([H('ETH', 1, 300, 'ethereum'), H('SOL', 1, 100, 'solana', 'solana')]);
    expect(c.map((x: { chainId: string; pct: number }) => [x.chainId, Math.round(x.pct)])).toEqual([['ethereum', 75], ['solana', 25]]);
  });
});

describe('frais pour l’assistant', () => {
  it('cite les taux du code, pas des chiffres inventés', () => {
    const { feesForAi } = require('./portfolioInsights');
    const txt = feesForAi({ standardBps: 50, currentBps: 25, premiumBps: 60, goldTargetBps: 200 });
    expect(txt).toMatch(/0,5 %|0\.5 %/);
    expect(txt).toMatch(/0\.25 %|0,25 %/);
    expect(txt).toMatch(/0\.6 %|0,6 %/);
    expect(txt).toMatch(/2 %/);
  });
  it('garde la casse du symbole (XAUt0)', () => {
    const { computeInsights } = require('./portfolioInsights');
    const ins = computeInsights([{ id: 'solana:g', chainId: 'solana', kind: 'spl', symbol: 'XAUt0', name: 'Gold', decimals: 6, raw: 1n, amount: 1, price: 2, fiat: 2, change24h: 1, verified: true }]);
    expect(ins.allocation[0].symbol).toBe('XAUt0');
  });
});

describe('l’IA sait dans quel état sont ses données', () => {
  it('7 j / 30 j non chargées : elle ne se rétracte pas à tort sur les chiffres déjà donnés', () => {
    const txt = periodsMissingForAi();
    expect(txt).toMatch(/NON CHARGÉE en ce moment/);
    expect(txt).toMatch(/ils étaient justes/);
    expect(txt).toMatch(/ne dis pas qu'ils étaient faux/);
    expect(txt).toMatch(/N'en donne pas de nouveaux/);
    expect(txt).toMatch(/<PERFORMANCE\/>/);
  });
  it('la consigne de données distingue « changé » de « plus chargé »', () => {
    const txt = insightsForAi(computeInsights([h('BTC', 600, -5), h('ETH', 400, 1)]), 'eur');
    expect(txt).toMatch(/MÊME chiffre pour la MÊME période/);
    expect(txt).toMatch(/n'est plus chargée n'est pas une donnée fausse/);
    expect(txt).toMatch(/mouvement de cours normal, pas une erreur/);
    expect(txt).toMatch(/sans parler de correction/);
  });
});

describe('variations 7 j / 30 j données à l’IA : vérifiables', () => {
  const { periodPerformance, periodsForAi } = require('./portfolioInsights');
  const H = (symbol: string, amount: number, fiat: number, id?: string) => ({ symbol, amount, raw: 1n, price: fiat / amount, fiat, verified: true, chainId: 'x', coingeckoId: id });
  it('base du %, couverture, valeurs précises et contributions qui somment à la variation', () => {
    const p = periodPerformance([H('XAUT0', 1, 2, 'g'), H('TON', 1, 0.5, 't'), H('SOL', 1, 0.36, 's')], { g: 2.1, t: 0.55, s: 0.41 });
    const txt = periodsForAi({ d30: p }, 'eur');
    expect(txt).toMatch(/valeur de départ 3\.06 EUR/);
    expect(txt).toMatch(/-0\.2000 EUR/);
    expect(txt).toMatch(/XAUT0 -0\.1000 EUR/);
    const parts = [...txt.matchAll(/(?:XAUT0|TON|SOL|mouvements) ([+-]\d+\.\d+) EUR/g)].map((m) => Number(m[1]));
    expect(parts.reduce((a, b) => a + b, 0)).toBeCloseTo(p.abs, 4);
  });
});

describe('cours sur 24 h des actifs détenus', () => {
  it('donne la variation du cours de chaque actif, même petite, et la transmet à l’IA', () => {
    const ins = computeInsights([h('XAUt0', 2, 0.5), h('USDC', 0.4, 0), h('TON', 0.1, -3)])!;
    expect(ins.prices24?.map((p) => p.symbol)).toEqual(['XAUt0', 'USDC', 'TON']);
    expect(ins.prices24?.[2].pct).toBeCloseTo(-3, 6);
    expect(insightsForAi(ins, 'eur')).toContain('TON -3.00 %');
  });
});
