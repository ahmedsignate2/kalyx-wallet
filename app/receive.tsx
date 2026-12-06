/**
 * Recevoir (§4.4) — QR en grand avec le glyphe du compte au centre (correction
 * d'erreur H), adresse en groupes de 4 pour la lire à voix haute, phrases
 * claires sur les réseaux compatibles, Copier (haptique + toast) et Partager.
 * Le réseau se choisit ici (famille d'adresse : EVM / Solana / Bitcoin).
 */
import { withWatchOnlyGate } from '../ui/WatchOnlyGate';
import { fill } from '../lib/i18n';
import { SafeModal } from '../ui/kit/SafeModal';
import { useCallback, useMemo, useState } from 'react';
import { View, ScrollView, Share } from 'react-native';
import { Stack } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import * as Clipboard from 'expo-clipboard';
import QRCode from 'react-native-qrcode-svg';
import { LogoImage, Text, Button, AddressGlyph, SegmentedControl, Pressable as KPressable, useCopyFlash } from '../ui/kit';
import { Rise } from '../ui/nova';
import { HeadRound } from '../ui/TabHeader';
import { Icon } from '../ui/icon';
import { useTheme } from '../ui/theme';
import { space, SCREEN_MARGIN, radius, radii, monoFont, fontFamily } from '../ui/tokens';
import { useWallet } from '../lib/walletStore';
import { addressForChain } from '../lib/accountAddress';
import { accountDisplayName } from '../lib/walletNames';
import { useSettings, useT } from '../lib/settingsStore';
import { useCustomChains } from '../lib/customChainsStore';
import { haptic } from '../lib/haptics';
import { toast } from '../lib/toast';
import { getAdapter, listChains, chainIconUrl, groupAddress, type ChainFamily } from '../src';
import { goBack } from '../lib/nav';

type Fam = ChainFamily;

function ReceiveInner() {
  const t = useT();
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const accounts = useWallet((s) => s.accounts);
  const idx = useWallet((s) => s.activeAccountIndex);
  const activeChain = useWallet((s) => s.activeChain);
  const showTestnets = useSettings((s) => s.showTestnets);
  const customChains = useCustomChains((s) => s.chains);
  const stored = accounts.find((a) => a.index === idx) ?? accounts[0];
  const initial = getAdapter(activeChain).config;
  const [environment, setEnvironment] = useState<'mainnet' | 'testnet'>(initial.testnet && showTestnets ? 'testnet' : 'mainnet');
  const [selectedChain, setSelectedChain] = useState(activeChain);
  const [testnetPickerOpen, setTestnetPickerOpen] = useState(false);

  /**
   * Une adresse existe-t-elle pour cette famille sur ce portefeuille ?
   *
   * Un portefeuille importé par clé privée ne sert QU'UNE famille : les deux
   * autres adresses sont vides. Offrir l'onglet quand même menait à un écran sans
   * adresse — et, avant le garde-fou du QR, à un écran qui tombait.
   */
  const hasAddressFor = useCallback(
    (family: ChainFamily) => !!addressForChain(stored, { family }),
    [stored],
  );

  const networks = useMemo(() => {
    if (environment === 'mainnet') {
      return listChains({ includeTestnets: false })
        .filter((c) => c.id === 'ethereum' || c.id === 'solana' || c.id === 'bitcoin' || c.id === 'ton')
        /*
         * ON NE PROPOSE QUE CE QU'ON PEUT SERVIR. Masquer plutôt que griser : un
         * onglet grisé pose une question — « pourquoi ? » — à laquelle cet écran
         * n'a pas la place de répondre, alors que son absence ne trompe personne.
         */
        .filter((c) => hasAddressFor(c.family));
    }
    const configured = listChains({ includeTestnets: true }).filter((c) => c.testnet);
    const custom = customChains.filter((c) => c.testnet);
    const byId = new Map([...configured, ...custom].map((chain) => [chain.id, chain]));
    // Même règle sur les réseaux de test : pas d'adresse, pas d'onglet.
    return [...byId.values()].filter((c) => hasAddressFor(c.family));
  }, [environment, customChains, hasAddressFor]);

  // Hook AVANT le retour anticipé : quand le compte arrivait après le premier rendu, l'ordre des hooks changeait (plantage).
  const [copied, flashCopied] = useCopyFlash();
  if (!stored) return null;
  const selected = networks.find((c) => c.id === selectedChain) ?? networks[0];
  const fam = selected?.family as Fam | undefined;
  // La fonction unique : l'adresse TON se calcule, et dépend du réseau.
  const address = selected ? addressForChain(stored, selected) : '';
  const isTestnet = selected?.testnet === true;
  const hint =
    // Regex et non littéral : chaque langue traduit le repli À L'INTÉRIEUR du
    // repère (`'ce réseau'`, `'this network'`, `'dieses Netzwerk'`…), donc
    // chercher la version française ne marchait qu'en français — partout
    // ailleurs le `${…}` s'affichait tel quel.
    fam === 'evm' ? fill(t('hintEvm'), { network: selected?.name ?? t('thisNetwork') })
    : fam === 'solana' ? t("hintSolana")
    : fam === 'ton' ? t("hintTon")
    : t("hintBitcoin");
  const warn =
    fam === 'evm' ? t("warnEvm")
    : fam === 'solana' ? t("warnSolana")
    : fam === 'ton' ? t("warnTon")
    : t("warnBitcoin");

  const copy = async () => {
    await Clipboard.setStringAsync(address);
    haptic.light();
    flashCopied();
    toast.success(t("addressCopied"), address);
  };
  const share = () => Share.share({ message: address }).catch(() => {});

  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }}>
      <Stack.Screen options={{ headerShown: false }} />
      {/* En-tête comme Envoyer : rond de retour, titre centré. */}
      <View style={{ paddingTop: insets.top + 8, paddingHorizontal: SCREEN_MARGIN }}>
        <View style={{ height: 56, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
          <HeadRound icon="back" label={t("back")} onPress={() => goBack()} />
          <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75} style={{ position: 'absolute', left: 60, right: 60, textAlign: 'center', fontSize: 21, lineHeight: 28, fontFamily: fontFamily.bold, color: colors.text }}>{t("receive")}</Text>
          <View style={{ width: 48 }} />
        </View>
      </View>
      <ScrollView contentContainerStyle={{ flexGrow: 1, paddingHorizontal: SCREEN_MARGIN, paddingTop: space[3], paddingBottom: space[4], gap: space[4] }}>
        {showTestnets ? <SegmentedControl items={[{ key: 'mainnet', label: t("tabMainnet") }, { key: 'testnet', label: t("tabTestnet") }]} value={environment} onChange={(value) => {
          const next = value as 'mainnet' | 'testnet';
          setEnvironment(next);
          setSelectedChain(next === 'testnet' ? 'sepolia' : 'ethereum');
        }} /> : null}
        {/* Réseaux en pastilles avec leur logo (la famille d'adresse se choisit ici). */}
        {environment === 'mainnet' && networks.length > 1 ? (
          <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ flexGrow: 0, marginHorizontal: -SCREEN_MARGIN }} contentContainerStyle={{ gap: 8, paddingHorizontal: SCREEN_MARGIN }}>
            {networks.map((c) => {
              const on = c.id === (selected?.id ?? networks[0]?.id);
              return (
                <KPressable key={c.id} onPress={() => { haptic.selection(); setSelectedChain(c.id); }} accessibilityRole="tab" accessibilityState={{ selected: on }} accessibilityLabel={c.name} style={{ height: 44, paddingLeft: 6, paddingRight: 16, borderRadius: 22, flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: on ? colors.text : colors.surface1, borderWidth: 1, borderColor: on ? colors.text : colors.border }}>
                  {chainIconUrl(c.id) ? <View style={{ width: 32, height: 32, borderRadius: 16, backgroundColor: '#000000', alignItems: 'center', justifyContent: 'center', overflow: 'hidden' }}><LogoImage uri={chainIconUrl(c.id)!} size={32} /></View> : null}
                  <Text style={{ fontSize: 15.5, fontFamily: fontFamily.bold, color: on ? colors.bg : colors.text }}>{c.name}</Text>
                </KPressable>
              );
            })}
          </ScrollView>
        ) : null}
        {environment === 'testnet' && selected ? (
          <KPressable
            onPress={() => setTestnetPickerOpen(true)}
            accessibilityLabel={fill(t('a11yTestnetSelected'), { network: selected.name })}
            accessibilityRole="button"
            style={{ alignSelf: 'center', flexDirection: 'row', alignItems: 'center', gap: 8, height: 44, borderRadius: 22, backgroundColor: colors.surface1, borderWidth: 1, borderColor: colors.border, paddingHorizontal: 14 }}
          >
            {chainIconUrl(selected.id) ? <LogoImage uri={chainIconUrl(selected.id)!} size={24} /> : null}
            <Text style={{ fontSize: 15, fontFamily: fontFamily.bold, color: colors.text }}>{selected.name}</Text>
            <Icon name="caretDown" size={16} color={colors.text} />
          </KPressable>
        ) : null}

        {/* Le QR au centre de l'espace libre, sur sa carte blanche. */}
        <View style={{ flex: 1, justifyContent: 'center', alignItems: 'center', gap: space[4], minHeight: 380 }}>
          {/*
            JAMAIS DE QR SANS ADRESSE. `react-native-qrcode-svg` lève
            « No input text » sur une valeur vide, et cette exception faisait
            tomber tout l'écran — pas un champ vide, un écran blanc. Le cas arrive
            dès qu'un portefeuille importé par clé privée ne sert pas la famille
            affichée : l'adresse vaut alors la chaîne vide.
          */}
          {address ? (
            <Rise key={address} delay={60}>
              <View style={{ padding: 18, backgroundColor: '#FFFFFF', borderRadius: 18, alignItems: 'center', gap: 14, borderWidth: 1, borderColor: colors.border }}>
                <View>
                  <QRCode value={address} size={236} ecl="H" backgroundColor="#FFFFFF" color="#000000" />
                  <View pointerEvents="none" style={{ position: 'absolute', left: 0, right: 0, top: 0, bottom: 0, alignItems: 'center', justifyContent: 'center' }}>
                    <View style={{ backgroundColor: '#FFFFFF', borderRadius: radius.round, padding: 4 }}>
                      {selected && chainIconUrl(selected.id) ? <View style={{ width: 48, height: 48, borderRadius: 24, backgroundColor: '#000000', alignItems: 'center', justifyContent: 'center', overflow: 'hidden' }}><LogoImage uri={chainIconUrl(selected.id)!} size={48} /></View> : <AddressGlyph address={address} size={48} background />}
                    </View>
                  </View>
                </View>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                  <AddressGlyph address={address} size={26} />
                  <Text numberOfLines={1} style={{ fontSize: 15, fontFamily: fontFamily.bold, color: '#000000', maxWidth: 200 }}>{accountDisplayName(stored, t)}</Text>
                </View>
              </View>
            </Rise>
          ) : (
            <View style={{ paddingHorizontal: space[4], gap: space[2], alignItems: 'center' }}>
              <Text variant="body">{t('receiveNoAddressTitle')}</Text>
              <Text variant="caption" tone="secondary" style={{ textAlign: 'center' }}>
                {t('receiveNoAddressBody')}
              </Text>
            </View>
          )}
          {/* L'adresse, par groupes de 4 (à lire à voix haute) ; un appui la copie. */}
          {address ? (
            <KPressable noScale onPress={copy} accessibilityLabel={fill(t('a11yAddress'), { address: address })} style={{ alignSelf: 'stretch', paddingVertical: 14, paddingHorizontal: 18, borderRadius: 16, backgroundColor: colors.surface1, borderWidth: 1, borderColor: colors.border }}>
              <Text tabular selectable style={{ fontSize: 15, lineHeight: 22, fontFamily: monoFont, color: colors.text, textAlign: 'center' }}>{groupAddress(address)}</Text>
            </KPressable>
          ) : null}
          {isTestnet ? <Text variant="bodySecondary" tone="warning">{t("testnetWarning")}</Text> : null}
        </View>

        {/* Ce qu'on peut recevoir ici, puis la mise en garde, en lignes discrètes avec icône. */}
        <View style={{ gap: space[2] }}>
          <View style={{ flexDirection: 'row', gap: 10 }}>
            <Icon name="info" size={18} color={colors.textSecondary} />
            <Text style={{ flex: 1, fontSize: 14, lineHeight: 20, color: colors.textSecondary }}>{environment === 'mainnet' && selected?.family === 'evm' ? `${t("evmDescription")} ${hint}` : hint}</Text>
          </View>
          <View style={{ flexDirection: 'row', gap: 10 }}>
            <Icon name="warning" size={18} color={colors.warning} />
            <Text style={{ flex: 1, fontSize: 14, lineHeight: 20, color: colors.warning }}>{warn}</Text>
          </View>
        </View>
      </ScrollView>
      {/* Copier / Partager, fixés en bas comme les boutons d'Envoyer. */}
      <View style={{ flexDirection: 'row', gap: 10, paddingHorizontal: SCREEN_MARGIN, paddingTop: 10, paddingBottom: insets.bottom + space[3], backgroundColor: colors.bg }}>
        <Button label={t("share")} icon="share" variant="secondary" style={{ flex: 1 }} onPress={share} disabled={!address} />
        <Button label={copied ? t("copied") : t("actionCopy")} icon={copied ? "check" : "copy"} variant="primary" style={{ flex: 1.4 }} onPress={copy} disabled={!address} />
      </View>
      <SafeModal
        visible={testnetPickerOpen}
        transparent
        animationType="slide"
        onRequestClose={() => setTestnetPickerOpen(false)}
      >
        <KPressable
          onPress={() => setTestnetPickerOpen(false)}
          style={{ flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(0,0,0,0.55)' }}
        >
          <KPressable
            onPress={() => undefined}
            style={{
              maxHeight: '75%',
              backgroundColor: colors.bg,
              borderTopLeftRadius: radii.xxl,
              borderTopRightRadius: radii.xxl,
              padding: SCREEN_MARGIN,
              gap: space[3],
            }}
          >
            <View style={{ alignSelf: 'center', width: 40, height: 4, borderRadius: radii.full, backgroundColor: colors.border }} />
            <Text variant="title2">{t("chooseTestnetTitle")}</Text>
            <ScrollView contentContainerStyle={{ gap: space[2] }}>
              {networks.map((network) => {
                const selectedNetwork = network.id === selected?.id;
                const addressType = network.family === 'solana' ? t("addressTypeSolana") : network.family === 'ton' ? t("addressTypeTon") : t("addressTypeEvm");
                return (
                  <KPressable
                    key={network.id}
                    onPress={() => {
                      setSelectedChain(network.id);
                      setTestnetPickerOpen(false);
                    }}
                    accessibilityRole="button"
                    accessibilityState={{ selected: selectedNetwork }}
                    style={{
                      flexDirection: 'row',
                      alignItems: 'center',
                      gap: space[2],
                      padding: space[3],
                      borderRadius: radii.md,
                      backgroundColor: selectedNetwork ? colors.surface2 : colors.surface1,
                      borderWidth: selectedNetwork ? 1 : 0,
                      borderColor: colors.primary,
                    }}
                  >
                    {chainIconUrl(network.id) ? <LogoImage uri={chainIconUrl(network.id)!} size={24} /> : null}
                    <View style={{ flex: 1 }}>
                      <Text variant="body">{network.name}</Text>
                      <Text variant="caption" tone="secondary">{addressType}</Text>
                    </View>
                    {selectedNetwork ? <Icon name="checkmark" size={20} color={colors.primary} /> : null}
                  </KPressable>
                );
              })}
            </ScrollView>
          </KPressable>
        </KPressable>
      </SafeModal>
    </View>
  );
}

// Lecture seule : rien à signer ni à recevoir à son nom ici (ui/WatchOnlyGate).
export default withWatchOnlyGate(ReceiveInner);
