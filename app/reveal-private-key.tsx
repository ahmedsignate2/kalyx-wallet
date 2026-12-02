/**
 * Afficher la clé privée (2026-12, comme Coinbase) : avant, trois avertissements
 * et une case « je comprends » ; après, la clé dans une carte, copie qui s'efface,
 * capture d'écran bloquée (Android) et clé retirée dès que l'app passe en fond.
 */
import { useEffect, useState } from 'react';
import { AppState, Platform, View, Text, ScrollView } from 'react-native';
import { Stack, router } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Pressable as KPressable, Button, LogoImage } from '../ui/kit';
import { HeadRound } from '../ui/TabHeader';
import { getAdapter, chainIconUrl } from '../src';
import { useNoScreenCapture } from '../lib/useNoScreenCapture';
import { copySecret, clearSecret } from '../lib/secureClipboard';
import { ConfirmUnlock } from '../ui/ConfirmUnlock';
import { Icon, type IconName } from '../ui/icon';
import { fonts, useTheme } from '../ui/theme';
import { monoFont } from '../ui/tokens';
import { useWallet, type Unlock } from '../lib/walletStore';
import { useT } from '../lib/settingsStore';
import { toast } from '../lib/toast';
import { haptic } from '../lib/haptics';

export default function RevealPrivateKey() {
  const { colors } = useTheme();
  const t = useT();
  const insets = useSafeAreaInsets();
  const exportPrivateKey = useWallet((s) => s.exportPrivateKey);
  const activeWalletId = useWallet((s) => s.activeWalletId);
  const wallets = useWallet((s) => s.wallets);
  const activeChain = useWallet((s) => s.activeChain);
  const isPk = wallets.find((w) => w.id === activeWalletId)?.type === 'privateKey';
  const chainName = getAdapter(activeChain).config.name;
  const [confirming, setConfirming] = useState(false);
  const [agree, setAgree] = useState(false);
  const [pk, setPk] = useState<string | null>(null);

  useNoScreenCapture('reveal-pk', true, { screenshotWarning: true });
  // Hors premier plan, la clé quitte l'écran : elle ne réapparaît pas au retour avant le voile.
  useEffect(() => {
    const sub = AppState.addEventListener('change', (st) => {
      if (st !== 'active') setPk(null);
    });
    return () => sub.remove();
  }, []);
  // En quittant l'écran, la clé ne reste pas dans le presse-papier.
  useEffect(() => () => void clearSecret(), []);

  // Révèle via biométrie ou PIN (ConfirmUnlock) ; LÈVE pour laisser la feuille gérer.
  const perform = async (unlock: Unlock) => {
    setPk(await exportPrivateKey(unlock));
  };

  const card = { borderRadius: 16, backgroundColor: colors.surface1, borderWidth: 1, borderColor: colors.border } as const;
  const WARN: { icon: IconName; text: string }[] = [
    { icon: 'lock', text: t('pkW1') },
    { icon: 'eyeOff', text: t('pkW2') },
    { icon: 'warning', text: t('pkW3') },
  ];
  const title = isPk ? t('yourPrivateKey') : `${t('yourPrivateKey')} · ${chainName}`;

  const header = (
    <View style={{ height: 56, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
      <HeadRound icon="back" label={t('back')} onPress={() => (router.canGoBack() ? router.back() : router.replace('/security'))} />
      <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75} style={{ position: 'absolute', left: 60, right: 60, textAlign: 'center', fontSize: 21, lineHeight: 28, fontFamily: fonts.bold, color: colors.text }}>{t('revealPrivateKeyTitle')}</Text>
      <View style={{ width: 48 }} />
    </View>
  );

  const network = (
    <View style={{ alignSelf: 'center', flexDirection: 'row', alignItems: 'center', gap: 8, height: 36, paddingLeft: 6, paddingRight: 14, borderRadius: 18, backgroundColor: colors.surface2 }}>
      <LogoImage uri={chainIconUrl(activeChain) ?? ''} size={24} />
      <Text style={{ fontSize: 14, fontFamily: fonts.semibold, color: colors.text }}>{chainName}</Text>
    </View>
  );

  return (
    <View style={{ flex: 1, backgroundColor: colors.bg, paddingTop: insets.top + 8 }}>
      <Stack.Screen options={{ headerShown: false }} />
      <View style={{ paddingHorizontal: 16 }}>{header}</View>
      <ScrollView contentContainerStyle={{ flexGrow: 1, justifyContent: 'center', paddingHorizontal: 16, paddingVertical: 12, gap: 18 }} showsVerticalScrollIndicator={false}>
        {pk ? (
          <>
            <View style={{ alignItems: 'center', gap: 8 }}>
              <Text style={{ fontSize: 26, lineHeight: 32, fontFamily: fonts.bold, color: colors.text, textAlign: 'center' }}>{title}</Text>
              {/* iOS ne bloque PAS la capture (lib/useNoScreenCapture.ts) : l'avertissement ne le prétend pas. */}
              <Text style={{ fontSize: 14.5, lineHeight: 20, color: colors.textSecondary, textAlign: 'center' }}>{Platform.OS === 'ios' ? t('pkWarningBodyNoCapture') : t('pkWarningBody')}</Text>
            </View>
            {isPk ? null : network}
            <View style={[card, { padding: 20 }]}>
              {/* PAS `selectable` : le menu système copiait la clé sans passer par copySecret. */}
              <Text style={{ fontFamily: monoFont, fontSize: 17, lineHeight: 27, letterSpacing: 0.4, color: colors.text, textAlign: 'center' }}>{pk}</Text>
            </View>
            <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 12, padding: 16, borderRadius: 14, backgroundColor: colors.surface2 }}>
              <Icon name="warning" size={18} color={colors.text} />
              <Text style={{ flex: 1, fontSize: 13.5, lineHeight: 19, color: colors.textSecondary }}>{t('pkVsPhraseNote')}</Text>
            </View>
          </>
        ) : (
          <>
            <View style={{ alignItems: 'center', gap: 10, paddingTop: 8 }}>
              <Text style={{ fontSize: 26, lineHeight: 32, fontFamily: fonts.bold, color: colors.text, textAlign: 'center' }}>{title}</Text>
              <Text style={{ fontSize: 14.5, lineHeight: 20, color: colors.textSecondary, textAlign: 'center', maxWidth: 340 }}>{isPk ? t('pkImportedConfirm') : t('confirmIdentityPk')}</Text>
            </View>
            {isPk ? null : network}
            {/* La clé, masquée : là où elle apparaîtra une fois l'identité confirmée. */}
            <View style={[card, { paddingVertical: 30, paddingHorizontal: 20, gap: 18, alignItems: 'center', overflow: 'hidden' }]}>
              {[0, 1, 2, 3].map((r) => (
                <View key={r} style={{ flexDirection: 'row', gap: 6 }}>
                  {Array.from({ length: r === 3 ? 12 : 22 }, (_, i) => (
                    <View key={i} style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: colors.textTertiary, opacity: 0.45 }} />
                  ))}
                </View>
              ))}
              <View style={{ position: 'absolute', top: 0, bottom: 0, left: 0, right: 0, alignItems: 'center', justifyContent: 'center' }}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, height: 40, paddingHorizontal: 16, borderRadius: 20, backgroundColor: colors.surface2, borderWidth: 1, borderColor: colors.border }}>
                  <Icon name="eyeOff" size={17} color={colors.text} />
                  <Text style={{ fontSize: 14, fontFamily: fonts.semibold, color: colors.text }}>{t('nobodyElseSee')}</Text>
                </View>
              </View>
            </View>
            <View style={[card, { paddingVertical: 4 }]}>
              {WARN.map((w, i) => (
                <View key={w.text} style={{ flexDirection: 'row', alignItems: 'center', gap: 14, paddingVertical: 14, paddingHorizontal: 16, borderTopWidth: i ? 1 : 0, borderTopColor: colors.border }}>
                  <View style={{ width: 42, height: 42, borderRadius: 21, backgroundColor: colors.surface2, alignItems: 'center', justifyContent: 'center' }}>
                    <Icon name={w.icon} size={19} color={colors.text} />
                  </View>
                  <Text style={{ flex: 1, fontSize: 15, lineHeight: 21, color: colors.text }}>{w.text}</Text>
                </View>
              ))}
            </View>
            <KPressable onPress={() => { haptic.selection(); setAgree((a) => !a); }} noScale accessibilityRole="checkbox" accessibilityState={{ checked: agree }} style={{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 4 }}>
              <View style={{ width: 26, height: 26, borderRadius: 8, borderWidth: agree ? 0 : 1.5, borderColor: colors.textTertiary, backgroundColor: agree ? colors.text : 'transparent', alignItems: 'center', justifyContent: 'center' }}>
                {agree ? <Icon name="check" size={16} color={colors.bg} /> : null}
              </View>
              <Text style={{ flex: 1, fontSize: 14.5, lineHeight: 20, color: colors.text }}>{t('pkUnderstand')}</Text>
            </KPressable>
          </>
        )}
      </ScrollView>

      <View style={{ paddingHorizontal: 16, paddingTop: 10, paddingBottom: insets.bottom + 12 }}>
        {pk ? (
          <Button label={t('copyKey')} icon="copy" onPress={async () => { await copySecret(pk); toast.success(t('copied'), t('pkCopiedBody')); }} />
        ) : (
          <Button label={t('revealAction')} icon="eye" disabled={!agree} onPress={() => setConfirming(true)} />
        )}
      </View>

      <ConfirmUnlock
        visible={confirming}
        title={t('revealPkSheet')}
        subtitle={t('nobodyElseSee')}
        perform={perform}
        onDone={() => setConfirming(false)}
        onCancel={() => setConfirming(false)}
      />
    </View>
  );
}
