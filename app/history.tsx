/**
 * Activité — refaite.
 *
 * L'ancien écran empilait toutes les transactions de tous les réseaux, spam
 * compris : les tokens « visitez ce site », les transferts à zéro et les sosies
 * d'adresses occupaient la moitié de la liste, et chaque ligne répétait son
 * montant dans le titre et à droite. Ici :
 *   - le tri anti-spam se fonde sur l'ADRESSE du token et sur l'historique
 *     réel de l'utilisateur (voir `src/domain/tx/spam.ts`), pas sur un symbole
 *     que n'importe qui peut copier ;
 *   - les lignes suspectes sont repliées en bas, avec leur raison ;
 *   - une tentative d'empoisonnement d'adresse est signalée en tête ;
 *   - une ligne = un verbe, une contrepartie, un montant — lisible d'un coup d'œil ;
 *   - la liste est virtualisée (SectionList) : fluide même avec des centaines de lignes.
 */
import { journal } from '../lib/debugJournal';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { View, SectionList, RefreshControl, ScrollView } from 'react-native';
import Animated, { FadeInDown } from 'react-native-reanimated';
import { useReduceMotion } from '../lib/reduceMotion';
import { router, Stack } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Text, IconButton, Skeleton, EmptyState, ActivityRow, Pressable, Input, Card } from '../ui/kit';
import { Icon } from '../ui/icon';
import { useTheme } from '../ui/theme';
import { space, radius, SCREEN_MARGIN, fontFamily } from '../ui/tokens';
import { useWallet } from '../lib/walletStore';
import { TabHeader, HeadRound } from '../ui/TabHeader';
import { GlassPill, GlassMenu, type GlassOption } from '../ui/Glass';
import { useHistoryStore, useHistoryCache, useAnyHistoryFetched, cacheKey, type HistoryChain } from '../lib/historyStore';
import { addressForChain } from '../lib/accountAddress';
import { useContacts } from '../lib/contactsStore';
import { usePortfolioStore } from '../lib/portfolio';
import { useSpamOf, useHistoryChains } from '../lib/historySpam';
import { useT, useActivityT, useSettings, fiatSymbol } from '../lib/settingsStore';
import { csvLabels } from '../lib/csvLabels';
import { toast } from '../lib/toast';
import { shareCsvFile } from '../lib/csvFile';
import { haptic } from '../lib/haptics';
import {
  getAdapter,
  chainNameOf,
  chainMetaOf,
  chainIconUrl,
  nativeOfChain,
  transactionsToCsv,
  humanizeTx,
  groupByDay,
  formatFiat,
  type TxSummary,
  type HumanTx
} from '../src';
import { BtcAccelerate } from '../ui/BtcAccelerate';
import { useCaptureTarget, AUDIT_LIST_PROPS } from '../lib/devAudit/captureTarget';

const LANG_LOCALES: Record<string, string> = {
  en: 'en-US', fr: 'fr-FR', es: 'es-ES', pt: 'pt-BR', de: 'de-DE', it: 'it-IT', nl: 'nl-NL', pl: 'pl-PL',
  tr: 'tr-TR', ru: 'ru-RU', ar: 'ar-SA', hi: 'hi-IN', zh: 'zh-CN', ja: 'ja-JP', ko: 'ko-KR',
};

type Filter = 'all' | 'in' | 'out' | 'swap';
type Row = { tx: TxSummary; h: HumanTx };

const SPAM_TEXT = { poisoning: 'spamPoisoning', scamName: 'spamScamName', zeroValue: 'spamZeroValue', unverifiedToken: 'spamUnverified' } as const;

/** `inTab` : rendu comme ONGLET de la barre (pas de retour, place pour la barre flottante). */
export default function History({ inTab = false }: { inTab?: boolean } = {}) {
  const auditCaptureRef = useCaptureTarget<never>();
  const reduceMotion = useReduceMotion();
  const t = useT();
  const activityT = useActivityT();
  const language = useSettings((s) => s.language);
  const fiat = useSettings((s) => s.fiat);
  const locale = LANG_LOCALES[language] || 'en-US';
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const accounts = useWallet((s) => s.accounts);
  const activeChain = useWallet((s) => s.activeChain);
  const chain = getAdapter(activeChain).config;
  const contacts = useContacts((s) => s.contacts);
  const holdings = usePortfolioStore((s) => s.holdings);
  const fetchHistory = useHistoryStore((s) => s.fetchHistory);
  const [filter, setFilter] = useState<Filter>('all');
  const [menu, setMenu] = useState<'type' | 'net' | null>(null);
  const [onlyChain, setOnlyChain] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [showSpam, setShowSpam] = useState(false);
  const [refreshing, setRefreshing] = useState(false);

  // Tous les réseaux : les adresses diffèrent par famille.
  const acct = useWallet((s) => s.accounts.find((a) => a.index === s.activeAccountIndex) ?? s.accounts[0]);
  const chains = useHistoryChains();
  const addressFor = useCallback((c: HistoryChain) => addressForChain(acct, c) || undefined, [acct]);

  // Abonnement au CACHE (réactif), pas à `getCached` (fonction stable).
  const cache = useHistoryCache();
  const cached: TxSummary[] = useMemo(() => {
    const seen = new Map<string, TxSummary>();
    for (const c of chains) {
      const address = addressFor(c);
      if (!address) continue;
      for (const tx of cache[cacheKey(c.id, address)] ?? []) seen.set(`${tx.chain}:${tx.hash}`, tx);
    }
    return [...seen.values()].sort((a, b) => b.timestamp - a.timestamp);
  }, [cache, chains, addressFor]);

  const loading = useHistoryStore((s) =>
    chains.some((c) => {
      const address = addressFor(c);
      return address ? s.loading[cacheKey(c.id, address)] === true : false;
    }),
  );

  const anyFetched = useAnyHistoryFetched(chains, addressFor);
  /** Une lecture a-t-elle été TENTÉE et terminée ? Avant, rien ne permet de dire « indisponible ». */
  const [attempted, setAttempted] = useState(false);
  const hasAnyAddress = chains.some((c) => !!addressFor(c));
  const load = useCallback(
    async (force = false) => {
      await Promise.all(
        chains.map((c) => {
          const address = addressFor(c);
          return address ? fetchHistory(c.id, address, { force }).catch(() => {}) : Promise.resolve();
        }),
      );
    },
    [chains, addressFor, fetchHistory],
  );
  useEffect(() => {
    setAttempted(false);
    void load().finally(() => setAttempted(true));
  }, [load]);

  const nameOf = useCallback(
    (a: string) => {
      const l = a.toLowerCase();
      if (accounts.some((x) => x.evmAddress.toLowerCase() === l || x.solAddress?.toLowerCase() === l || x.btcAddress.toLowerCase() === l)) return t('actYou');
      return contacts.find((c) => c.address.toLowerCase() === l)?.name;
    },
    [accounts, contacts, t],
  );

  // Prix et logos du portefeuille : contre-valeur des tokens VÉRIFIÉS, icône des lignes.
  const { priceBySymbol, logoOf } = useMemo(() => {
    const prices = new Map<string, number>();
    const logos = new Map<string, string>();
    for (const h of holdings) {
      if (h.verified && h.price > 0 && !prices.has(h.symbol.toUpperCase())) prices.set(h.symbol.toUpperCase(), h.price);
      if (h.logo) logos.set(h.contract ? `${h.chainId}:${h.contract.toLowerCase()}` : `${h.chainId}:native`, h.logo);
    }
    return {
      priceBySymbol: prices,
      logoOf: (tx: TxSummary) => logos.get(tx.contract ? `${tx.chain}:${tx.contract.toLowerCase()}` : `${tx.chain}:native`),
    };
  }, [holdings]);

  const spamOf = useSpamOf(cached);
  const sym = fiatSymbol(fiat);
  const rows: Row[] = useMemo(() => {
    const ctx = {
      t: activityT,
      nativeSymbol: chain.nativeSymbol,
      nativeDecimals: chain.nativeDecimals,
      nativeOf: nativeOfChain,
      nameOf,
      spamOf,
      symbolOf: (c: string, contract: string) => holdings.find((x) => x.chainId === c && x.contract?.toLowerCase() === contract.toLowerCase())?.symbol,
      fiatOf: (symbol: string, amount: number) => {
        const p = priceBySymbol.get(symbol.toUpperCase());
        return p ? `${formatFiat(amount * p)} ${sym}` : undefined;
      },
    };
    return cached.map((tx) => ({ tx, h: humanizeTx(tx, ctx) }));
  }, [cached, activityT, chain.nativeSymbol, chain.nativeDecimals, nameOf, spamOf, priceBySymbol, sym, holdings]);

  const spamRows = rows.filter((r) => r.h.spam);
  const poisoned = spamRows.some((r) => r.h.spamReason === 'poisoning');

  // Réseaux réellement présents (hors spam) : pas de filtre qui mène au vide.
  const presentChains = useMemo(() => {
    const seen = new Set(rows.filter((r) => !r.h.spam).map((r) => r.tx.chain));
    return chains.filter((c) => seen.has(c.id));
  }, [rows, chains]);

  const q = query.trim().toLowerCase();
  const matches = useCallback((r: Row) => {
    if (!q) return true;
    const hay = [r.h.label, r.h.title, r.h.subtitle, r.tx.asset, r.tx.hash, r.tx.from, r.tx.to, chainNameOf(r.tx.chain), ...(r.tx.legs ?? []).map((l) => l.asset)]
      .filter(Boolean)
      .join(' ')
      .toLowerCase();
    return hay.includes(q);
  }, [q]);
  const visible = useMemo(
    () =>
      rows.filter((r) => {
        if (r.h.spam) return false;
        if (onlyChain && r.tx.chain !== onlyChain) return false;
        if (filter === 'in' && r.tx.direction !== 'in') return false;
        if (filter === 'out' && r.tx.direction !== 'out') return false;
        if (filter === 'swap' && (r.tx.type ?? '').toUpperCase() !== 'SWAP') return false;
        return matches(r);
      }),
    [rows, onlyChain, filter, matches],
  );
  const sections = useMemo(
    () =>
      groupByDay(visible.map((r) => ({ ...r, timestamp: r.tx.timestamp })), Date.now(), locale, { today: t('txToday'), yesterday: t('txYesterday') }).map((g) => ({
        title: g.label,
        data: g.items,
      })),
    [visible, locale, t],
  );
  const hiddenShown = showSpam ? spamRows.filter((r) => (!onlyChain || r.tx.chain === onlyChain) && matches(r)) : [];

  const exportCsv = async () => {
    const clean = rows.filter((r) => !r.h.spam).map((r) => r.tx);
    if (clean.length === 0) return;
    const csv = transactionsToCsv(clean, {
      chainName: chain.name,
      nativeSymbol: chain.nativeSymbol,
      nativeDecimals: chain.nativeDecimals,
      explorerUrl: chain.explorerUrl,
      chainOf: chainMetaOf,
      labels: csvLabels(t),
    });
    try {
      // Vrai fichier .csv (tableurs, « Enregistrer dans Fichiers »), plus un bloc de texte.
      await shareCsvFile(csv, 'kalyx-history.csv');
    } catch {
      toast.error(t('exportFailed'));
    }
  };

  const open = (tx: TxSummary) => router.push({ pathname: '/tracking', params: { hash: tx.hash, chainId: tx.chain } });
  const time = (tx: TxSummary) => new Date(tx.timestamp * 1000).toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' });
  const renderRow = (r: Row, _last: boolean) => (
    <View>
      <ActivityRow
        h={r.h}
        time={time(r.tx)}
        network={onlyChain ? undefined : chainNameOf(r.tx.chain)}
        networkIcon={onlyChain ? undefined : chainIconUrl(r.tx.chain)}
        tokenLogo={logoOf(r.tx)}
        tokenSeed={r.tx.contract}
        chainId={r.tx.chain}
        pendingLabel={t('txPending')}
        spamText={r.h.spamReason ? t(SPAM_TEXT[r.h.spamReason]) : undefined}
        onPress={() => open(r.tx)}
      />
    </View>
  );

  // Nombre d'opérations par type (réseau choisi, hors spam).
  const counts = useMemo(() => {
    const base = rows.filter((r) => !r.h.spam && (!onlyChain || r.tx.chain === onlyChain));
    return {
      all: base.length,
      in: base.filter((r) => r.tx.direction === 'in').length,
      out: base.filter((r) => r.tx.direction === 'out').length,
      swap: base.filter((r) => (r.tx.type ?? '').toUpperCase() === 'SWAP').length,
    } as Record<Filter, number>;
  }, [rows, onlyChain]);
  const typeOptions: GlassOption<Filter>[] = [
    { key: 'all', label: t('filterAll'), icon: 'history' },
    { key: 'in', label: t('filterReceived'), icon: 'receive' },
    { key: 'out', label: t('filterSent'), icon: 'send' },
    { key: 'swap', label: t('filterSwaps'), icon: 'swapVertical' },
  ];
  const header = (
    <View style={{ gap: space[3], paddingBottom: space[2] }}>
      <BtcAccelerate />
      {poisoned ? (
        <Card style={{ borderColor: colors.danger, gap: space[1] }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: space[2] }}>
            <Icon name="alert" size={18} color={colors.danger} />
            <Text variant="body" tone="danger" style={{ flex: 1 }}>{t('histPoisonTitle')}</Text>
          </View>
          <Text variant="caption" tone="secondary">{t('histPoisonBody')}</Text>
        </Card>
      ) : null}
      <Input icon="search" value={query} onChangeText={setQuery} placeholder={t('histSearch')} autoCapitalize="none" autoCorrect={false} right={query ? <IconButton icon="close" label={t('actionCancel')} tone="ghost" onPress={() => setQuery('')} /> : undefined} />
      {/* Filtres en pastilles liquid glass, comme au Marché : type d'opération, puis réseau. */}
      {/* Filtres en pastilles liquid glass, comme au Marché : type d'opération (tiroir), puis réseau. */}
      <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ flexGrow: 0, marginHorizontal: -SCREEN_MARGIN }} contentContainerStyle={{ gap: 10, paddingHorizontal: SCREEN_MARGIN, paddingVertical: 4 }}>
        <GlassPill icon="history" active={filter !== 'all'} label={typeOptions.find((o) => o.key === filter)?.label ?? ''} onPress={() => setMenu('type')} />
        {presentChains.length > 1 ? (
          <GlassPill icon="networks" active={onlyChain !== null} label={onlyChain ? chainNameOf(onlyChain) ?? onlyChain : t('filterAllNetworks')} onPress={() => setMenu('net')} />
        ) : null}
      </ScrollView>
      <GlassMenu visible={menu === 'type'} title={t('activity')} options={typeOptions.map((o) => ({ ...o, hint: String(counts[o.key]) }))} value={filter} onSelect={(k) => { haptic.selection(); setFilter(k); }} onClose={() => setMenu(null)} />
      <GlassMenu
        visible={menu === 'net'}
        title={t('network')}
        options={[{ key: 'all', label: t('filterAllNetworks'), icon: 'networks' as const }, ...presentChains.map((c) => ({ key: c.id, label: c.name, logo: chainIconUrl(c.id) ?? undefined }))]}
        value={onlyChain ?? 'all'}
        onSelect={(k) => setOnlyChain(k === 'all' ? null : k)}
        onClose={() => setMenu(null)}
      />
    </View>
  );

  const unfiltered = filter === 'all' && onlyChain === null && !q;
  const empty =
    (loading || (!attempted && hasAnyAddress)) && cached.length === 0 ? (
      <Card padded={false}>
        {[0, 1, 2, 3, 4].map((i) => (
          <View key={i} style={{ height: 64, paddingHorizontal: space[4], flexDirection: 'row', alignItems: 'center', gap: space[3] }}>
            <Skeleton width={40} height={40} round />
            <View style={{ flex: 1, gap: space[2] }}><Skeleton width="45%" /><Skeleton width="30%" height={12} /></View>
          </View>
        ))}
      </Card>
    ) : unfiltered && cached.length === 0 && !anyFetched && attempted && hasAnyAddress ? (
      // Aucun réseau n'a répondu : on ne prétend pas « aucune activité » (même règle que l'accueil).
      <View style={{ flex: 1, justifyContent: 'center' }}>
        <EmptyState icon="warning" title={t('activityUnavailableTitle')} body={t('activityUnavailableBody')} actionLabel={t('retry')} onAction={() => void load(true)} />
      </View>
    ) : (
      <View style={{ flex: 1, justifyContent: 'center' }}>
        <EmptyState
          icon="history"
          title={unfiltered ? t('noActivityYet') : t('nothingForFilter')}
          body={unfiltered ? t('noActivityBody') : undefined}
          actionLabel={unfiltered ? t('receive') : undefined}
          onAction={unfiltered ? () => router.push('/receive') : undefined}
        />
      </View>
    );

  const footer = (
    <View style={{ gap: space[3], paddingTop: space[4] }}>
      {spamRows.length > 0 ? (
        <Pressable onPress={() => { haptic.selection(); setShowSpam((v) => !v); }} style={{ alignSelf: 'center', flexDirection: 'row', alignItems: 'center', gap: space[2], paddingVertical: space[2], paddingHorizontal: space[4], borderRadius: radius.round, backgroundColor: colors.surface2 }}>
          <Icon name={showSpam ? 'eyeOff' : 'eye'} size={14} tone="muted" />
          <Text variant="caption" tone="secondary">{showSpam ? t('histHiddenHide') : t('histHiddenShow').replace('{count}', String(spamRows.length))}</Text>
        </Pressable>
      ) : null}
      {showSpam && hiddenShown.length > 0 ? (
        <>
          <Text variant="micro" tone="tertiary" style={{ textAlign: 'center' }}>{t('histHiddenNote')}</Text>
          <Card padded={false}>{hiddenShown.map((r, i) => <React.Fragment key={`${r.tx.chain}:${r.tx.hash}`}>{renderRow(r, i === hiddenShown.length - 1)}</React.Fragment>)}</Card>
        </>
      ) : null}
    </View>
  );

  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }}>
      <Stack.Screen options={{ headerShown: false }} />
      <View style={{ paddingTop: insets.top + 6, paddingHorizontal: 16, paddingBottom: 6 }}>
        <TabHeader title={t('activity')} back={!inTab} subtitle={onlyChain ? (chainNameOf(onlyChain) ?? onlyChain) : undefined} right={<HeadRound icon="share" label={t('exportCsv')} onPress={exportCsv} disabled={cached.length === 0} />} />
      </View>

      <SectionList ref={auditCaptureRef}
        {...AUDIT_LIST_PROPS}
        sections={sections}
        keyExtractor={(r) => `${r.tx.chain}:${r.tx.hash}`}
        renderItem={({ item, index, section }) => {
          const first = index === 0;
          const last = index === section.data.length - 1;
          // Les 10 premières lignes apparaissent en cascade (30 ms d'écart) ; les suivantes, sans effet.
          const si = sections.indexOf(section);
          const n = sections.slice(0, Math.max(0, si)).reduce((a, x) => a + x.data.length, 0) + index;
          return (
            <Animated.View entering={reduceMotion || n >= 10 ? undefined : FadeInDown.duration(220).delay(n * 30)} style={{ paddingHorizontal: 6, paddingTop: first ? 6 : 0, paddingBottom: last ? 6 : 0, backgroundColor: colors.surface1, borderTopLeftRadius: first ? 24 : 0, borderTopRightRadius: first ? 24 : 0, borderBottomLeftRadius: last ? 24 : 0, borderBottomRightRadius: last ? 24 : 0, overflow: 'hidden', borderColor: colors.border, borderLeftWidth: 1, borderRightWidth: 1, borderTopWidth: first ? 1 : 0, borderBottomWidth: last ? 1 : 0 }}>
              {renderRow(item, last)}
            </Animated.View>
          );
        }}
        renderSectionHeader={({ section }) => (
          <View style={{ paddingTop: space[4], paddingBottom: space[2] }}>
            <Text style={{ fontSize: 15, fontFamily: fontFamily.bold, color: colors.textSecondary }}>{section.title}</Text>
          </View>
        )}
        // Titres de jour non collants : un titre collant exige un fond plein, qui coupait les dunes.
        stickySectionHeadersEnabled={false}
        ListHeaderComponent={header}
        ListEmptyComponent={empty}
        ListFooterComponent={footer}
        contentContainerStyle={{ flexGrow: 1, paddingHorizontal: SCREEN_MARGIN, paddingBottom: insets.bottom + (inTab ? 120 : space[6]) }}
        initialNumToRender={14}
        /*
         * STABILITÉ EN BAS DE LISTE (Android). Le retrait des lignes hors écran
         * (`removeClippedSubviews`, actif par défaut sur Android) combiné aux
         * en-têtes de date collants et à une fenêtre courte faisait remesurer
         * les lignes en boucle : l'écran montait et descendait tout seul en bas
         * de « Envoyés ». Quelques centaines de lignes tiennent sans ces économies.
         */
        removeClippedSubviews={false}
        windowSize={21}
        maxToRenderPerBatch={20}
        // Journal : si la hauteur du contenu oscille, la cause est là.
        onContentSizeChange={(_w, h) => journal('state', `historique : hauteur du contenu ${Math.round(h)} (filtre ${filter})`)}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={async () => {
              haptic.light();
              setRefreshing(true);
              await load(true);
              setRefreshing(false);
            }}
            tintColor={colors.textSecondary}
            colors={[colors.textSecondary]}
          />
        }
      />
    </View>
  );
}
