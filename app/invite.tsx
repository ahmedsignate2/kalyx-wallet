/**
 * Inviter des amis : partage simple de Kalyx (message + lien), via le partage
 * natif. PAS de programme de parrainage ni de récompense — juste faire découvrir
 * l'app. On n'affiche donc aucun « code de parrainage » (ce serait un mécanisme
 * factice sans backend d'attribution).
 */
import { Pressable as KPressable, Button, Screen } from '../ui/kit';
import QRCode from 'react-native-qrcode-svg';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { HeadRound } from '../ui/TabHeader';
import { KalyxLogo } from '../ui/KalyxLogo';
import { View, Text, Share } from 'react-native';
import { Stack, router } from 'expo-router';
import * as Clipboard from 'expo-clipboard';
import { Icon, type IconName } from '../ui/icon';
import { fonts, useTheme } from '../ui/theme';
import { toast } from '../lib/toast';
import { useT } from '../lib/settingsStore';
import { DOWNLOAD_URL } from '../lib/appLinks';

// Lien évolutif (jamais un store précis en dur) : kalyxwallet.com/download
// détecte l'appareil et redirige vers le bon store, cf. web/lib/stores.ts.
const INVITE_LINK = DOWNLOAD_URL;

export default function Invite() {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const t = useT();
  const REASONS: { icon: IconName; text: string }[] = [
    { icon: 'security', text: t('inviteReason1') },
    { icon: 'exchange', text: t('inviteReason2') },
    { icon: 'dapps', text: t('inviteReason3') },
    { icon: 'nft', text: t('inviteReason4') },
  ];

  const onShare = async () => {
    try {
      await Share.share({ message: t('shareMessage').replace('{link}', INVITE_LINK) });
    } catch {
      // annulé par l'utilisateur — rien à faire
    }
  };
  const copyLink = async () => {
    await Clipboard.setStringAsync(INVITE_LINK);
    toast.success(t('copied'), t('linkCopied'));
  };

  return (
    <>
      <Stack.Screen options={{ headerShown: false }} />
      <Screen scene="none" footer={
        // Partager / Copier, fixés en bas (comme Recevoir).
        <View style={{ flexDirection: 'row', gap: 10, paddingHorizontal: 16, paddingTop: 10, paddingBottom: insets.bottom + 12, backgroundColor: colors.bg }}>
          <Button label={t('copyLink')} icon="copy" variant="secondary" style={{ flex: 1 }} onPress={copyLink} />
          <Button label={t('shareKalyx')} icon="share" style={{ flex: 1.3 }} onPress={onShare} />
        </View>
      }>
      {/* En-tête commun : retour, titre centré. */}
      <View style={{ height: 56, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
        <HeadRound icon="back" label={t('back')} onPress={() => (router.canGoBack() ? router.back() : router.replace('/home'))} />
        <Text numberOfLines={1} style={{ position: 'absolute', left: 60, right: 60, textAlign: 'center', fontSize: 21, lineHeight: 28, fontFamily: fonts.bold, color: colors.text }}>{t('inviteFriends')}</Text>
        <View style={{ width: 48 }} />
      </View>

      {/* Le lien de téléchargement en QR : un ami le scanne sur ton écran. */}
      <View style={{ alignItems: 'center', gap: 14 }}>
        <Text style={{ fontSize: 26, lineHeight: 32, fontFamily: fonts.bold, letterSpacing: -0.5, color: colors.text, textAlign: 'center' }}>{t('discoverKalyx')}</Text>
        <Text style={{ fontSize: 15, lineHeight: 21, color: colors.textSecondary, textAlign: 'center', maxWidth: 320 }}>{t('shareWithFriends')}</Text>
        <View style={{ padding: 18, backgroundColor: '#FFFFFF', borderRadius: 32, borderWidth: 1, borderColor: colors.border, marginTop: 4 }}>
          <QRCode value={INVITE_LINK} size={200} ecl="H" backgroundColor="#FFFFFF" color="#000000" />
          <View pointerEvents="none" style={{ position: 'absolute', left: 0, right: 0, top: 0, bottom: 0, alignItems: 'center', justifyContent: 'center' }}>
            <View style={{ backgroundColor: '#FFFFFF', borderRadius: 30, padding: 6 }}>
              <KalyxLogo size={44} color="#000000" />
            </View>
          </View>
        </View>
        <KPressable onPress={copyLink} haptic="light" accessibilityRole="button" accessibilityLabel={t('copyLink')} style={{ flexDirection: 'row', alignItems: 'center', gap: 8, height: 40, paddingHorizontal: 16, borderRadius: 20, backgroundColor: colors.surface1, borderWidth: 1, borderColor: colors.border }}>
          <Text style={{ fontSize: 14.5, fontFamily: fonts.semibold, color: colors.text }}>{INVITE_LINK.replace(/^https:\/\//, '')}</Text>
          <Icon name="copy" size={15} color={colors.textSecondary} />
        </KPressable>
      </View>

      {/* Pourquoi ils vont aimer : une carte arrondie, une ligne par raison. */}
      <View style={{ borderRadius: 28, backgroundColor: colors.surface1, borderWidth: 1, borderColor: colors.border, paddingHorizontal: 16, paddingVertical: 4 }}>
        {REASONS.map((r, i) => (
          <View key={r.text} style={{ flexDirection: 'row', alignItems: 'center', gap: 14, minHeight: 62, borderTopWidth: i > 0 ? 1 : 0, borderTopColor: colors.border }}>
            <View style={{ width: 40, height: 40, borderRadius: 20, backgroundColor: colors.surface2, alignItems: 'center', justifyContent: 'center' }}>
              <Icon name={r.icon} size={19} color={colors.text} />
            </View>
            <Text style={{ flex: 1, fontSize: 15, lineHeight: 21, fontFamily: fonts.semibold, color: colors.text }}>{r.text}</Text>
          </View>
        ))}
      </View>
    </Screen>
    </>
  );
}
