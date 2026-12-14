/**
 * « Soutenez-nous » : Kalyx est un wallet non-custodial, gratuit à l'usage (une
 * commission de 0,5 % s'applique aux échanges intégrés), sans pub ni revente de
 * données, développé en indépendant.
 *
 * DON EN UN APPUI : chaque carte ouvre l'écran Envoyer pré-rempli (destinataire,
 * réseau, bénéficiaire « Kalyx ») ; l'utilisateur choisit le montant et confirme
 * comme pour tout envoi (PIN, contrôles habituels). Copie et QR restent en
 * action secondaire, pour donner depuis un autre wallet.
 *
 * Adresses : source unique `src/constants/donations.ts` (aucune ici).
 *
 * TON : `kalyxwallet.ton` est résolu juste avant l'envoi et COMPARÉ à l'adresse
 * enregistrée. Différence → alerte, et seule l'adresse enregistrée est proposée.
 * Résolution impossible → envoi à l'adresse enregistrée, avec un avertissement.
 *
 * Aucun chiffre ni compteur : « où va ton don » reste qualitatif.
 */
import { SettingRow } from '../ui/nova';
import { Pressable as KPressable, RemoteIcon, Screen, Button, Chip } from '../ui/kit';
import { HeadRound } from '../ui/TabHeader';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useState } from 'react';
import { View, Text, Alert, Linking, Platform } from 'react-native';
import { Stack, router, Redirect } from 'expo-router';
import * as Clipboard from 'expo-clipboard';
import QRCode from 'react-native-qrcode-svg';
import { KalyxLogo } from '../ui/KalyxLogo';
import { Icon, type IconName } from '../ui/icon';
import { fonts, useTheme } from '../ui/theme';
import { toast } from '../lib/toast';
import { fill } from '../lib/i18n';
import { useT } from '../lib/settingsStore';
import { useWallet } from '../lib/walletStore';
import { chainIconUrl, getAdapter, hasChain, findAdapterV2, TonAdapterV2, withTimeout } from '../src';
import { DONATIONS, DONATION_PAYEE, sameTonAccount, type DonationTarget } from '../src/constants/donations';
import { LEGAL_CONSTANTS } from '../src/constants/legal';

/** Lien GitHub lisible dans un navigateur (sans le suffixe `.git` d'un clone). */
/** Dons par carte : GitHub Sponsors (paiement géré par GitHub et Stripe, jamais par Kalyx). */
const SPONSORS_URL = 'https://github.com/sponsors/ahmedsignate2';
const GITHUB_PAGE = LEGAL_CONSTANTS.GITHUB_URL.replace(/\.git$/, '');

const TON_RESOLVE_TIMEOUT_MS = 8000;

/*
 * iOS : PAS d'écran de dons. Règle App Store 3.1.1 — un « pourboire » au
 * développeur doit passer par l'achat intégré ; un appel au don en crypto fait
 * refuser l'app. L'entrée du menu est masquée sur iOS (app/(tabs)/menu.tsx) ;
 * si un lien (kalyx://support) mène quand même ici, retour à l'accueil.
 * Android inchangé.
 */
export default function SupportRoute() {
  if (Platform.OS === 'ios') return <Redirect href="/home" />;
  return <Support />;
}

function Support() {
  const { colors } = useTheme();
  const t = useT();
  const insets = useSafeAreaInsets();
  /** Réseau choisi par carte (EVM : Base par défaut, frais bas). */
  const [chainOf, setChainOf] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState<string | null>(null);

  const REASONS: { icon: IconName; title: string; text: string }[] = [
    { icon: 'security', title: t('supReason1Title'), text: t('supReason1Text') },
    { icon: 'eyeOff', title: t('supReason2Title'), text: t('supReason2Text') },
    { icon: 'flash', title: t('supReason3Title'), text: t('supReason3Text') },
  ];
  const WHERE: { icon: IconName; title: string; text: string }[] = [
    { icon: 'networks', title: t('supWhereRpcTitle'), text: t('supWhereRpcText') },
    { icon: 'developer', title: t('supWhereApiTitle'), text: t('supWhereApiText') },
    { icon: 'sparkles', title: t('supWhereFeaturesTitle'), text: t('supWhereFeaturesText') },
  ];

  const copy = async (value: string, label: string) => {
    await Clipboard.setStringAsync(value);
    toast.success(t('copied'), t('copiedToClipboard').replace('{label}', label));
  };
  const open = (url: string) => Linking.openURL(url).catch(() => toast.error(t('cannotOpenLink')));

  const pickedChain = (c: DonationTarget) => chainOf[c.key] ?? c.chains[0];

  const openSend = (c: DonationTarget, to: string) => {
    const chain = pickedChain(c);
    if (!hasChain(chain)) return toast.error(t('networkNotSupported'));
    // Comme depuis l'accueil : le réseau actif suit l'envoi (l'écran Envoyer le relit aussi).
    useWallet.getState().setActiveChain(chain);
    router.push({ pathname: '/send', params: { to, chain, payee: DONATION_PAYEE, note: t('supDonationNote') } });
  };

  const donate = async (c: DonationTarget) => {
    if (c.family !== 'ton' || !c.domain) return openSend(c, c.address);
    setBusy(c.key);
    let resolved: string | null = null;
    let failed = false;
    try {
      const ton = findAdapterV2(pickedChain(c));
      // Délai : un TonAPI qui accepte la connexion sans répondre laissait le bouton tourner sans fin.
      resolved = ton instanceof TonAdapterV2 ? await withTimeout(ton.resolveDomain(c.domain), TON_RESOLVE_TIMEOUT_MS, () => new Error('TON_RESOLVE_TIMEOUT')) : null;
      if (!resolved) failed = true;
    } catch {
      failed = true;
    } finally {
      setBusy(null);
    }
    if (failed || !resolved) {
      // Nom non vérifiable maintenant : l'adresse enregistrée dans l'app fait foi.
      toast.info(t('supTonUnverifiedTitle'), fill(t('supTonUnverifiedBody'), { domain: c.domain }));
      return openSend(c, c.address);
    }
    if (sameTonAccount(resolved, c.address)) return openSend(c, c.address);
    Alert.alert(
      t('supTonMismatchTitle'),
      fill(t('supTonMismatchBody'), { domain: c.domain, resolved, address: c.address }),
      [
        { text: t('cancel'), style: 'cancel' },
        { text: t('supTonUseRecorded'), onPress: () => openSend(c, c.address) },
      ],
    );
  };

  const [coin, setCoin] = useState(DONATIONS[0]?.key ?? '');
  const c = DONATIONS.find((d) => d.key === coin) ?? DONATIONS[0];
  const chain = c ? pickedChain(c) : '';
  const symbol = c ? (c.chains.length > 1 ? getAdapter(chain).config.nativeSymbol : c.symbol) : '';
  const card = { borderRadius: 16, backgroundColor: colors.surface1, borderWidth: 1, borderColor: colors.border } as const;
  const rows = (list: { icon: IconName; title: string; text: string }[]) =>
    list.map((r, i) => (
      <View key={r.title} style={{ flexDirection: 'row', gap: 14, alignItems: 'center', paddingVertical: 14, paddingHorizontal: 16, borderTopWidth: i > 0 ? 1 : 0, borderTopColor: colors.border }}>
        <View style={{ width: 44, height: 44, borderRadius: 22, backgroundColor: colors.surface2, alignItems: 'center', justifyContent: 'center' }}>
          <Icon name={r.icon} size={20} color={colors.text} />
        </View>
        <View style={{ flex: 1 }}>
          <Text style={{ fontSize: 16, fontFamily: fonts.semibold, color: colors.text }}>{r.title}</Text>
          <Text style={{ fontSize: 13.5, lineHeight: 18, color: colors.textSecondary }}>{r.text}</Text>
        </View>
      </View>
    ));

  return (
    <>
      <Stack.Screen options={{ headerShown: false }} />
      <Screen scene="none" footer={c ? (
        <View style={{ paddingHorizontal: 16, paddingTop: 10, paddingBottom: insets.bottom + 12, backgroundColor: colors.bg }}>
          <Button label={fill(t('supDonateIn'), { symbol })} icon="send" loading={busy === c.key} onPress={() => void donate(c)} />
        </View>
      ) : undefined}>
        <View style={{ height: 56, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
          <HeadRound icon="back" label={t('back')} onPress={() => (router.canGoBack() ? router.back() : router.replace('/menu'))} />
          <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75} style={{ position: 'absolute', left: 60, right: 60, textAlign: 'center', fontSize: 21, lineHeight: 28, fontFamily: fonts.bold, color: colors.text }}>{t('supportKalyxHero')}</Text>
          <View style={{ width: 48 }} />
        </View>

        {/* Héros : logo, phrase courte, l'honnêteté sur les frais. */}
        <View style={{ alignItems: 'center', gap: 12, paddingTop: 4 }}>
          <View style={{ width: 84, height: 84, borderRadius: 42, backgroundColor: colors.text, alignItems: 'center', justifyContent: 'center' }}>
            <KalyxLogo size={48} color={colors.bg} />
          </View>
          <Text style={{ fontSize: 28, lineHeight: 34, letterSpacing: -0.5, fontFamily: fonts.bold, color: colors.text, textAlign: 'center' }}>{t('supHeadline')}</Text>
          <Text style={{ fontSize: 15, lineHeight: 21, color: colors.textSecondary, textAlign: 'center', maxWidth: 340 }}>{t('supportIntroHonest')}</Text>
        </View>

        {/* Don : une crypto à la fois, QR et adresse dans une seule carte. */}
        {c ? (
          <View style={[card, { padding: 16, gap: 14 }]}>
            <View style={{ flexDirection: 'row', gap: 8 }}>
              {DONATIONS.map((d) => {
                const on = d.key === c.key;
                return (
                  <KPressable key={d.key} onPress={() => setCoin(d.key)} haptic="light" accessibilityRole="radio" accessibilityState={{ selected: on }} accessibilityLabel={d.name} style={{ flex: 1, height: 64, borderRadius: 14, alignItems: 'center', justifyContent: 'center', gap: 4, backgroundColor: on ? colors.surface3 : colors.surface2, borderWidth: 1.5, borderColor: on ? colors.text : 'transparent' }}>
                    <RemoteIcon uri={chainIconUrl(d.key)} label={d.symbol} size={26} />
                    <Text style={{ fontSize: 12.5, fontFamily: fonts.bold, color: colors.text }}>{d.symbol}</Text>
                  </KPressable>
                );
              })}
            </View>

            <View style={{ alignItems: 'center', paddingVertical: 4 }}>
              <View style={{ padding: 14, backgroundColor: '#FFFFFF', borderRadius: 16 }}>
                <QRCode value={c.address} size={176} ecl="M" backgroundColor="#FFFFFF" color="#000000" />
              </View>
            </View>

            {c.chains.length > 1 ? (
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, justifyContent: 'center' }}>
                {c.chains.filter(hasChain).map((id) => (
                  <Chip key={id} label={getAdapter(id).config.name} selected={id === chain} onPress={() => setChainOf((m) => ({ ...m, [c.key]: id }))} />
                ))}
              </View>
            ) : null}

            <KPressable onPress={() => copy(c.address, `${t('addressLabel')} ${c.symbol}`)} haptic="light" accessibilityLabel={t('copyAddress')} style={{ flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 56, borderRadius: 18, backgroundColor: colors.surface2, paddingHorizontal: 16 }}>
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text style={{ fontSize: 12.5, color: colors.textSecondary }}>{c.domain ? `${c.name} · ${c.domain}` : c.name}</Text>
                <Text selectable style={{ fontSize: 14.5, lineHeight: 20, fontFamily: fonts.semibold, color: colors.text }}>{c.address}</Text>
              </View>
              <Icon name="copy" size={18} color={colors.text} />
            </KPressable>
            <Text style={{ fontSize: 13, lineHeight: 18, color: colors.textSecondary, textAlign: 'center' }}>{c.chains.length > 1 ? t('supEvmLowFees') : t('supDonateHint')}</Text>
          </View>
        ) : null}

        {/* Pourquoi, et où va l'argent. */}
        <View style={[card, { paddingVertical: 4 }]}>{rows(REASONS)}</View>
        <Text style={{ fontSize: 15, fontFamily: fonts.bold, color: colors.textSecondary, paddingHorizontal: 4, marginBottom: -6 }}>{t('supWhereTitle')}</Text>
        <View style={[card, { paddingVertical: 4 }]}>{rows(WHERE)}</View>

        {/* Communauté et code source. */}
        <View style={[card, { paddingVertical: 4 }]}>
          <SettingRow icon="githubLogo" title={t('supSponsor')} hint={t('supSponsorHint')} onPress={() => open(SPONSORS_URL)} />
          <SettingRow divider icon="githubLogo" title={t('supSourceCode')} hint={GITHUB_PAGE.replace(/^https:\/\//, '')} onPress={() => open(GITHUB_PAGE)} />
          <SettingRow divider icon="telegramLogo" title={t('joinTelegram')} hint={LEGAL_CONSTANTS.TELEGRAM_URL.replace(/^https:\/\//, '')} onPress={() => open(LEGAL_CONSTANTS.TELEGRAM_URL)} />
          <SettingRow divider icon="xLogo" title={t('followOnX')} hint="@kalyxntw" onPress={() => open(LEGAL_CONSTANTS.X_URL)} />
        </View>

        <Text style={{ fontSize: 14, color: colors.textSecondary, textAlign: 'center' }}>{t('thanksHeartfelt')}</Text>
      </Screen>
    </>
  );
}
