/**
 * Écran Earn — staking liquide + prêt (Aave v3), depuis Kalyx.
 *
 * Données : `useEarn` (store partagé) → catalogue vérifié, APY réels, soldes,
 * positions, prix. Actions : `EarnSheet` (devis → confirmation → exécution).
 */
import { withWatchOnlyGate } from '../../ui/WatchOnlyGate';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { RefreshControl, StyleSheet, Text, View } from 'react-native';
import { Stack, router, useFocusEffect } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ScrollView } from 'react-native';
import { CountUp } from '../../ui/CountUp';
import { FadeInUp } from '../../ui/FadeInUp';
import { Icon } from '../../ui/icon';
import { EarnSheet } from '../../ui/EarnSheet';
import { TonStakingSheet } from '../../ui/TonStakingSheet';
import { loadStaking, type StakingInfo } from '../../lib/ton/staking';
import { Pressable as KPressable, IconButton, Button, Card, RemoteIcon, SkeletonRow } from '../../ui/kit';
import { Pills, Rise, ScreenDunes } from '../../ui/nova';
import { fonts, radii, space, spacing, useTheme, fontSize } from '../../ui/theme';
import { useWallet } from '../../lib/walletStore';
import { useSettings, useT, fiatSymbol } from '../../lib/settingsStore';
import { useEarn, selectPositions, sumPositions, priceOf, type EarnAccount, type EarnPositionView } from '../../lib/earn';
import { EARN_CATALOG, getAdapter, chainIconUrl, formatTokenAmount, formatAmount, formatFiat, formatPercent, type EarnProtocol, type EarnAction } from '../../src';
import { useShallow } from 'zustand/react/shallow';
import { useCaptureTarget } from '../../lib/devAudit/captureTarget';

type Filter = 'mine' | 'all' | 'staking' | 'lending';

const money = formatFiat;

function ApyBadge({ apy, size = 'md' }: { apy: number | null; size?: 'md' | 'lg' }) {
  const { colors } = useTheme();
  const t = useT();
  if (apy === null) return <Text style={{ color: colors.textTertiary, fontFamily: fonts.medium, fontSize: fontSize.xs }}>{t('earnApyUnavailable')}</Text>;
  return (
    <View style={{ backgroundColor: 'rgba(74,155,114,0.14)', paddingHorizontal: size === 'lg' ? 12 : 8, paddingVertical: size === 'lg' ? 6 : 3, borderRadius: radii.full }}>
      <Text style={{ color: colors.up, fontFamily: fonts.bold, fontSize: size === 'lg' ? 16 : 13, fontVariant: ['tabular-nums'] }}>{formatPercent(apy)}</Text>
    </View>
  );
}

function ChainTag({ chainId }: { chainId: string }) {
  const { colors } = useTheme();
  const cfg = getAdapter(chainId).config;
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}>
      <RemoteIcon uri={chainIconUrl(chainId)} label={cfg.name} size={14} />
      <Text style={{ color: colors.textSecondary, fontSize: fontSize.sm, fontFamily: fonts.regular }}>{cfg.name}</Text>
    </View>
  );
}

function EarnScreenInner() {
  const auditCaptureRef = useCaptureTarget<never>();
  const { colors, typography, tints } = useTheme();
  const t = useT();
  const insets = useSafeAreaInsets();
  const fiat = useSettings((s) => s.fiat);
  const wallet = useWallet(useShallow((s) => ({ accounts: s.accounts, activeAccountIndex: s.activeAccountIndex })));
  const earn = useEarn(useShallow((s) => ({ apys: s.apys, balances: s.balances, error: s.error, failed: s.failed, loadedFor: s.loadedFor, loading: s.loading, positions: s.positions, prices: s.prices, refreshBalances: s.refreshBalances })));

  const acct = useMemo<EarnAccount | null>(() => {
    const a = wallet.accounts.find((x) => x.index === wallet.activeAccountIndex) ?? wallet.accounts[0];
    return a ? { evmAddress: a.evmAddress, solAddress: a.solAddress } : null;
  }, [wallet.accounts, wallet.activeAccountIndex]);

  // À chaque visite de l'onglet (il reste monté) : le magasin juge de la fraîcheur.
  useFocusEffect(
    useCallback(() => {
      if (acct) void useEarn.getState().refresh(acct, fiat);
    }, [acct, fiat]),
  );

  const [refreshing, setRefreshing] = useState(false);
  const onRefresh = useCallback(async () => {
    if (!acct) return;
    setRefreshing(true);
    try {
      await useEarn.getState().refresh(acct, fiat, { force: true });
    } finally {
      setRefreshing(false);
    }
  }, [acct, fiat]);

  const positions = useMemo(
    () => selectPositions({ positions: earn.positions, prices: earn.prices, apys: earn.apys }),
    [earn.positions, earn.prices, earn.apys],
  );
  const { total: totalFiat, yearly: yearlyFiat } = sumPositions(positions);

  // Protocoles utilisables par ce compte (pas de Solana pour un wallet clé privée).
  const catalog = useMemo(() => EARN_CATALOG.filter((p) => p.chainId !== 'solana' || !!acct?.solAddress), [acct?.solAddress]);
  const eligible = useMemo(() => catalog.filter((p) => (earn.balances.underlying[p.id] ?? 0n) > 0n), [catalog, earn.balances]);

  const [filter, setFilter] = useState<Filter | null>(null);
  const effectiveFilter: Filter = filter ?? (earn.loadedFor && eligible.length > 0 ? 'mine' : 'all');
  const listed = useMemo(() => {
    const base = effectiveFilter === 'mine' ? eligible : effectiveFilter === 'all' ? catalog : catalog.filter((p) => p.kind === effectiveFilter);
    // Tri : APY décroissant, APY inconnu en dernier.
    return [...base].sort((a, b) => (earn.apys[b.id] ?? -1) - (earn.apys[a.id] ?? -1));
  }, [effectiveFilter, eligible, catalog, earn.apys]);

  // Feuille d'action
  const [sheet, setSheet] = useState<{ protocol: EarnProtocol; action: EarnAction } | null>(null);
  const open = (protocol: EarnProtocol, action: EarnAction) => setSheet({ protocol, action });
  const onSuccess = () => {
    if (acct) earn.refreshBalances(acct);
  };

  const initialLoading = earn.loading && !earn.loadedFor;
  /*
   * TOTAL INCONNU : des réseaux n'ont pas répondu et aucune position n'est
   * connue. Afficher « 0,00 » affirmerait qu'il n'y a rien — on montre « — ».
   */
  const totalUnknown = !earn.loading && earn.failed.length > 0 && positions.length === 0;

  const filters: { key: Filter; label: string }[] = [
    { key: 'mine', label: t('earnFilterMine') },
    { key: 'all', label: t('earnFilterAll') },
    { key: 'staking', label: t('earnFilterStaking') },
    { key: 'lending', label: t('earnFilterLending') },
  ];

  return (
    <>
      <View style={{ flex: 1, backgroundColor: colors.bg, justifyContent: 'flex-start' }}>
      <Stack.Screen options={{ headerShown: false }} />
      <ScreenDunes />
      <ScrollView ref={auditCaptureRef}
        style={{ flex: 1, width: '100%' }}
        contentContainerStyle={{ flexGrow: 1, paddingTop: insets.top + 12, paddingHorizontal: 20, paddingBottom: insets.bottom + 120, gap: spacing(2.5) }}
        // Spinner décalé de la zone sûre : sans cela il naissait sous la Dynamic Island.
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} progressViewOffset={insets.top} tintColor={colors.textSecondary} colors={[colors.textSecondary]} />}
        showsVerticalScrollIndicator={false}
      >
        {/* En-tête */}
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing(1.5), minHeight: 48 }}>
          {/* Hors de la barre d'onglets : on y arrive par la tuile « Gagner », on en repart par ici. */}
          <IconButton icon="back" label={t('back')} tone="glass" onPress={() => (router.canGoBack() ? router.back() : router.navigate('/home'))} />
          <View style={{ flex: 1 }}>
            <Text style={typography.title}>{t('earnTitle')}</Text>
          </View>
          <KPressable onPress={onRefresh} hitSlop={12} disabled={earn.loading} accessibilityLabel={t('refresh')}>
            <Icon name="refresh" size={22} color={earn.loading ? colors.textTertiary : colors.textSecondary} />
          </KPressable>
        </View>
        <Text style={[typography.muted, { marginTop: -spacing(1.5) }]}>{t('earnSubtitle')}</Text>

        {/*
          Le total, dans une carte à la teinte de « Gagner » (sable), comme la
          tuile de l'accueil qui mène ici : on reconnaît l'endroit.
        */}
        {/*
          Fond OPAQUE sous la teinte : en thème sombre, la teinte « Gagner » est
          translucide et laissait passer les dunes du paysage, ce qui rendait
          « Rendement annuel estimé » illisible.
        */}
        <Rise style={{ padding: spacing(2.5), gap: 4, borderRadius: radii.xl, backgroundColor: colors.surface1, overflow: 'hidden', borderWidth: 1, borderColor: colors.border }}>
          <View pointerEvents="none" style={[StyleSheet.absoluteFill, { backgroundColor: tints.earn.bg }]} />
          <View pointerEvents="none" style={{ position: 'absolute', right: spacing(2.5), top: spacing(2.5), width: 44, height: 44, borderRadius: radii.full, backgroundColor: colors.surface1, alignItems: 'center', justifyContent: 'center' }}>
            <Icon name="staking" size={22} color={tints.earn.ink} />
          </View>
          <Text style={[typography.muted, { fontSize: fontSize.sm, fontFamily: fonts.semibold }]}>{t('earnTotal')}</Text>
          {initialLoading ? (
            <Text style={typography.hero}>…</Text>
          ) : totalUnknown ? (
            <Text style={typography.hero}>—</Text>
          ) : (
            <CountUp value={totalFiat} format={(v) => `${money(v)} ${fiatSymbol(fiat)}`} style={typography.hero} />
          )}
          <Text style={{ color: colors.up, fontFamily: fonts.semibold, fontVariant: ['tabular-nums'], fontSize: fontSize.md }}>
            {initialLoading ? '…' : totalUnknown ? '—' : `+${money(yearlyFiat)} ${fiatSymbol(fiat)}`} <Text style={{ color: colors.textSecondary, fontFamily: fonts.regular }}>· {t('earnYearly')}</Text>
          </Text>
        </Rise>

        {/* Échec de chargement : le DIRE, au lieu de listes vides qui feraient croire à zéro position. */}
        {earn.error && !earn.loading ? (
          <Card variant="glass">
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing(1.5) }}>
              <Icon name="alert" size={20} color={colors.warning} />
              <Text style={[typography.muted, { flex: 1 }]}>{t('earnLoadFailed')}</Text>
            </View>
            <View style={{ height: spacing(1.5) }} />
            <Button label={t('retry')} variant="outline" onPress={onRefresh} />
          </Card>
        ) : null}

        {/* Lecture INCOMPLÈTE : dite, avec les réseaux concernés (leurs valeurs affichées sont les dernières connues). */}
        {!earn.error && !earn.loading && earn.failed.length > 0 ? (
          <Card variant="glass">
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing(1.5) }}>
              <Icon name="alert" size={20} color={colors.warning} />
              <Text style={[typography.muted, { flex: 1 }]}>
                {t('earnPartial').replace('{networks}', [...new Set(earn.failed.map((id) => EARN_CATALOG.find((p) => p.id === id)?.chainId).filter((c): c is string => !!c))].map((c) => getAdapter(c).config.name).join(', '))}
              </Text>
            </View>
            <View style={{ height: spacing(1.5) }} />
            <Button label={t('retry')} variant="outline" onPress={onRefresh} />
          </Card>
        ) : null}

        {/* Mes positions */}
        {initialLoading ? (
          <Card variant="glass">{[0, 1].map((i) => <SkeletonRow key={i} divider={i > 0} />)}</Card>
        ) : positions.length > 0 ? (
          <View style={{ gap: spacing(1.5) }}>
            <Text style={typography.section}>{t('earnPositions')}</Text>
            {positions.map((pv, i) => (
              <FadeInUp key={pv.protocol.id} delay={i * 50}>
                <PositionCard pv={pv} fiat={fiat} onDeposit={() => open(pv.protocol, 'deposit')} onWithdraw={() => open(pv.protocol, 'withdraw')} />
              </FadeInUp>
            ))}
          </View>
        ) : null}

        {/* Staking TON natif (Tonstakers) : à part, il ne passe pas par le catalogue EVM. */}
        <TonStakingCard />

        {/* Opportunités */}
        <View style={{ gap: spacing(1.5) }}>
          <Text style={typography.section}>{t('earnOpportunities')}</Text>
          <ScrollView horizontal showsHorizontalScrollIndicator={false}>
            <Pills<Filter> items={filters} value={effectiveFilter} onChange={(val) => setFilter(val)} />
          </ScrollView>

          {initialLoading ? (
            <Card variant="glass">{[0, 1, 2].map((i) => <SkeletonRow key={i} divider={i > 0} />)}</Card>
          ) : listed.length === 0 ? (
            <Card variant="glass">
              <View style={{ alignItems: 'center', paddingVertical: spacing(2), gap: spacing(1.5) }}>
                <Icon name="staking" size={32} color={colors.textSecondary} />
                <Text style={[typography.muted, { textAlign: 'center' }]}>{t('earnNoEligible')}</Text>
                <Button label={t('earnNoEligibleCta')} variant="outline" onPress={() => setFilter('all')} />
              </View>
            </Card>
          ) : (
            listed.map((p, i) => (
              <FadeInUp key={p.id} delay={Math.min(i, 8) * 45}>
                <OpportunityCard
                  p={p}
                  apy={earn.apys[p.id] ?? null}
                  available={earn.balances.underlying[p.id] ?? 0n}
                  price={priceOf(earn.prices, p.underlying.coingeckoId)}
                  fiat={fiat}
                  onPress={() => open(p, 'deposit')}
                />
              </FadeInUp>
            ))
          )}
        </View>
      </ScrollView>
      </View>

      <EarnSheet visible={!!sheet} protocol={sheet?.protocol ?? null} action={sheet?.action ?? 'deposit'} onClose={() => setSheet(null)} onSuccess={onSuccess} />
    </>
  );
}

function PositionCard({ pv, fiat, onDeposit, onWithdraw }: { pv: EarnPositionView; fiat: string; onDeposit: () => void; onWithdraw: () => void }) {
  const { colors, typography } = useTheme();
  const t = useT();
  const p = pv.protocol;
  const isStaking = p.kind === 'staking';
  // Les clés existent dans les 15 langues : les replis codés en dur étaient du
  // code mort qui n'aurait servi qu'à afficher du français à tout le monde.
  const withdrawLabel = isStaking ? t('earnUnstake') : t('earnWithdraw');
  const depositLabel = isStaking ? t('earnStake') : t('earnDeposit');

  return (
    <Card variant="glass">
      {/* Rangée 1 : identité (nom complet, jamais tronqué à 4 lettres) */}
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing(1.5) }}>
        <RemoteIcon uri={p.logo} label={p.name} size={42} />
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text style={typography.bodyStrong} numberOfLines={1} ellipsizeMode="tail">{p.name} · {p.receipt.symbol}</Text>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 2 }}>
            <ChainTag chainId={p.chainId} />
            <Text style={{ color: colors.textTertiary }}>·</Text>
            <Text style={typography.muted}>{isStaking ? t('earnStakingKind') : t('earnLendingKind')}</Text>
          </View>
        </View>
      </View>

      {/* Rangée 2 : solde et contre-valeur */}
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline', marginTop: spacing(1.5) }}>
        <Text style={[typography.bodyStrong, { fontVariant: ['tabular-nums'], flexShrink: 1 }]} numberOfLines={1}>
          {formatTokenAmount(pv.balance, p.receipt.decimals)} {p.receipt.symbol}
        </Text>
        <Text style={[typography.muted, { fontVariant: ['tabular-nums'] }]}>{pv.fiat > 0 ? `${money(pv.fiat)} ${fiatSymbol(fiat)}` : '—'}</Text>
      </View>
      {/*
        Rendement annuel SOUS la valeur, où il a la place. Coincé entre la
        pastille d'APY et les deux boutons, il était réduit à un « … » orphelin.
      */}
      {pv.yearlyFiat > 0 ? (
        <Text style={[typography.muted, { fontSize: fontSize.sm, textAlign: 'right', marginTop: 2, color: colors.up }]} numberOfLines={1}>
          {pv.yearlyFiat >= 0.01 ? `+${money(pv.yearlyFiat)} ${fiatSymbol(fiat)} ${t('earnPerYear')}` : t('earnUnderCentYear').replace('{sym}', fiatSymbol(fiat))}
        </Text>
      ) : null}

      <View style={{ height: 1, backgroundColor: colors.border, marginVertical: spacing(1.5) }} />

      {/* Rangée 3 : infos à gauche (peuvent rétrécir), actions à droite (jamais recouvertes) */}
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: spacing(1) }}>
        <View style={{ flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: spacing(1), justifyContent: 'flex-start' }}>
          <ApyBadge apy={pv.apy} />
        </View>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flexShrink: 0 }}>
          <KPressable
            onPress={onWithdraw}
            accessibilityRole="button"
            accessibilityLabel={withdrawLabel}
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              justifyContent: 'center',
              gap: 4,
              minWidth: 78,
              height: 34,
              paddingHorizontal: 12,
              borderRadius: radii.full,
              backgroundColor: colors.surface2,
              borderWidth: 1,
              borderColor: colors.border,
            }}
          >
            <Icon name="send" size={13} color={colors.text} />
            <Text style={{ color: colors.text, fontFamily: fonts.semibold, fontSize: fontSize.sm }}>
              {withdrawLabel}
            </Text>
          </KPressable>

          <KPressable
            onPress={onDeposit}
            accessibilityRole="button"
            accessibilityLabel={depositLabel}
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              justifyContent: 'center',
              gap: 4,
              minWidth: 78,
              height: 34,
              paddingHorizontal: 14,
              borderRadius: radii.full,
              backgroundColor: colors.primary,
            }}
          >
            <Icon name="add" size={13} color={colors.onPrimary} />
            <Text style={{ color: colors.onPrimary, fontFamily: fonts.bold, fontSize: fontSize.sm }}>
              {depositLabel}
            </Text>
          </KPressable>
        </View>
      </View>
    </Card>
  );
}

function OpportunityCard({ p, apy, available, price, fiat, onPress }: { p: EarnProtocol; apy: number | null; available: bigint; price: number; fiat: string; onPress: () => void }) {
  const { colors, typography } = useTheme();
  const t = useT();
  const availStr = formatTokenAmount(available, p.underlying.decimals);
  const availNum = Number(formatAmount(available, p.underlying.decimals));
  const has = available > 0n;
  return (
    <KPressable onPress={onPress}>
      <Card variant="glass">
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing(1.5) }}>
          <RemoteIcon uri={p.logo} label={p.name} size={42} />
          <View style={{ flex: 1, minWidth: 0 }}>
            {/* Nom puis conversion sur deux lignes nettes : « Rocket Pool · ETH → rETH » se coupait au milieu. */}
            <Text style={typography.bodyStrong} numberOfLines={1}>{p.name}</Text>
            {/* La nature (staking / prêt) est déjà dite par le filtre et par le bouton (« Staker », « Prêter ») : ici, ce qu'on donne et reçoit. */}
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: space[1] }} accessible accessibilityLabel={`${p.underlying.symbol}, ${p.receipt.symbol}`}>
              <Text style={typography.muted} numberOfLines={1}>{p.underlying.symbol}</Text>
              <Icon name="forward" size={12} tone="muted" />
              <Text style={[typography.muted, { flexShrink: 1 }]} numberOfLines={1}>{p.receipt.symbol}</Text>
            </View>
            <View style={{ marginTop: 2 }}>
              <ChainTag chainId={p.chainId} />
            </View>
          </View>
          <ApyBadge apy={apy} size="lg" />
        </View>
        <View style={{ height: 1, backgroundColor: colors.border, marginVertical: spacing(1.5) }} />
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: space[2] }}>
          {/* Le texte se réduit (…) ; le bouton garde toujours sa largeur, il n'est plus poussé hors de la carte. */}
          <Text style={[typography.muted, { flex: 1, flexShrink: 1 }]} numberOfLines={1}>
            {t('earnAvailable')} :{' '}
            <Text style={{ color: has ? colors.text : colors.textTertiary, fontFamily: fonts.semibold }}>
              {availStr} {p.underlying.symbol}
            </Text>
            {has && price > 0 ? <Text style={{ color: colors.textTertiary }}> (≈ {money(availNum * price)} {fiatSymbol(fiat)})</Text> : null}
          </Text>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4, flexShrink: 0 }}>
            <Text style={{ color: colors.primary, fontFamily: fonts.semibold, fontSize: fontSize.md }} numberOfLines={1}>{p.kind === 'staking' ? t('earnStake') : t('earnDeposit')}</Text>
            <Icon name="chevron" size={16} color={colors.primary} />
          </View>
        </View>
      </Card>
    </KPressable>
  );
}

/** Carte Tonstakers : APY en direct, tsTON détenus et leur valeur, Staker / Retirer. */
function TonStakingCard() {
  const t = useT();
  const { colors, typography } = useTheme();
  /*
   * Clé TON du compte ACTIF, cherché par son index HD (pas par sa position dans
   * la liste). Elle sert de dépendance : changer de portefeuille TON recharge
   * la carte — sinon tsTON et l'adresse d'envoi restaient ceux du précédent.
   */
  const tonKey = useWallet((s) => s.accounts.find((a) => a.index === s.activeAccountIndex)?.tonPublicKey ?? '');
  const walletId = useWallet((s) => s.activeWalletId);
  const hasTon = !!tonKey;
  const [info, setInfo] = useState<StakingInfo | null>(null);
  const [action, setAction] = useState<'stake' | 'unstake' | null>(null);
  /** Relecture demandée après un staking : passe par l'effet (annulable), sans vider la carte. */
  const [reloadNonce, setReloadNonce] = useState(0);
  const lastAccount = useRef('');
  useEffect(() => {
    const accountId = `${walletId}:${tonKey}`;
    // Compte changé : la carte du précédent disparaît. Simple relecture : elle reste affichée.
    if (lastAccount.current !== accountId) {
      lastAccount.current = accountId;
      setInfo(null);
    }
    if (!hasTon) return;
    let alive = true;
    loadStaking().then((v) => alive && setInfo(v)).catch(() => alive && setInfo(null));
    return () => {
      alive = false;
    };
  }, [hasTon, tonKey, walletId, reloadNonce]);
  if (!hasTon || !info) return null;
  const tsTon = info.tsTon?.raw ?? 0n;
  const inTon = info.tsTonInTon ? Number(formatAmount(tsTon, 9)) * info.tsTonInTon : null;
  return (
    <Card variant="glass">
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing(1.5) }}>
        <RemoteIcon uri={chainIconUrl(info.chainId)} label="TON" size={40} />
        <View style={{ flex: 1 }}>
          <Text style={typography.bodyStrong}>{t('stkTitle')}</Text>
          <Text style={typography.muted}>{t('stkSub')}</Text>
        </View>
        <View style={{ alignItems: 'flex-end' }}>
          <Text style={{ color: colors.up, fontFamily: fonts.bold, fontVariant: ['tabular-nums'] }}>{formatPercent(info.pool.apy)}</Text>
          <Text style={typography.muted}>{t('stkApy')}</Text>
        </View>
      </View>
      {tsTon > 0n ? (
        <Text style={[typography.muted, { marginTop: spacing(1) }]}>
          {t('stkYours')} · {formatTokenAmount(tsTon, 9)} tsTON{inTon != null ? ` ≈ ${inTon.toFixed(4)} TON` : ''}
        </Text>
      ) : null}
      <View style={{ flexDirection: 'row', gap: spacing(1), marginTop: spacing(1.5) }}>
        <View style={{ flex: 1 }}><Button label={t('stkStake')} onPress={() => setAction('stake')} /></View>
        {tsTon > 0n ? <View style={{ flex: 1 }}><Button label={t('stkUnstake')} variant="outline" onPress={() => setAction('unstake')} /></View> : null}
      </View>
      {action ? <TonStakingSheet info={info} action={action} onClose={() => setAction(null)} onDone={() => { setAction(null); setReloadNonce((n) => n + 1); }} /> : null}
    </Card>
  );
}

// Lecture seule : rien à signer ici (ui/WatchOnlyGate).
export default withWatchOnlyGate(EarnScreenInner, { header: false });
