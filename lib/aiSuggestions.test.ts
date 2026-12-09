import { MIN_MOVE_30D, pickSuggestions, suggestionPool, type Suggestion, type SuggestionFacts } from './aiSuggestions';

const base: SuggestionFacts = { changePct: null, concentration: null, topSymbol: null, d30Pct: null, backupAtRisk: false, hasErrors: false };
const ids = (s: Suggestion[]) => s.map((x) => x.id);
const label = (s: Suggestion) => `${s.key}|${s.vars?.symbol ?? ''}|${s.vars?.pct ?? ''}`;

describe('suggestions automatiques de l’assistant', () => {
  it('un problème (erreurs récentes) passe avant tout, le support n’apparaît pas sans erreur en tête', () => {
    expect(ids(suggestionPool({ ...base, hasErrors: true }))[0]).toBe('support');
    expect(ids(suggestionPool(base))[0]).not.toBe('support');
    expect(ids(suggestionPool(base)).at(-1)).toBe('support'); // en dernier recours seulement
    expect(ids(suggestionPool({ ...base, hasErrors: true })).filter((i) => i === 'support')).toHaveLength(1);
  });

  it('sauvegarde à risque : la question sur la sauvegarde arrive tout de suite', () => {
    expect(ids(pickSuggestions({ ...base, backupAtRisk: true }, label, () => false))).toContain('backup');
    expect(ids(suggestionPool(base))).not.toContain('backup');
  });

  it('la baisse du jour est nommée avec son pourcentage, un mouvement négligeable donne la question générale', () => {
    const down = suggestionPool({ ...base, changePct: -0.5 }).find((s) => s.id === 'move24')!;
    expect(down.key).toBe('aiSugWhyDown');
    expect(down.vars?.pct).toBe(0.5);
    expect(suggestionPool({ ...base, changePct: 1.2 }).find((s) => s.id === 'move24')!.key).toBe('aiSugWhyUp');
    expect(ids(suggestionPool({ ...base, changePct: 0.05 }))).toContain('perf');
  });

  it('concentration et position principale : seulement si elles existent', () => {
    expect(ids(suggestionPool({ ...base, concentration: 'low', topSymbol: 'BTC' }))).not.toContain('concentration');
    const s = suggestionPool({ ...base, concentration: 'high', topSymbol: 'XAUt0' });
    expect(s.find((x) => x.id === 'concentration')!.vars?.symbol).toBe('XAUt0');
    expect(s.find((x) => x.id === 'top')!.vars?.symbol).toBe('XAUt0');
    expect(ids(suggestionPool(base))).not.toContain('top');
  });

  it('variation sur 30 jours : proposée au-dessus du seuil seulement', () => {
    expect(ids(suggestionPool({ ...base, d30Pct: -MIN_MOVE_30D }))).toContain('move30');
    expect(ids(suggestionPool({ ...base, d30Pct: 1.9 }))).not.toContain('move30');
    expect(ids(suggestionPool({ ...base, d30Pct: null }))).not.toContain('move30');
  });

  it('on ne propose pas deux fois une question déjà posée : la liste se renouvelle', () => {
    const f = { ...base, changePct: -0.5, concentration: 'high' as const, topSymbol: 'XAUt0', d30Pct: -7.7 };
    const first = pickSuggestions(f, label, () => false);
    expect(first).toHaveLength(4);
    const asked = new Set(first.map(label));
    const next = pickSuggestions(f, label, (l) => asked.has(l));
    expect(ids(next)).toEqual(['fees', 'security', 'support']);
    expect(next.some((s) => asked.has(label(s)))).toBe(false);
  });

  it('toutes posées : plus rien, jamais de doublon', () => {
    const all = suggestionPool(base);
    expect(pickSuggestions(base, label, () => true)).toEqual([]);
    expect(new Set(all.map((s) => s.id)).size).toBe(all.length);
  });
});
