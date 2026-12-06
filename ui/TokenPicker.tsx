import { Pressable as KPressable } from './kit';
import { SafeModal } from './kit/SafeModal';
import { useT } from "../lib/settingsStore";
import { useState, useMemo, useEffect } from 'react';
import { View, Text, TextInput, FlatList, ActivityIndicator } from 'react-native';
import { fonts, radii, spacing, useTheme, fontSize } from './theme';
import { haptic } from '../lib/haptics';
import { Icon } from './icon';
import { TokenIcon } from './kit/TokenIcon';
import { getAdapter, getAdapterV2, listChains } from '../src';
import { useTokenStore, type Tok } from '../lib/tokenStore';
import { useWallet } from '../lib/walletStore';
import { addressForChain } from '../lib/accountAddress';
import { formatTokenAmount, sortMarkets, type MarketCoin } from '../src';
import { useSettings } from '../lib/settingsStore';
import { loadMarkets } from './MarketPanel';
import { KeyboardAvoid } from './KeyboardAvoid';

/** Onglets du sélecteur : mes jetons (soldes > 0), tendances (hausses du jour), top 100 (capitalisation). */
type PickerTab = 'all' | 'mine' | 'trending' | 'top';

interface TokenPickerProps {
  visible: boolean;
  onClose: () => void;
  onSelect: (token: Tok, chainId: string) => void;
  initialChainId: string;
  /** Adresse dont on affiche les soldes ; par défaut le compte actif du wallet
   *  (le tableau de bord web, sans wallet local, passe l'adresse de la session). */
  address?: string;
}

export function TokenPicker({ visible, onClose, onSelect, initialChainId, address }: TokenPickerProps) {
  const t = useT();
  const { colors } = useTheme();
  const [search, setSearch] = useState('');
  const [selectedChain, setSelectedChain] = useState(initialChainId);
  const [tab, setTab] = useState<PickerTab>('all');
  const [market, setMarket] = useState<MarketCoin[]>([]);
  const fiat = useSettings((s) => s.fiat);

  // Données de marché (cache partagé avec l'accueil) : variation 24 h + ordre des onglets.
  useEffect(() => {
    if (!visible) return;
    loadMarkets(fiat).then(setMarket).catch(() => {});
  }, [visible, fiat]);
  const marketBySymbol = useMemo(() => {
    const m = new Map<string, MarketCoin>();
    for (const c of market) if (!m.has(c.symbol.toLowerCase())) m.set(c.symbol.toLowerCase(), c);
    return m;
  }, [market]);
  const [heldTokens, setHeldTokens] = useState<Record<string, bigint>>({});

  const fetchTokens = useTokenStore(s => s.fetchTokens);
  const tokensByChain = useTokenStore(s => s.tokensByChain);
  const loading = useTokenStore(s => s.loading);
  // Adresse du compte actif SUR LA CHAÎNE CHOISIE dans le sélecteur (une adresse 0x ne lit pas des soldes Solana).
  const activeSt = useWallet(s => s.accounts.find(a => a.index === s.activeAccountIndex) ?? s.accounts[0]);
  const accountAddress = address ?? (addressForChain(activeSt, getAdapter(selectedChain).config) || undefined);
  const account = useMemo(() => (accountAddress ? { address: accountAddress } : undefined), [accountAddress]);

  // TON : échanges STON.fi (jetton ↔ jetton sur TON uniquement).
  const chains = useMemo(() => listChains({ includeTestnets: false }).filter(c => c.family === 'evm' || c.family === 'solana' || c.family === 'ton'), []);

  useEffect(() => {
    /*
     * Soldes de CETTE chaîne et de CE compte uniquement : la liste repart de
     * zéro, et une réponse arrivée après un changement est ignorée — sinon la
     * ligne MATIC affichait le solde ETH, et « Mes jetons » ceux d'un autre réseau.
     */
    setHeldTokens({});
    let alive = true;
    if (visible && account?.address) {
      fetchTokens(selectedChain);
      
      // 1. Fetch native balance for selectedChain
      getAdapter(selectedChain).getBalance(account.address).then(b => {
        alive && setHeldTokens(prev => ({
          ...prev,
          ['0x0000000000000000000000000000000000000000']: b.raw,
          ['0xeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee']: b.raw,
          ['11111111111111111111111111111111']: b.raw,
          ['so11111111111111111111111111111111111111112']: b.raw,
        }));
      }).catch(() => {});

      // 2. Fetch token balances for selectedChain
      const adapter = getAdapter(selectedChain) as any;
      if (adapter.getSplTokens) {
        adapter.getSplTokens(account.address).then((tokens: any[]) => {
          const map: Record<string, bigint> = {};
          tokens.forEach(t => map[t.mint.toLowerCase()] = t.raw);
          alive && setHeldTokens(prev => ({ ...prev, ...map }));
        }).catch(() => {});
      }
      if (adapter.config.family === 'ton') {
        // Jettons détenus, indexés par adresse brute du maître (même forme que la liste STON.fi).
        getAdapterV2(selectedChain).listTokens?.(account.address).then((tokens) => {
          const map: Record<string, bigint> = {};
          tokens.forEach((t) => { map[String(t.id).toLowerCase()] = t.raw; });
          alive && setHeldTokens(prev => ({ ...prev, ...map }));
        }).catch(() => {});
      }
      if (adapter.config.family === 'evm') {
        import('../src').then(src => {
           src.getErc20Tokens(adapter.config, account.address).then((tokens: any[]) => {
              const map: Record<string, bigint> = {};
              tokens.forEach((t: any) => { map[t.contract.toLowerCase()] = t.raw; });
              alive && setHeldTokens(prev => ({ ...prev, ...map }));
           }).catch(() => {});
        });
      }
    }
    return () => {
      alive = false;
    };
  }, [visible, selectedChain, fetchTokens, account]);

  // Tableau stable : un `?? []` neuf à chaque rendu relançait le useMemo de filtrage à chaque fois.
  const rawTokens = useMemo(() => tokensByChain[selectedChain] ?? [], [tokensByChain, selectedChain]);
  const isLoading = loading[selectedChain] && rawTokens.length === 0;

  const filteredTokens = useMemo(() => {
    const q = search.toLowerCase();
    let list = rawTokens;
    if (q) {
      list = list.filter(t =>
        t.symbol.toLowerCase().includes(q) ||
        t.name?.toLowerCase().includes(q) ||
        t.address.toLowerCase().includes(q)
      );
    } else if (tab === 'mine') {
      list = list.filter(t => (heldTokens[t.address.toLowerCase()] ?? 0n) > 0n);
    } else if (tab === 'trending' || tab === 'top') {
      // Seuls les jetons ÉCHANGEABLES sur cette chaîne, dans l'ordre du marché.
      const ordered = tab === 'trending' ? sortMarkets(market, 'gainers') : market;
      const rank = new Map(ordered.map((c, i) => [c.symbol.toLowerCase(), i]));
      list = list
        .filter(t => rank.has(t.symbol.toLowerCase()))
        .sort((a, b) => (rank.get(a.symbol.toLowerCase()) ?? 0) - (rank.get(b.symbol.toLowerCase()) ?? 0));
    }
    return list;
  }, [rawTokens, search, tab, heldTokens, market]);

  const tabs: { key: PickerTab; label: string }[] = [
    { key: 'all', label: t('tokensAll') },
    { key: 'mine', label: t('myTokens') },
    { key: 'trending', label: t('trending') },
    { key: 'top', label: t('top100') },
  ];

  const renderItem = ({ item }: { item: Tok }) => {
    const balance = heldTokens[item.address.toLowerCase()];
    const mk = marketBySymbol.get(item.symbol.toLowerCase());
    return (
      <KPressable 
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          padding: spacing(1.5),
          backgroundColor: 'transparent',
          borderBottomWidth: 1,
          borderBottomColor: colors.border,
        }}
        onPress={() => {
          haptic.selection();
          onSelect(item, selectedChain);
          onClose();
        }}
      >
        <View style={{ marginRight: spacing(1.5) }}>
          <TokenIcon symbol={item.symbol} logo={item.logo} seed={item.address} size={32} />
        </View>
        <View style={{ flex: 1 }}>
          <Text style={{ color: colors.text, fontFamily: fonts.bold, fontSize: fontSize.lg }}>{item.symbol}</Text>
          <Text style={{ color: colors.textSecondary, fontFamily: fonts.medium, fontSize: fontSize.xs }}>{item.name || item.symbol}</Text>
        </View>
        <View style={{ alignItems: 'flex-end' }}>
          {balance != null && balance > 0n ? (
            <Text style={{ color: colors.text, fontFamily: fonts.semibold }}>{formatTokenAmount(balance, item.decimals)}</Text>
          ) : null}
          {mk ? (
            <Text style={{ color: mk.change24h >= 0 ? colors.up : colors.down, fontFamily: fonts.medium, fontSize: fontSize.xs }}>
              {mk.change24h >= 0 ? '+' : ''}{mk.change24h.toFixed(1).replace('.', ',')} % · 24 h
            </Text>
          ) : null}
        </View>
      </KPressable>
    );
  };

  return (
    <SafeModal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <View style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.6)', justifyContent: 'flex-end' }}>
        <KPressable noScale haptic="none" style={{ position: 'absolute', top: 0, bottom: 0, left: 0, right: 0 }} onPress={onClose} />
        <KeyboardAvoid style={{ height: '85%', backgroundColor: colors.bg, borderTopLeftRadius: radii.xxl, borderTopRightRadius: radii.xxl, overflow: 'hidden' }}>
        <View style={{ padding: spacing(2), borderBottomWidth: 1, borderBottomColor: colors.border, backgroundColor: colors.surface2 }}>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: spacing(1.5) }}>
            <Text style={{ color: colors.text, fontFamily: fonts.extrabold, fontSize: fontSize.xxl }}>{t("tokenSelect")}</Text>
            <KPressable onPress={onClose} hitSlop={10}>
              <Icon name="close" size={24} color={colors.textSecondary} />
            </KPressable>
          </View>
          <View style={{ flexDirection: 'row', alignItems: 'center', backgroundColor: colors.bg, borderRadius: radii.md, paddingHorizontal: spacing(1.5), height: 44 }}>
            <Icon name="search" size={18} color={colors.textSecondary} />
            <TextInput
              value={search}
              onChangeText={setSearch}
              placeholder={t("tokenSearchPlaceholder")}
              placeholderTextColor={colors.textSecondary}
              style={{ flex: 1, color: colors.text, fontFamily: fonts.medium, fontSize: fontSize.base, marginLeft: spacing(1) }}
              autoCapitalize="none"
              autoCorrect={false}
            />
          </View>
        </View>

        <View style={{ paddingVertical: spacing(1), borderBottomWidth: 1, borderBottomColor: colors.border }}>
          <FlatList
            horizontal
            showsHorizontalScrollIndicator={false}
            data={chains}
            keyExtractor={c => c.id}
            contentContainerStyle={{ paddingHorizontal: spacing(2), gap: spacing(1) }}
            renderItem={({ item }) => {
              const active = item.id === selectedChain;
              return (
                <KPressable
                  onPress={() => {
                    haptic.selection();
                    setSelectedChain(item.id);
                  }}
                  style={{
                    flexDirection: 'row',
                    alignItems: 'center',
                    paddingVertical: spacing(0.75),
                    paddingHorizontal: spacing(1.25),
                    borderRadius: radii.full,
                    backgroundColor: active ? colors.primary : colors.surface1,
                    borderWidth: 1,
                    borderColor: active ? colors.primary : colors.border,
                  }}
                >
                  <Text style={{ color: active ? colors.onPrimary : colors.text, fontFamily: fonts.semibold, fontSize: fontSize.md }}>
                    {item.name}
                  </Text>
                </KPressable>
              );
            }}
          />
        </View>

        {!search ? (
          <View style={{ flexDirection: 'row', paddingHorizontal: spacing(2), paddingVertical: spacing(1), gap: spacing(1), borderBottomWidth: 1, borderBottomColor: colors.border }}>
            {tabs.map((it) => {
              const active = it.key === tab;
              return (
                <KPressable
                  key={it.key}
                  onPress={() => { haptic.selection(); setTab(it.key); }}
                  style={{ paddingVertical: spacing(0.75), paddingHorizontal: spacing(1.25), borderRadius: radii.full, backgroundColor: active ? colors.surface2 : 'transparent' }}
                >
                  <Text style={{ color: active ? colors.text : colors.textSecondary, fontFamily: fonts.semibold, fontSize: fontSize.sm }}>{it.label}</Text>
                </KPressable>
              );
            })}
          </View>
        ) : null}

        {isLoading ? (
          <View style={{ flex: 1, justifyContent: 'center', alignItems: 'center' }}>
            <ActivityIndicator color={colors.primary} size="large" />
          </View>
        ) : (
          <FlatList
            data={filteredTokens}
            keyExtractor={(item) => `${selectedChain}-${item.address}`}
            renderItem={renderItem}
            initialNumToRender={20}
            maxToRenderPerBatch={20}
            windowSize={5}
            ListEmptyComponent={
              <View style={{ padding: spacing(4), alignItems: 'center' }}>
                <Text style={{ color: colors.textSecondary, fontFamily: fonts.medium }}>{t("tokenNoneFound")}</Text>
              </View>
            }
          />
        )}
      </KeyboardAvoid>
      </View>
    </SafeModal>
  );
}
