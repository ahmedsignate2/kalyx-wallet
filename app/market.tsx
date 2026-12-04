import { memo, useCallback, useEffect, useEffectEvent, useMemo, useRef, useState } from 'react';
import { Text, RefreshControl, ScrollView, Pressable, View } from 'react-native';
import { fontFamily } from '../ui/tokens';
import { Stack, router, usePathname, useFocusEffect } from 'expo-router';
import { TabHeader, HeadRound } from '../ui/TabHeader';
import { Icon } from '../ui/icon';
import { GlassPill, GlassMenu, type GlassOption } from '../ui/Glass';
import { EmptyState, ScreenHeader, Avatar, RemoteIcon, Card, CardCell, Input, ListRow, MarketRow, ScreenList, SegmentedControl, SkeletonRow } from '../ui/kit';
import { spacing, useTheme } from '../ui/theme';
import { useSettings, useT, fiatSymbol, FIATS } from '../lib/settingsStore';
import { MarketHighlights } from '../ui/MarketHighlights';
import { getMarkets, getMarketsByIds, peekMarkets, peekMarketsByIds, sortMarkets, searchCoins, getTrendingIds, peekTrendingIds, inTrendingOrder, changeFor, type MarketCategory, type MarketPeriod, type MarketCoin, type SearchCoin, formatFiat, decimalSeparator } from '../src';
import { useShallow } from 'zustand/react/shallow';

const money = formatFiat;

const keyOf = (m: MarketCoin) => m.id;

/*
 * Ligne mémoïsée : un re-render de l'écran (rafraîchissement, favoris, saisie)
 * ne redessine que les lignes dont la cotation a changé. `coin` vient tel quel
 * de la réponse réseau (le tri ne fait que réordonner les mêmes objets) : une
 * comparaison d'identité suffit à savoir si son prix, sa variation ou sa
 * courbe ont bougé.
 */
/** Badge « vérifié » bleu, comme Coinbase : seule couleur hors vert/rouge de l'écran. */
const VERIFIED = '#3DB6F2';

const CoinRow = memo(
  function CoinRow({ coin, fiat, first, last }: { coin: MarketCoin; fiat: string; first: boolean; last: boolean }) {
    // Ligne façon Coinbase Wallet (2026-12) : gros logo, symbole en gras, capitalisation, prix et ▲/▼.
    const { colors } = useTheme();
    const t = useT();
    const open = useCallback(() => router.push(`/token/${coin.id}`), [coin.id]);
    const up = coin.change24h >= 0;
    // EN DIRECT : un prix qui bouge s'allume une seconde dans le sens du mouvement.
    const prev = useRef(coin.price);
    const [flash, setFlash] = useState<'up' | 'down' | null>(null);
    useEffect(() => {
      if (coin.price === prev.current) return;
      setFlash(coin.price > prev.current ? 'up' : 'down');
      prev.current = coin.price;
      const id = setTimeout(() => setFlash(null), 900);
      return () => clearTimeout(id);
    }, [coin.price]);
    const cap = coin.marketCap ? `${t('marketCapShort')} ${compactMoney(coin.marketCap)} ${fiatSymbol(fiat)}` : coin.name;
    return (
      <Pressable onPress={open} accessibilityRole="button" accessibilityLabel={coin.name} style={{ height: 76, flexDirection: 'row', alignItems: 'center', gap: 14 }}>
        <View style={{ width: 54, height: 54, borderRadius: 27, backgroundColor: colors.surface2, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' }}>
          <RemoteIcon uri={coin.image} label={coin.symbol} size={54} />
        </View>
        <View style={{ flex: 1, minWidth: 0 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}>
            <Text numberOfLines={1} style={{ flexShrink: 1, fontSize: 18.5, lineHeight: 24, fontFamily: fontFamily.bold, color: colors.text }}>{coin.symbol}</Text>
            {/* Top 50 par capitalisation (CoinGecko) : badge de token référencé, comme Coinbase. */}
            <Icon name="verified" size={20} color={VERIFIED} />
          </View>
          <Text numberOfLines={1} style={{ fontSize: 16.5, lineHeight: 22, color: colors.textSecondary }}>{cap}</Text>
        </View>
        <View style={{ alignItems: 'flex-end' }}>
          <Text numberOfLines={1} style={{ fontSize: 18.5, lineHeight: 24, fontFamily: fontFamily.bold, fontVariant: ['tabular-nums'], color: flash === 'up' ? colors.up : flash === 'down' ? colors.down : colors.text }}>{`${money(coin.price, coin.price >= 0.1 ? 2 : coin.price >= 0.001 ? 4 : 6)} ${fiatSymbol(fiat)}`}</Text>
          <Text style={{ fontSize: 16.5, lineHeight: 22, fontFamily: fontFamily.bold, fontVariant: ['tabular-nums'], color: up ? colors.up : colors.down }}>{up ? '▲' : '▼'} {Math.abs(coin.change24h).toFixed(2).replace('.', decimalSeparator())} %</Text>
        </View>
      </Pressable>
    );
  },
  (a, b) => a.coin === b.coin && a.fiat === b.fiat && a.first === b.first && a.last === b.last,
);

/** Montant compact (1,78 T / 344 Md / 64,8 M), avec repli si Intl ne connaît pas « compact ». */
function compactMoney(v: number): string {
  try {
    return new Intl.NumberFormat(undefined, { notation: 'compact', maximumFractionDigits: 2 }).format(v);
  } catch {
    const u: [number, string][] = [[1e12, 'T'], [1e9, 'B'], [1e6, 'M'], [1e3, 'k']];
    for (const [n, l] of u) if (v >= n) return `${(v / n).toFixed(2)} ${l}`;
    return v.toFixed(0);
  }
}

export default function Market() {
  // Onglet Marchés (barre) : l'avatar ; écran poussé (/market) : la flèche de retour.
  const isTab = usePathname() === '/markets';
  const { colors, typography } = useTheme();
  const t = useT();
  const { fiat } = useSettings(useShallow((s) => ({ fiat: s.fiat })));
  const favorites = useSettings((s) => s.favorites);
  // Dernières valeurs connues tout de suite (cache), puis le réseau.
  /*
   * FILTRES (2026-12, pastilles liquid glass) : catégorie CoinGecko, période de
   * variation et devise. Tous réels : la catégorie et les variations viennent
   * de l'API, rien n'est calculé ni inventé ici.
   */
  const [category, setCategory] = useState<MarketCategory | 'all'>('all');
  const cat = category === 'all' ? undefined : category;
  const [period, setPeriod] = useState<MarketPeriod>('h24');
  const [menu, setMenu] = useState<'category' | 'period' | 'fiat' | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const [reloadTick, setReloadTick] = useState(0);
  const [coins, setCoins] = useState<MarketCoin[]>(() => peekMarkets(useSettings.getState().fiat, 50) ?? []);
  // Onglet Favoris par défaut SEULEMENT s'il y en a : sinon on ouvrirait sur un vide.
  const [tab, setTab] = useState(() => (useSettings.getState().favorites.length ? 'favorites' : 'top'));
  /*
   * VRAIS FAVORIS. L'onglet affichait le top 10, quels que soient les favoris
   * choisis (étoile de la fiche token). On lit maintenant ces coins-là, même
   * hors du top 50.
   */
  const [favCoins, setFavCoins] = useState<MarketCoin[] | null>(() => {
    const s = useSettings.getState();
    return s.favorites.length ? peekMarketsByIds(s.fiat, s.favorites) ?? null : null;
  });
  const favKey = favorites.join(',');
  const fetchFavorites = useEffectEvent(() => (favorites.length ? getMarketsByIds(fiat, favorites) : null));
  useEffect(() => {
    const req = fetchFavorites();
    if (!req) { setFavCoins([]); return; }
    let alive = true;
    req.then((l) => alive && setFavCoins(l)).catch(() => alive && setFavCoins([]));
    return () => { alive = false; };
  }, [fiat, favKey]);
  /*
   * TENDANCES : les cryptos les plus recherchées sur CoinGecko (24 h), lues à
   * la première ouverture de l'onglet. Dernier relevé connu d'abord, puis le réseau.
   */
  const [trending, setTrending] = useState<MarketCoin[] | null>(() => {
    const ids = peekTrendingIds();
    const cached = ids?.length ? peekMarketsByIds(useSettings.getState().fiat, ids) : undefined;
    return ids && cached ? inTrendingOrder(cached, ids) : null;
  });
  const [trendingFailed, setTrendingFailed] = useState(false);
  useEffect(() => {
    if (tab !== 'trending') return;
    let alive = true;
    setTrendingFailed(false);
    getTrendingIds()
      .then(async (ids) => (ids.length ? inTrendingOrder(await getMarketsByIds(fiat, ids), ids) : []))
      .then((l) => {
        if (!alive) return;
        if (l.length) setTrending(l);
        else setTrendingFailed(true);
      })
      .catch(() => alive && setTrendingFailed(true));
    return () => {
      alive = false;
    };
  }, [tab, fiat]);
  const [query, setQuery] = useState('');
  const [showSearch, setShowSearch] = useState(false);
  const [results, setResults] = useState<SearchCoin[]>([]);
  const [searching, setSearching] = useState(false);

  useEffect(() => {
    // En échec, on GARDE ce qui est affiché (valeurs réelles, datées) plutôt qu'un écran vide.
    // Autre catégorie : ses derniers chiffres connus tout de suite (ou le squelette), puis le réseau.
    setCoins(peekMarkets(fiat, 50, cat) ?? []);
    setLoadFailed(false);
    let alive = true;
    // Rien reçu et rien en cache : on le dit (avec Réessayer) au lieu d'un squelette sans fin.
    getMarkets(fiat, 50, cat)
      .then((l) => { if (!alive) return; if (l.length) setCoins(l); else setLoadFailed(true); })
      .catch(() => alive && setLoadFailed(true));
    return () => { alive = false; };
  }, [fiat, cat, reloadTick]);

  // EN DIRECT : tant que l'écran est affiché, les prix se relisent toutes les 30 s
  // (rythme sûr pour CoinGecko). En échec, on garde les derniers prix connus.
  useFocusEffect(
    useCallback(() => {
      const id = setInterval(() => { getMarkets(fiat, 50, cat).then((l) => l.length && setCoins(l)).catch(() => {}); }, 30_000);
      return () => clearInterval(id);
    }, [fiat, cat]),
  );

  // Balayer vers le bas pour rafraîchir le marché.
  const [refreshing, setRefreshing] = useState(false);
  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    try {
      setCoins(await getMarkets(fiat, 50, cat));
    } catch {
      /* ignore */
    } finally {
      setRefreshing(false);
    }
  }, [fiat, cat]);

  // Recherche globale (toutes les cryptos) via CoinGecko, avec debounce.
  useEffect(() => {
    const q = query.trim();
    if (!q) {
      setResults([]);
      setSearching(false);
      return;
    }
    setSearching(true);
    // Résultats d'une requête PRÉCÉDENTE ignorés : « bit » ne doit pas remplacer « bitcoin » s'il répond plus tard.
    let alive = true;
    const id = setTimeout(async () => {
      const r = await searchCoins(q);
      if (!alive) return;
      setResults(r);
      setSearching(false);
    }, 300);
    return () => {
      alive = false;
      clearTimeout(id);
    };
  }, [query]);

  const searchMode = query.trim().length > 0;
  // La variation affichée (et le tri Gagnants/Perdants) suit la période choisie.
  const base = useMemo(() => {
    const withPeriod = (l: MarketCoin[]) => (period === 'h24' ? l : l.map((c) => ({ ...c, change24h: changeFor(c, period) })));
    const list = withPeriod(tab === 'trending' ? trending ?? [] : tab === 'favorites' ? favCoins ?? [] : coins);
    return tab === 'gainers' ? sortMarkets(list, 'gainers') : tab === 'losers' ? sortMarkets(list, 'losers') : list;
  }, [tab, coins, favCoins, trending, period]);
  const lastIndex = base.length - 1;
  const renderCoin = useCallback(
    ({ item, index }: { item: MarketCoin; index: number }) => (
      <CoinRow coin={item} fiat={fiat} first={index === 0} last={index === lastIndex} />
    ),
    [fiat, lastIndex],
  );
  const favEmpty = tab === 'favorites' && favCoins !== null && favCoins.length === 0;

  const tabs = [
    { key: 'favorites', label: t('favorites') },
    { key: 'top', label: t('top') },
    { key: 'trending', label: t('marketTrending') },
    { key: 'gainers', label: t('gainers') },
    { key: 'losers', label: t('losers') },
  ];

  const showList = !searchMode && !favEmpty && base.length > 0;

  const categoryOptions: GlassOption<MarketCategory | 'all'>[] = [
    { key: 'all', label: t('mfAllCategories'), icon: 'tabs' },
    { key: 'layer-1', label: 'Layer 1' },
    { key: 'decentralized-finance-defi', label: 'DeFi' },
    { key: 'stablecoins', label: 'Stablecoins' },
    { key: 'meme-token', label: 'Memes' },
    { key: 'artificial-intelligence', label: t('mfAi') },
    { key: 'gaming', label: 'Gaming' },
    { key: 'real-world-assets-rwa', label: 'RWA' },
  ];
  const periodOptions: GlassOption<MarketPeriod>[] = [
    { key: 'h1', label: t('mfH1') },
    { key: 'h24', label: t('mfH24') },
    { key: 'd7', label: t('mfD7') },
    { key: 'd30', label: t('mfD30') },
  ];
  const fiatOptions: GlassOption<string>[] = FIATS.map((f) => ({ key: f.code, label: t(f.nameKey), hint: `${f.code.toUpperCase()} ${f.symbol}` }));
  // Catégorie : seulement sur les listes tirées du marché complet (pas Favoris ni Tendances).
  const categoryApplies = tab === 'top' || tab === 'gainers' || tab === 'losers';

  return (
    <ScreenList
      data={showList ? base : []}
      keyExtractor={keyOf}
      renderItem={renderCoin}
      initialNumToRender={10}
      maxToRenderPerBatch={8}
      updateCellsBatchingPeriod={50}
      windowSize={7}
      removeClippedSubviews
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={colors.primary} colors={[colors.primary]} />}
      header={
        <>
          <Stack.Screen options={{ headerShown: false }} />
          {/* Comme Coinbase : la recherche est un rond dans l'en-tête ; le champ n'apparaît qu'à la demande. */}
          <TabHeader title={t('market')} back={router.canGoBack() && !isTab} right={<HeadRound icon={showSearch ? 'close' : 'search'} label={t('searchCrypto')} onPress={() => { if (showSearch) setQuery(''); setShowSearch((v) => !v); }} />} />
          {showSearch ? <Input icon="search" value={query} onChangeText={setQuery} placeholder={t('searchCrypto')} autoFocus /> : null}
          {searchMode ? (
            <Card variant="glass">
              {searching && results.length === 0 ? (
                <Text style={[typography.muted, { textAlign: 'center', paddingVertical: spacing(2) }]}>{t('searching')}</Text>
              ) : results.length === 0 ? (
                <Text style={[typography.muted, { textAlign: 'center', paddingVertical: spacing(2) }]}>{t('noResults')}</Text>
              ) : (
                results.map((c, i) => (
                  <ListRow
                    key={c.id}
                    wrap
                    divider={i > 0}
                    style={{ paddingHorizontal: 0 }}
                    left={
                      c.thumb ? (
                        <RemoteIcon uri={c.thumb} label={c.symbol} size={36} />
                      ) : (
                        <Avatar label={c.id ?? c.symbol} />
                      )
                    }
                    title={c.name}
                    subtitle={c.symbol}
                    right={c.rank ? <Text style={typography.muted}>#{c.rank}</Text> : undefined}
                    onPress={() => router.push(`/token/${c.id}`)}
                  />
                ))
              )}
            </Card>
          ) : (
            <>
              {/* BTC et ETH en grandes cartes, avec la courbe 7 jours. */}
              <MarketHighlights />
              {/* Onglets soulignés qui défilent (style A) : plus de libellés tronqués. */}
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 24 }} style={{ flexGrow: 0, borderBottomWidth: 1, borderBottomColor: colors.border }}>
                {tabs.map((it) => (
                  <Pressable key={it.key} onPress={() => setTab(it.key as typeof tab)} accessibilityRole="tab" accessibilityState={{ selected: tab === it.key }} style={{ paddingBottom: 10, borderBottomWidth: 2, borderBottomColor: tab === it.key ? colors.text : 'transparent', marginBottom: -1 }}>
                    <Text style={{ fontSize: 20, fontFamily: fontFamily.bold, color: tab === it.key ? colors.text : colors.textSecondary }}>{it.label}</Text>
                  </Pressable>
                ))}
              </ScrollView>
              {/* Filtres en pastilles liquid glass (défilent si l'écran est étroit). */}
              <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ flexGrow: 0, marginHorizontal: -16 }} contentContainerStyle={{ gap: 10, paddingHorizontal: 16, paddingVertical: 4 }}>
                {categoryApplies ? <GlassPill icon="tabs" active={category !== 'all'} label={categoryOptions.find((o) => o.key === category)?.label ?? ''} onPress={() => setMenu('category')} /> : null}
                <GlassPill icon="clock" active={period !== 'h24'} label={periodOptions.find((o) => o.key === period)?.label ?? ''} onPress={() => setMenu('period')} />
                <GlassPill icon="currency" label={`${fiat.toUpperCase()} ${fiatSymbol(fiat)}`} onPress={() => setMenu('fiat')} />
              </ScrollView>
              <GlassMenu visible={menu === 'category'} title={t('mfCategory')} options={categoryOptions} value={category} onSelect={setCategory} onClose={() => setMenu(null)} />
              <GlassMenu visible={menu === 'period'} title={t('mfPeriod')} options={periodOptions} value={period} onSelect={setPeriod} onClose={() => setMenu(null)} />
              <GlassMenu visible={menu === 'fiat'} title={t('currency')} options={fiatOptions} value={fiat} onSelect={(f) => useSettings.getState().setFiat(f)} onClose={() => setMenu(null)} />
              {tab === 'trending' ? <Text style={[typography.muted, { fontSize: 12 }]}>{t('marketTrendingNote')}</Text> : null}
              {favEmpty ? (
                <Card variant="glass">
                  <EmptyState icon="star" title={t('favorites')} body={t('favoritesEmpty')} />
                </Card>
              ) : tab === 'trending' && trendingFailed && base.length === 0 ? (
                <Card variant="glass">
                  <EmptyState icon="warning" title={t('marketTrending')} body={t('marketTrendingFailed')} />
                </Card>
              ) : categoryApplies && loadFailed && base.length === 0 ? (
                <Card variant="glass">
                  <EmptyState icon="warning" title={t('networkError')} actionLabel={t('retry')} onAction={() => setReloadTick((n) => n + 1)} />
                </Card>
              ) : base.length === 0 ? (
                <Card variant="glass">
                  {[0, 1, 2, 3, 4].map((i) => <SkeletonRow key={i} divider={i > 0} />)}
                </Card>
              ) : null}
            </>
          )}
        </>
      }
      listFooter={searchMode ? null : <Text style={[typography.muted, { textAlign: 'center' }]}>{t('realTimePrices')}</Text>}
    />
  );
}
