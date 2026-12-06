import { LogoImage, Pressable as KPressable, Button, TokenIcon, Skeleton, Card, Screen } from '../../ui/kit';
import { fill } from '../../lib/i18n';
import { SafeModal } from '../../ui/kit/SafeModal';
import React, { useEffect, useState } from 'react';
import { View, Text, ScrollView, useWindowDimensions, TextInput, KeyboardAvoidingView, Linking, Platform, InputAccessoryView, Keyboard, type TextStyle } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import * as Clipboard from 'expo-clipboard';
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { TxRow } from '../../ui/TxRow';
import { InteractiveChart } from '../../ui/InteractiveChart';
import { Icon } from '../../ui/icon';
import { HeadRound } from '../../ui/TabHeader';
import { SCREEN_MARGIN } from '../../ui/tokens';
import { fonts, spacing, useTheme, fontSize, radii } from '../../ui/theme';
import { useSettings, useT, fiatSymbol } from '../../lib/settingsStore';
import { toast } from '../../lib/toast';
import { useWallet } from '../../lib/walletStore';
import { addressForChain } from '../../lib/accountAddress';
import { usePortfolioStore, type Holding } from '../../lib/portfolio';
import { usePriceAlerts } from '../../lib/priceAlertsStore';
import {
  getCoinDetail,
  getMarketChartPoints,
  peekMarketChartPoints,
  CHART_PERIODS,
  ALL_CHAINS,
  type CoinDetail,
  type ChartPeriod,
  type ChartPoint,
  formatFiat,
  billionSuffix,
  decimalSeparator,
  formatTokenAmount,
  getAdapter,
  chainIconUrl,
  assessToken,
  formatPercent,
  formatNumber,
  shortAddress
} from '../../src';
import { useShallow } from 'zustand/react/shallow';

const money = formatFiat;
function compact(v: number): string {
  const f = (x: number) => x.toFixed(2).replace('.', decimalSeparator());
  if (v >= 1e12) return `${f(v / 1e12)} T`;
  if (v >= 1e9) return `${f(v / 1e9)} ${billionSuffix()}`;
  if (v >= 1e6) return `${f(v / 1e6)} M`;
  return money(v, 0);
}

/** Date du point scrubbé, formatée selon la période (heure pour 24h, date sinon). */
function formatScrubDate(ts: number, period: string): string {
  const d = new Date(ts);
  const pad = (n: number) => String(n).padStart(2, '0');
  const hm = `${pad(d.getHours())}:${pad(d.getMinutes())}`;
  const lang = useSettings.getState().language;
  const local = (o: Intl.DateTimeFormatOptions, fb: string) => {
    try {
      return d.toLocaleDateString(lang, o);
    } catch {
      return fb;
    }
  };
  const dm = `${pad(d.getDate())}/${pad(d.getMonth() + 1)}`;
  if (period === '24h' || period === '7j' || period === '1m') return `${local({ day: '2-digit', month: '2-digit' }, dm)} · ${hm}`;
  return local({ day: '2-digit', month: '2-digit', year: 'numeric' }, `${dm}/${d.getFullYear()}`);
}

/** Libellé seul, sans « : » ni emplacement (« Market cap: » → « Market cap »). */
function labelOf(s: string): string {
  return s.replace(/\s*\{\w+\}\s*$/, '').replace(/\s*[:：]\s*$/, '').trim();
}

/** Grand nombre sans devise : 19,8 M, 120 Md. */
function compactNumber(v: number): string {
  if (v >= 1e12) return `${formatNumber(v / 1e12)} T`;
  if (v >= 1e9) return `${formatNumber(v / 1e9)} ${billionSuffix()}`;
  if (v >= 1e6) return `${formatNumber(v / 1e6)} M`;
  return formatNumber(v);
}

/** Ligne de statistique à la Coinbase : libellé, pointillés, valeur (touchable si `onPress`). */
function StatRow({ label, value, right, onPress }: { label: string; value?: string; right?: React.ReactNode; onPress?: () => void }) {
  const { colors } = useTheme();
  const body = (
    <View style={{ minHeight: 40, flexDirection: 'row', alignItems: 'center', gap: 8 }}>
      <Text numberOfLines={1} style={{ flexShrink: 0, maxWidth: '62%', fontSize: 15, color: colors.textSecondary }}>{label}</Text>
      <View style={{ flex: 1, minWidth: 12, height: 1, borderBottomWidth: 1, borderStyle: 'dotted', borderColor: colors.border, marginTop: 6 }} />
      {right ?? <Text numberOfLines={1} style={{ fontSize: 15, fontFamily: fonts.semibold, color: colors.text, fontVariant: ['tabular-nums'] }}>{value}</Text>}
    </View>
  );
  return onPress ? <KPressable noScale onPress={onPress} accessibilityLabel={label}>{body}</KPressable> : body;
}

/** Lien entre le champ « prix cible » et sa barre « OK » (iOS). */
const PRICE_ALERT_ACCESSORY = 'price-alert-target';

export default function TokenDetail() {
  const { colors, typography } = useTheme();
  const insets = useSafeAreaInsets();
  const { id, chain: chainParam } = useLocalSearchParams<{ id: string; chain?: string }>();
  const t = useT();
  const { fiat, language, favorites } = useSettings(useShallow((s) => ({ fiat: s.fiat, language: s.language, favorites: s.favorites })));
  const toggleFavorite = useSettings((s) => s.toggleFavorite);
  const isFav = !!id && favorites.includes(id);
  const setActiveChain = useWallet((s) => s.setActiveChain);
  const account = useWallet((s) => s.account);
  const accounts = useWallet((s) => s.accounts);
  const activeAccountIndex = useWallet((s) => s.activeAccountIndex);
  const portfolio = usePortfolioStore(useShallow((s) => ({ holdings: s.holdings })));

  const [detail, setDetail] = useState<CoinDetail | null>(null);
  const [loadingDetail, setLoadingDetail] = useState(true);
  const [failed, setFailed] = useState(false);
  const [period, setPeriod] = useState<ChartPeriod>('7j');
  const [chart, setChart] = useState<ChartPoint[]>([]);
  const [loadingChart, setLoadingChart] = useState(true);
  const [activity, setActivity] = useState<import('../../src').TxSummary[] | null>(null);
  const [activityError, setActivityError] = useState(false);
  const [aboutExpanded, setAboutExpanded] = useState(false);
  const [tab, setTab] = useState<'overview' | 'activity'>('overview');
  const [risk, setRisk] = useState<import('../../src').RiskAssessment | null>(null);
  // Point sous le doigt pendant le scrub du graphique (null = pas de scrub).
  const [scrub, setScrub] = useState<ChartPoint | null>(null);
  // Création d'alerte de prix.
  const addAlert = usePriceAlerts((s) => s.add);
  const [alertOpen, setAlertOpen] = useState(false);
  const [alertDir, setAlertDir] = useState<'above' | 'below'>('above');
  const [alertTarget, setAlertTarget] = useState('');

  const openAlert = () => {
    setAlertTarget(detail?.price ? String(detail.price) : '');
    setAlertDir((detail?.change24h ?? 0) >= 0 ? 'above' : 'below');
    setAlertOpen(true);
  };
  const createAlert = () => {
    const target = Number(alertTarget.replace(',', '.'));
    if (!id || !Number.isFinite(target) || target <= 0) { toast.error(t("invalidPriceTitle"), t("invalidPriceDesc")); return; }
    addAlert({ coingeckoId: id, symbol: detail?.symbol || id, direction: alertDir, target });
    setAlertOpen(false);
    toast.success(t("alertCreated"), `${(detail?.symbol || id).toUpperCase()} ${alertDir === 'above' ? '≥' : '≤'} ${target} ${fiatSymbol(fiat)}`);
  };

  const { width } = useWindowDimensions();

  // Chaîne Kalyx correspondante (si le token est une de nos chaînes natives).
  // Un ID CoinGecko peut représenter plusieurs natifs (ETH sur L2) ; le
  // réseau de la position est donc prioritaire. Bitcoin ne doit jamais tomber
  // sur Bitlayer/Merlin simplement parce qu'ils partagent l'ID « bitcoin ».
  const holding = portfolio.holdings.find((h) =>
    h.id === id || h.coingeckoId === id || h.contract?.toLowerCase() === id?.toLowerCase(),
  );
  // Repli marché : un token pas encore détenu n'a pas de `holding.chainId`, mais
  // CoinGecko donne ses contrats par plateforme (`detail.platforms`). On matche
  // contre `coingeckoPlatform` de nos 60+ chaînes EVM configurées, pour ne plus
  // tomber sur « Marché multi-réseaux » (et bloquer Envoyer/Swap) alors que le
  // réseau est en fait déjà supporté par Kalyx.
  const marketChain = ALL_CHAINS.find(
    (c) => c.family === 'evm' && c.coingeckoPlatform != null && !!detail?.platforms[c.coingeckoPlatform],
  );
  const marketContract = marketChain?.coingeckoPlatform ? detail?.platforms[marketChain.coingeckoPlatform] : undefined;

  const chain = (chainParam ? ALL_CHAINS.find((c) => c.id === chainParam) : undefined)
    ?? (holding ? ALL_CHAINS.find((c) => c.id === holding.chainId) : undefined)
    ?? (id === 'bitcoin' ? ALL_CHAINS.find((c) => c.id === 'bitcoin') : undefined)
    ?? ALL_CHAINS.find((c) => c.coingeckoId === id && c.family !== 'evm')
    ?? marketChain;

  const mounted = React.useRef(true);
  useEffect(() => {
    return () => { mounted.current = false; };
  }, []);

  const loadDetail = React.useCallback(async () => {
    if (!id) return;
    setLoadingDetail(true);
    setFailed(false);
    const d = await getCoinDetail(id, fiat, language);
    if (mounted.current) {
      setDetail(d);
      setFailed(!d);
      setLoadingDetail(false);
    }
  }, [id, fiat, language]);

  useEffect(() => {
    loadDetail();
  }, [loadDetail]);

  useEffect(() => {
    if (!account?.address) return;
    const state = useWallet.getState();
    const stored = state.accounts.find((a) => a.index === state.activeAccountIndex);
    if (!stored) return;
    const acct = { evmAddress: stored.evmAddress, solAddress: stored.solAddress, btcAddress: stored.btcAddress, tonPublicKey: stored.tonPublicKey, tonVersion: stored.tonVersion };
    const pf = usePortfolioStore.getState();
    pf.hydrate(acct, fiat).then((current) => { if (current) void pf.refresh(acct, fiat); });
  }, [account?.address, fiat]);

  useEffect(() => {
    if (!id) return;
    // Période changée (1J → 1S…) avant la réponse : l'ancienne courbe est ignorée.
    let alive = true;
    const days = CHART_PERIODS.find((p) => p.key === period)?.days ?? '7';
    // Dernière courbe connue tout de suite ; le chargement ne s'affiche que s'il n'y en a pas.
    const known = peekMarketChartPoints(id, fiat, days);
    if (known && known.length > 1) setChart(known);
    setLoadingChart(!known || known.length < 2);
    getMarketChartPoints(id, fiat, days)
      .then((pts) => alive && (pts.length > 1 || !known) && setChart(pts))
      .catch(() => alive && !known && setChart([]))
      .finally(() => alive && setLoadingChart(false));
    return () => { alive = false; };
  }, [id, period, fiat]);

  const hasHolding = !!holding;
  const holdingContract = holding?.contract;
  const holdingKind = holding?.kind;
  const holdingSymbol = holding?.symbol;
  const heldEvmContract = chain?.family === 'evm'
    ? portfolio.holdings.find((h) => h.coingeckoId === id && h.contract)?.contract
    : undefined;
  useEffect(() => {
    if (!chain) return;
    const stored = accounts.find((a) => a.index === activeAccountIndex) ?? accounts[0];
    const address = addressForChain(stored, chain);
    if (!address) return;
    let alive = true;
    setActivity(null);
    setActivityError(false);
    const isNative = !holdingContract && (holdingKind === 'native' || !hasHolding);
    getAdapter(chain.id).getHistory(address)
      .then((txs) => {
        if (!alive) return;
        const symbol = (holdingSymbol ?? detail?.symbol ?? chain.nativeSymbol).toUpperCase();
        const filtered = txs.filter((tx) => isNative
          ? !tx.asset || tx.asset.toUpperCase() === 'NATIVE' || tx.asset.toUpperCase() === symbol
          : tx.asset?.toUpperCase() === symbol);
        setActivity(filtered.slice(0, 4));
      })
      .catch(() => alive && (setActivityError(true), setActivity([])));
    // Pas de position détenue, mais le contrat est connu via la plateforme CoinGecko
    // du marché (`marketContract`) : on peut quand même afficher l'analyse de sécurité.
    const contractToAssess = heldEvmContract ?? marketContract;
    if (contractToAssess && chain.evmChainId) {
      assessToken(chain.evmChainId, contractToAssess).then((r) => alive && setRisk(r)).catch(() => {});
    } else {
      setRisk(null);
    }
    return () => { alive = false; };
  }, [chain, accounts, activeAccountIndex, detail?.symbol, hasHolding, holdingContract, holdingKind, holdingSymbol, heldEvmContract, marketContract]);

  // Prix affiché : celui sous le doigt pendant le scrub, sinon le prix actuel.
  const shownPrice = scrub ? scrub.v : detail?.price ?? 0;
  // Variation depuis le début de la période jusqu'au point scrubbé.
  const scrubChange = scrub && chart.length > 1 && chart[0].v > 0 ? ((scrub.v - chart[0].v) / chart[0].v) * 100 : null;
  const owned = portfolio.holdings.filter((h) => h.coingeckoId === id && h.amount > 0);
  const ownedTotal = owned.reduce((sum, h) => sum + h.fiat, 0);
  const networkLogo = chain ? chainIconUrl(chain.id) : undefined;
  const assetName = detail?.name ?? (loadingDetail ? '…' : id ?? '');
  const networkName = chain?.name;

  const goSendReceive = (route: '/send' | '/receive') => {
    if (chain) {
      setActiveChain(chain.id);
      // Depuis la page d'un token : token et chaîne connus → on saute « Quoi envoyer ».
      if (route === '/send') {
        const sendParams: Record<string, string> = { chain: chain.id };
        if (holding) {
          if (holding.contract) {
            if (holding.kind === 'spl') sendParams.mint = holding.contract;
            else if (holding.kind === 'jetton') sendParams.jetton = holding.contract;
            else sendParams.contract = holding.contract;
          }
          sendParams.symbol = holding.symbol;
          sendParams.decimals = String(holding.decimals);
        }
        router.push({ pathname: '/send', params: sendParams });
      } else router.push(route);
    } else {
      toast.info(t('network'), t("soonToast"));
    }
  };

  // Logo du JETON (le logo du réseau va en pastille) ; contrat et décimales réels du jeton.
  const tokenLogo = detail?.image || holding?.logo || networkLogo;
  const showBadge = !!networkLogo && !!chain && (!!holding?.contract || !!marketContract || (chain.nativeSymbol === 'ETH' && chain.id !== 'ethereum'));
  const contract = holding?.contract ?? marketContract;
  const decimals = holding?.decimals ?? (contract ? undefined : chain?.nativeDecimals);
  const fiatSym = fiatSymbol(fiat);
  const explorerHref = chain?.explorerUrl
    ? contract && chain.family === 'evm'
      ? `${chain.explorerUrl.replace(/\/+$/, '')}/token/${contract}`
      : chain.explorerUrl
    : null;
  const copyContract = async () => {
    if (!contract) return;
    await Clipboard.setStringAsync(contract);
    toast.success(t('addressCopied'), shortAddress(contract));
  };
  const periodLabels: Record<string, string> = {
    '24h': t('chartPeriod24h'),
    '7j': t('chartPeriod7d'),
    '30j': t('chartPeriod30d'),
    '1an': t('chartPeriod1y'),
    all: t('periodAll'),
  };

  /*
   * FICHE TOKEN (2026-12), sur le modèle de Coinbase Wallet : en-tête compact
   * (retour, logo, symbole, favori, alerte), prix en grand, variation et
   * chiffres du marché sur une ligne, graphique bord à bord avec le prix
   * d'ouverture en pointillés, périodes, Envoyer / Recevoir, onglets
   * Aperçu / Activité, et Swap / Acheter toujours visibles en bas.
   */
  const periodChange = period === '24h' ? detail?.change24h ?? null : chart.length > 1 && chart[0].v > 0 ? ((chart[chart.length - 1].v - chart[0].v) / chart[0].v) * 100 : null;
  const shownChange = scrub ? scrubChange : periodChange;
  const shownUp = (shownChange ?? 0) >= 0;
  const lineColor = shownChange == null ? colors.textSecondary : shownUp ? colors.up : colors.down;
  const priceDigits = (v: number) => (v >= 1 ? 2 : v >= 0.01 ? 4 : 6);
  const sub = { fontSize: 15, lineHeight: 20, color: colors.textSecondary } satisfies TextStyle;
  const strong = { fontSize: 15, lineHeight: 20, fontFamily: fonts.semibold, color: colors.text, fontVariant: ['tabular-nums'] } satisfies TextStyle;
  const H2 = ({ children }: { children: React.ReactNode }) => <Text style={{ fontSize: 20, lineHeight: 26, fontFamily: fonts.bold, color: colors.text, marginBottom: 4 }}>{children}</Text>;

  const footer = (
    <View style={{ flexDirection: 'row', gap: 10, paddingHorizontal: 16, paddingTop: 10, paddingBottom: Math.max(insets.bottom, 10) + 6, backgroundColor: colors.bg }}>
      <KPressable onPress={() => router.push({ pathname: '/swap', params: { to: detail?.symbol ?? '' } })} haptic="light" accessibilityRole="button" accessibilityLabel={t('actionSwap')} style={{ flex: 1, height: 56, borderRadius: 28, backgroundColor: colors.surface2, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8 }}>
        <Icon name="swapVertical" size={20} color={colors.text} />
        <Text style={{ fontSize: 17, fontFamily: fonts.bold, color: colors.text }}>{t('actionSwap')}</Text>
      </KPressable>
      <KPressable onPress={() => router.push({ pathname: '/buy', params: { symbol: detail?.symbol ?? '', chain: chain?.id ?? '' } })} haptic="light" accessibilityRole="button" accessibilityLabel={t('buy')} style={{ flex: 1.6, height: 56, borderRadius: 28, backgroundColor: colors.primary, alignItems: 'center', justifyContent: 'center' }}>
        <Text style={{ fontSize: 17, fontFamily: fonts.bold, color: colors.onPrimary }}>{t('buy')}</Text>
      </KPressable>
    </View>
  );

  return (
    <>
      <Stack.Screen options={{ headerShown: false }} />
      <Screen scene="none" footer={failed ? undefined : footer}>
      {/* En-tête : retour, logo (pastille réseau), symbole et réseau, favori, alerte. */}
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 52 }}>
        <HeadRound icon="back" label={t('back')} onPress={() => (router.canGoBack() ? router.back() : router.replace('/markets'))} />
        <View style={{ flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: 10 }}>
          {tokenLogo ? <TokenIcon symbol={detail?.symbol ?? id ?? '?'} logo={tokenLogo} seed={contract ?? id} size={44} badge={showBadge ? networkLogo : null} /> : <Skeleton width={44} height={44} round />}
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text numberOfLines={1} style={{ fontSize: 18, lineHeight: 23, fontFamily: fonts.bold, color: colors.text }}>{detail?.symbol ?? (loadingDetail ? ' ' : (id ?? '').toUpperCase())}</Text>
            <Text numberOfLines={1} style={{ fontSize: 14, lineHeight: 18, color: colors.textSecondary }}>{networkName ?? t('multiChainMarket')}</Text>
          </View>
        </View>
        <HeadRound icon={isFav ? 'starFilled' : 'star'} label={t('favorites')} onPress={() => id && toggleFavorite(id)} />
        <HeadRound icon="bell" label={t('actionAlert')} onPress={openAlert} disabled={!detail} />
      </View>

      {failed ? (
        <Card variant="glass">
          <Text style={typography.bodyStrong}>{t("failedLoadTokenTitle")}</Text>
          <Text style={typography.muted}>{t("failedLoadTokenDesc")}</Text>
          <Text onPress={loadDetail} style={{ color: colors.primary, fontFamily: fonts.bold, marginTop: spacing(1) }}>{t("actionRetry")}</Text>
        </Card>
      ) : (
        <>
          {/* Nom, prix (celui sous le doigt pendant le scrub), puis variation et marché sur une ligne. */}
          <View style={{ gap: 2, marginTop: -6 }}>
            <Text numberOfLines={1} style={{ fontSize: 15, lineHeight: 20, fontFamily: fonts.semibold, color: colors.textSecondary }}>{assetName}</Text>
            {loadingDetail && !scrub ? (
              <Skeleton width={200} height={46} />
            ) : (
              <Text numberOfLines={1} adjustsFontSizeToFit style={{ fontSize: 42, lineHeight: 50, fontFamily: fonts.bold, letterSpacing: -1, color: colors.text, fontVariant: ['tabular-nums'] }}>
                {money(shownPrice, priceDigits(shownPrice))} {fiatSym}
              </Text>
            )}
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 16, alignItems: 'center' }} style={{ flexGrow: 0 }}>
              <Text style={sub}>
                {shownChange != null ? <Text style={{ fontFamily: fonts.semibold, color: lineColor, fontVariant: ['tabular-nums'] }}>{shownUp ? '▲' : '▼'} {formatPercent(Math.abs(shownChange))} </Text> : null}
                {scrub ? formatScrubDate(scrub.t, period) : periodLabels[period]}
              </Text>
              {detail && detail.marketCap > 0 ? <Text style={sub}><Text style={strong}>{compact(detail.marketCap)} {fiatSym}</Text> {t('marketCapShort')}</Text> : null}
              {detail && detail.volume24h > 0 ? <Text style={sub}><Text style={strong}>{compact(detail.volume24h)} {fiatSym}</Text> {t('volShort')}</Text> : null}
            </ScrollView>
          </View>

          {/* Graphique bord à bord. */}
          <View style={{ marginHorizontal: -SCREEN_MARGIN, height: 250, justifyContent: 'center', marginTop: -8 }}>
            {loadingChart && chart.length === 0 ? (
              <View style={{ paddingHorizontal: SCREEN_MARGIN }}><Skeleton height={200} /></View>
            ) : chart.length < 2 ? (
              <Text style={[typography.muted, { textAlign: 'center' }]}>{t("noChartData")}</Text>
            ) : (
              <InteractiveChart points={chart} color={lineColor} width={width} height={250} onScrub={setScrub} baseline />
            )}
          </View>

          {/* Périodes : texte simple, la période active dans une pastille. */}
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginTop: -10 }}>
            {CHART_PERIODS.map((p) => {
              const on = p.key === period;
              return (
                <KPressable key={p.key} onPress={() => setPeriod(p.key)} haptic="light" accessibilityRole="tab" accessibilityState={{ selected: on }} accessibilityLabel={periodLabels[p.key] || p.label} style={{ height: 34, paddingHorizontal: 14, borderRadius: 17, alignItems: 'center', justifyContent: 'center', backgroundColor: on ? colors.surface2 : 'transparent' }}>
                  <Text style={{ fontSize: 14.5, fontFamily: on ? fonts.bold : fonts.semibold, color: on ? colors.text : colors.textSecondary }}>{periodLabels[p.key] || p.label}</Text>
                </KPressable>
              );
            })}
          </View>

          {/* Envoyer / Recevoir. */}
          <View style={{ flexDirection: 'row', gap: 10 }}>
            {([['send', t('send'), () => goSendReceive('/send'), chain?.family === 'bitcoin'], ['receive', t('receive'), () => goSendReceive('/receive'), false]] as const).map(([icon, label, onPress, off]) => (
              <KPressable key={icon} onPress={onPress} disabled={off} haptic="light" accessibilityRole="button" accessibilityLabel={label} style={{ flex: 1, height: 50, borderRadius: 25, backgroundColor: colors.surface1, borderWidth: 1, borderColor: colors.border, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, opacity: off ? 0.4 : 1 }}>
                <Icon name={icon} size={19} color={colors.text} />
                <Text style={{ fontSize: 16, fontFamily: fonts.bold, color: colors.text }}>{label}</Text>
              </KPressable>
            ))}
          </View>

          {/* Onglets Aperçu / Activité. */}
          <View style={{ flexDirection: 'row', gap: 24, borderBottomWidth: 1, borderBottomColor: colors.border }}>
            {([['overview', t('tokenOverview')], ['activity', t('activity')]] as const).map(([k, label]) => (
              <KPressable key={k} noScale onPress={() => setTab(k)} accessibilityRole="tab" accessibilityState={{ selected: tab === k }} accessibilityLabel={label} style={{ paddingBottom: 10, borderBottomWidth: 2, borderBottomColor: tab === k ? colors.text : 'transparent', marginBottom: -1 }}>
                <Text style={{ fontSize: 18, fontFamily: fonts.bold, color: tab === k ? colors.text : colors.textSecondary }}>{label}</Text>
              </KPressable>
            ))}
          </View>

          {tab === 'overview' ? (
            <>
              {/* Ta position : valeur, puis le détail par réseau. */}
              {owned.length > 0 ? (
                <View>
                  <H2>{t('yourBalance')}</H2>
                  <Text style={{ fontSize: 28, lineHeight: 34, fontFamily: fonts.bold, color: colors.text, fontVariant: ['tabular-nums'] }} numberOfLines={1} adjustsFontSizeToFit>{money(ownedTotal, 2)} {fiatSym}</Text>
                  {owned.map((h: Holding) => (
                    <View key={h.id} style={{ flexDirection: 'row', alignItems: 'center', gap: 12, height: 56 }}>
                      {chainIconUrl(h.chainId) ? <LogoImage uri={chainIconUrl(h.chainId)!} size={28} /> : null}
                      <View style={{ flex: 1, minWidth: 0 }}>
                        <Text style={strong} numberOfLines={1}>{formatTokenAmount(h.raw, h.decimals)} {h.symbol}</Text>
                        <Text style={[sub, { fontSize: 13.5 }]} numberOfLines={1}>{ALL_CHAINS.find((c) => c.id === h.chainId)?.name ?? h.chainId}</Text>
                      </View>
                      <Text style={strong}>{money(h.fiat, 2)} {fiatSym}</Text>
                    </View>
                  ))}
                </View>
              ) : null}

              {/* Statistiques du marché, lignes à pointillés. */}
              {detail ? (
                <View>
                  <H2>{t('tokenStats')}</H2>
                  {detail.marketCap > 0 ? <StatRow label={labelOf(t('marketCapLabel'))} value={`${compact(detail.marketCap)} ${fiatSym}`} /> : null}
                  {detail.volume24h > 0 ? <StatRow label={labelOf(t('volume24hLabel'))} value={`${compact(detail.volume24h)} ${fiatSym}`} /> : null}
                  {detail.circulatingSupply > 0 ? <StatRow label={labelOf(t('circulatingSupplyLabel'))} value={compactNumber(detail.circulatingSupply)} /> : null}
                  {detail.ath > 0 ? <StatRow label="ATH" value={`${money(detail.ath, priceDigits(detail.ath))} ${fiatSym}`} /> : null}
                  {detail.atl > 0 ? <StatRow label="ATL" value={`${money(detail.atl, priceDigits(detail.atl))} ${fiatSym}`} /> : null}
                </View>
              ) : null}

              {/* Token : réseau, contrat (copiable), décimales, sécurité, explorateur. */}
              <View>
                <H2>{t('tokenDetailsTitle')}</H2>
                <StatRow label={labelOf(t('networkLabel'))} right={
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                    {networkLogo ? <LogoImage uri={networkLogo} size={18} /> : null}
                    <Text style={strong}>{chain?.name ?? t('multiChainMarket')}</Text>
                  </View>
                } />
                {contract ? (
                  <StatRow label={t('contractLabel')} onPress={copyContract} right={
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                      <Text style={strong}>{shortAddress(contract)}</Text>
                      <Icon name="copy" size={15} color={colors.textSecondary} />
                    </View>
                  } />
                ) : null}
                {decimals != null ? <StatRow label={labelOf(t('decimalsLabel'))} value={String(decimals)} /> : null}
                <StatRow label={t('securityTitle')} right={
                  risk ? (
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}>
                      <Icon name={risk.level === 'danger' ? 'warning' : 'check'} size={15} color={risk.level === 'danger' ? colors.danger : colors.up} />
                      <Text style={[strong, { color: risk.level === 'danger' ? colors.danger : colors.up }]}>{risk.level === 'danger' ? t('securityRisk') : t('securitySafe')}</Text>
                    </View>
                  ) : (
                    <Text style={strong}>—</Text>
                  )
                } />
                {!risk ? <Text style={[sub, { fontSize: 13.5, marginTop: -6 }]}>{t('securityUnavailable')}</Text> : null}
                {risk?.level === 'danger' && risk.reasons.length > 0 ? (
                  <Text style={[sub, { color: colors.danger, fontSize: 13.5 }]}>{risk.reasons.map((r) => t(r as never) || r).join(' · ')} · {t('goplusAnalysis')}</Text>
                ) : null}
                {explorerHref ? (
                  <StatRow label={t('viewOnExplorer')} onPress={() => Linking.openURL(explorerHref).catch(() => {})} right={<Icon name="chevron" size={16} color={colors.textSecondary} />} />
                ) : null}
              </View>

              {/* À propos. */}
              {detail?.description ? (
                <View>
                  <H2>{fill(t('aboutTokenTitle'), { name: detail.name })}</H2>
                  {(detail.descriptionLang ?? 'en') !== language ? <Text style={[sub, { fontSize: 12.5, marginBottom: 6, color: colors.textTertiary }]}>{t('tokDescEnglish')}</Text> : null}
                  <Text numberOfLines={aboutExpanded ? undefined : 5} style={[sub, { lineHeight: 22, color: colors.text, opacity: 0.85 }]}>{detail.description}</Text>
                  {detail.description.length > 320 ? (
                    <KPressable onPress={() => setAboutExpanded((v) => !v)} hitSlop={8} accessibilityLabel={aboutExpanded ? t('readLess') : t('readMore')}>
                      <Text style={{ fontSize: 15, color: colors.text, marginTop: 8, fontFamily: fonts.bold }}>{aboutExpanded ? t("readLess") : t("readMore")}</Text>
                    </KPressable>
                  ) : null}
                </View>
              ) : null}
            </>
          ) : (
            /* Activité de ce token. */
            <View>
              {activity === null ? (
                <View style={{ gap: 10 }}>{[0, 1, 2].map((i) => <Skeleton key={i} height={52} />)}</View>
              ) : activityError ? (
                <Text style={sub}>{t("activityUnavailable")}</Text>
              ) : activity.length === 0 ? (
                <Text style={sub}>{t("noTxFound")}</Text>
              ) : (
                activity.map((tx, i) => <TxRow key={tx.hash} tx={tx} symbol={detail?.symbol ?? id ?? ''} decimals={tx.decimals ?? decimals ?? chain?.nativeDecimals ?? 18} logoUri={tokenLogo} price={detail?.price} fiatSymbol={fiatSym} divider={i > 0} explorerUrl={chain?.explorerUrl} />)
              )}
            </View>
          )}
        </>
      )}

      {/* Modale : créer une alerte de prix */}
      <SafeModal visible={alertOpen} transparent animationType="slide" onRequestClose={() => setAlertOpen(false)}>
        <KeyboardAvoidingView style={{ flex: 1 }} behavior="padding">
        {/* Fond : cible de fermeture. Ni rebond ni vibration — ce n'est pas un
            bouton, et une feuille qui tremble quand on la ferme fait cheap. */}
        <KPressable
          noScale
          haptic="none"
          accessibilityLabel={t('cancel')}
          style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.55)', justifyContent: 'flex-end' }}
          onPress={() => setAlertOpen(false)}
        >
          {/* Absorbe les taps pour qu'ils ne ferment pas la feuille. */}
          {/* Bas de feuille au-dessus de l'indicateur d'accueil (zone sûre). */}
          <KPressable noScale haptic="none" style={{ backgroundColor: colors.bg, borderTopLeftRadius: radii.xxl, borderTopRightRadius: radii.xxl, padding: spacing(2.5), paddingBottom: spacing(2.5) + insets.bottom, gap: spacing(1.75) }}>
            <View style={{ alignSelf: 'center', width: 40, height: 4, borderRadius: radii.full, backgroundColor: colors.border }} />
            <Text style={typography.section}>{t('priceAlertTitle')}{(detail?.symbol || id || '').toUpperCase()}</Text>

            <View style={{ flexDirection: 'row', gap: spacing(1) }}>
              {(['above', 'below'] as const).map((d) => {
                const on = alertDir === d;
                return (
                  <KPressable
                    key={d}
                    onPress={() => setAlertDir(d)}
                    accessibilityRole="radio"
                    accessibilityState={{ selected: on }}
                    accessibilityLabel={d === 'above' ? t('alertAbove') : t('alertBelow')}
                    style={{ flex: 1, paddingVertical: spacing(1.25), borderRadius: radii.md, alignItems: 'center', backgroundColor: on ? colors.primary : colors.surface1, borderWidth: 1, borderColor: on ? colors.primary : colors.border }}
                  >
                    <Text style={{ color: on ? colors.onPrimary : colors.text, fontFamily: fonts.semibold }}>{d === 'above' ? t("alertAbove") : t("alertBelow")}</Text>
                  </KPressable>
                );
              })}
            </View>

            <View style={{ backgroundColor: colors.surface2, borderRadius: radii.md, paddingHorizontal: spacing(1.5), flexDirection: 'row', alignItems: 'center', gap: spacing(1) }}>
              <TextInput value={alertTarget} onChangeText={setAlertTarget} keyboardType="decimal-pad" inputAccessoryViewID={Platform.OS === 'ios' ? PRICE_ALERT_ACCESSORY : undefined} placeholder={t("targetPricePlaceholder")} placeholderTextColor={colors.textSecondary} style={{ flex: 1, color: colors.text, fontSize: fontSize.xxl, paddingVertical: spacing(1.5) }} />
              <Text style={{ color: colors.textSecondary, fontFamily: fonts.semibold }}>{fiatSymbol(fiat)}</Text>
            </View>

            <Button label={t('actionCreateAlert')} onPress={createAlert} />
            <Text style={[typography.muted, { textAlign: 'center' }]}>{t("alertFooterText")}</Text>
          </KPressable>
        </KPressable>
        </KeyboardAvoidingView>
        {/*
          Le pavé decimal-pad d'iOS n'a NI touche Retour NI moyen de se fermer :
          il recouvrait « Créer l'alerte » et seul un tap sur le fond (qui ferme
          la feuille) le faisait partir. Barre « OK » au-dessus du pavé. Android
          a sa touche de validation et le bouton retour.
        */}
        {Platform.OS === 'ios' ? (
          <InputAccessoryView nativeID={PRICE_ALERT_ACCESSORY}>
            <View style={{ flexDirection: 'row', justifyContent: 'flex-end', paddingHorizontal: spacing(2), paddingVertical: spacing(1), backgroundColor: colors.surface2, borderTopWidth: 1, borderTopColor: colors.border }}>
              <KPressable noScale haptic="none" onPress={() => Keyboard.dismiss()} accessibilityRole="button" accessibilityLabel={t('done')} hitSlop={8}>
                <Text style={{ color: colors.primary, fontFamily: fonts.semibold, fontSize: fontSize.md }}>{t('done')}</Text>
              </KPressable>
            </View>
          </InputAccessoryView>
        ) : null}
      </SafeModal>
    </Screen>
    </>
  );
}
