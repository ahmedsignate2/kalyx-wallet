/**
 * ANALYSE DU PORTEFEUILLE — Kalyx AI, étape 1.
 *
 * Tous les chiffres viennent de lib/portfolioInsights.ts (fonctions pures,
 * testées) à partir des soldes et cours déjà chargés : l'écran marche SANS
 * clé IA. L'IA, si elle est activée, ne fait qu'expliquer ces chiffres.
 * Quand l'historique des cours manque : « données insuffisantes », jamais
 * une performance estimée.
 */
import { useEffect, useMemo, useState } from 'react';
import { View } from 'react-native';
import { router } from 'expo-router';
import { useShallow } from 'zustand/react/shallow';
import { Screen, ScreenHeader, Card, Text, Button, Skeleton } from '../ui/kit';
import { Pills } from '../ui/nova';
import { TokenIcon } from '../ui/kit';
import { useTheme } from '../ui/theme';
import { fontFamily } from '../ui/tokens';
import { useT, useSettings, fiatSymbol } from '../lib/settingsStore';
import { fill } from '../lib/i18n';
import { useAiStore } from '../lib/aiStore';
import { usePortfolioStore } from '../lib/portfolio';
import { chainAllocation, computeInsights, type Mover, type PeriodPerf } from '../lib/portfolioInsights';
import { lastPeriods, loadPeriods, type PeriodsResult } from '../lib/portfolioInsightsLoad';
import { chainIconUrl, chainNameOf, formatFiat } from '../src';

type P = '24h' | '7d' | '30d';
/** Couleurs des parts (lisibles en clair comme en sombre) ; la dernière pour « Autres ». */
const SLICE = ['#5B8DEF', '#F2A93B', '#9B6EF3', '#3CC6A8', '#E86A6A'];

export default function Insights() {
  const { colors } = useTheme();
  const t = useT();
  const fiat = useSettings((s) => s.fiat);
  const sym = fiatSymbol(fiat);
  const aiOn = useAiStore((s) => s.isEnabled);
  const pf = usePortfolioStore(useShallow((s) => ({ holdings: s.holdings, at: s.at, key: s.key })));
  const ins = useMemo(() => computeInsights(pf.holdings), [pf.holdings]);
  const chains = useMemo(() => chainAllocation(pf.holdings), [pf.holdings]);
  const [period, setPeriod] = useState<P>('24h');
  const [periods, setPeriods] = useState<PeriodsResult | null>(() => (pf.key ? lastPeriods(pf.key) : null));

  useEffect(() => {
    if (!pf.key || pf.holdings.length === 0) return;
    let alive = true;
    loadPeriods(pf.holdings, fiat, pf.key).then((r) => alive && setPeriods(r)).catch(() => alive && setPeriods({ d7: null, d30: null, at: Date.now() }));
    return () => { alive = false; };
  }, [pf.key, pf.holdings, fiat]);

  /** Logo d'un actif (le premier trouvé parmi les soldes). */
  const logoOf = (symbol: string) => pf.holdings.find((h) => h.symbol.toUpperCase() === symbol.toUpperCase() && h.logo)?.logo;
  const money = (v: number) => `${formatFiat(v)} ${sym}`;
  // Moins d'un centime / 0,005 % : pas de signe (« −<0,01 € » ne veut rien dire), couleur neutre.
  const flat = (v: number) => Math.abs(v) < 0.01;
  const signed = (v: number) => `${flat(v) ? '' : v >= 0 ? '+' : '−'}${formatFiat(Math.abs(v))} ${sym}`;
  const pctTxt = (v: number) => `${Math.abs(v) < 0.005 ? '' : v >= 0 ? '+' : '−'}${Math.abs(v).toFixed(2).replace('.', ',')} %`;
  const tone = (v: number) => (flat(v) ? colors.textSecondary : v >= 0 ? colors.up : colors.down);
  const share = (v: number) => `${v.toFixed(v < 10 ? 1 : 0).replace('.', ',')} %`;

  // Performance de la période choisie : null = données insuffisantes ; undefined = en cours de calcul.
  const perf: { abs: number; pct: number; movers: Mover[]; coverage?: number } | null | undefined =
    period === '24h' ? (ins?.change ? { ...ins.change, movers: ins.movers } : null)
    : !periods ? undefined
    : period === '7d' ? (periods.d7 as PeriodPerf | null) : (periods.d30 as PeriodPerf | null);

  const periodLabel = period === '24h' ? t('insP24') : period === '7d' ? t('insP7') : t('insP30');
  const updated = pf.at ? new Date(pf.at).toLocaleString(undefined, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : '—';

  const explain = () => {
    if (!aiOn) return router.push('/ai-settings');
    router.back();
    useAiStore.getState().openChat(fill(t('insExplainPrompt'), { period: periodLabel }));
  };

  if (!ins) {
    return (
      <Screen>
        <ScreenHeader title={t('insTitle')} />
        <Card><Text variant="body" tone="secondary">{t('insEmpty')}</Text></Card>
      </Screen>
    );
  }

  const top5 = ins.allocation.slice(0, 5);
  const others = ins.allocation.slice(5).reduce((a, s) => a + s.pct, 0);
  const bars = [...top5.map((s, i) => ({ label: s.symbol, pct: s.pct, color: SLICE[i] })), ...(others > 0.05 ? [{ label: t('insOthers'), pct: others, color: colors.textTertiary }] : [])];

  return (
    <Screen>
      <ScreenHeader title={t('insTitle')} />

      {/* Total, date des données, source. */}
      <Card style={{ gap: 6 }}>
        <Text variant="caption" tone="secondary">{t('insTotal')}</Text>
        <Text tabular style={{ fontSize: 34, lineHeight: 40, fontFamily: fontFamily.bold, color: colors.text }}>{money(ins.total)}</Text>
        <Text variant="caption" tone="tertiary">{`${fill(t('insUpdated'), { date: updated })} · ${t('insSource')}`}</Text>
        {ins.unpriced ? <Text variant="caption" tone="tertiary">{fill(t('insUnpriced'), { n: String(ins.unpriced) })}</Text> : null}
      </Card>

      {/* Performance : 24 h, 7 j, 30 j — ou « données insuffisantes ». */}
      <Card style={{ gap: 12 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
          <Text variant="bodyStrong">{t('insPerf')}</Text>
          <Pills items={[{ key: '24h' as P, label: t('insP24') }, { key: '7d' as P, label: t('insP7') }, { key: '30d' as P, label: t('insP30') }]} value={period} onChange={setPeriod} />
        </View>
        {perf === undefined ? (
          <Skeleton width={180} height={30} />
        ) : perf === null ? (
          <View style={{ gap: 4 }}>
            <Text variant="bodyStrong" tone="secondary">{t('insNoData')}</Text>
            <Text variant="caption" tone="tertiary">{t('insNoDataSub')}</Text>
          </View>
        ) : (
          <>
            <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: 10 }}>
              <Text tabular style={{ fontSize: 26, fontFamily: fontFamily.bold, color: tone(perf.abs) }}>{signed(perf.abs)}</Text>
              <Text tabular style={{ fontSize: 16, fontFamily: fontFamily.semibold, color: tone(perf.abs) }}>{pctTxt(perf.pct)}</Text>
            </View>
            {period !== '24h' ? <Text variant="caption" tone="tertiary">{t('insAtCurrent')}</Text> : null}
            {perf.coverage != null && perf.coverage < 99.5 ? <Text variant="caption" tone="tertiary">{fill(t('insCoverage'), { pct: String(Math.round(perf.coverage)) })}</Text> : null}
            <Text variant="caption" tone="secondary" style={{ marginTop: 4 }}>{t('insContrib')}</Text>
            {perf.movers.length === 0 ? <Text variant="caption" tone="tertiary">{t('insNoChange')}</Text> : null}
            {perf.movers.slice(0, 5).map((m) => (
              <View key={m.symbol} style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                <TokenIcon symbol={m.symbol} logo={logoOf(m.symbol)} size={26} />
                <Text variant="body" style={{ flex: 1 }}>{m.symbol}</Text>
                <Text tabular variant="caption" tone="secondary">{pctTxt(m.pct)}</Text>
                <Text tabular style={{ minWidth: 92, textAlign: 'right', fontSize: 15, fontFamily: fontFamily.semibold, color: tone(m.abs) }}>{signed(m.abs)}</Text>
              </View>
            ))}
          </>
        )}
      </Card>

      {/* Répartition par crypto : barre empilée + liste. */}
      <Card style={{ gap: 12 }}>
        <Text variant="bodyStrong">{t('insByAsset')}</Text>
        <View style={{ flexDirection: 'row', height: 12, borderRadius: 6, overflow: 'hidden', backgroundColor: colors.surface2 }}>
          {bars.map((b) => <View key={b.label} style={{ width: `${b.pct}%`, backgroundColor: b.color }} />)}
        </View>
        {bars.map((b) => (
          <View key={b.label} style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
            <View style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: b.color }} />
            <Text variant="body" style={{ flex: 1 }}>{b.label}</Text>
            <Text tabular variant="body">{share(b.pct)}</Text>
          </View>
        ))}
        {/* Concentration, en une phrase factuelle (aucun conseil). */}
        <View style={{ marginTop: 4, padding: 12, borderRadius: 12, backgroundColor: colors.surface2, gap: 4 }}>
          <Text variant="caption" style={{ fontFamily: fontFamily.bold, color: ins.concentration === 'high' ? colors.warning : colors.text }}>{t('insConc')}</Text>
          <Text variant="caption" tone="secondary">
            {ins.concentration === 'low' || !ins.top
              ? t('insConcLow')
              : fill(t(ins.concentration === 'high' ? 'insConcHigh' : 'insConcMed'), { symbol: ins.top.symbol, pct: share(ins.top.pct) })}
          </Text>
          {ins.stablePct > 0.05 ? <Text variant="caption" tone="secondary">{fill(t('insStable'), { pct: share(ins.stablePct) })}</Text> : null}
        </View>
      </Card>

      {/* Répartition par blockchain. */}
      {chains.length > 0 ? (
        <Card style={{ gap: 12 }}>
          <Text variant="bodyStrong">{t('insByChain')}</Text>
          {chains.slice(0, 6).map((c) => (
            <View key={c.chainId} style={{ gap: 6 }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                <TokenIcon symbol="" logo={chainIconUrl(c.chainId) ?? undefined} size={22} />
                <Text variant="body" style={{ flex: 1 }}>{chainNameOf(c.chainId) ?? c.chainId}</Text>
                <Text tabular variant="caption" tone="secondary">{money(c.fiat)}</Text>
                <Text tabular variant="body" style={{ minWidth: 54, textAlign: 'right' }}>{share(c.pct)}</Text>
              </View>
              <View style={{ height: 4, borderRadius: 2, backgroundColor: colors.surface2 }}>
                <View style={{ width: `${c.pct}%`, height: 4, borderRadius: 2, backgroundColor: colors.text }} />
              </View>
            </View>
          ))}
        </Card>
      ) : null}

      {/* L'IA explique les chiffres ci-dessus ; sans clé, on dit comment l'activer. */}
      <Button label={aiOn ? t('insExplain') : t('insExplainOff')} variant={aiOn ? 'primary' : 'secondary'} onPress={explain} />
      <Text variant="caption" tone="tertiary" style={{ textAlign: 'center' }}>{t('insDisclaimer')}</Text>
    </Screen>
  );
}
