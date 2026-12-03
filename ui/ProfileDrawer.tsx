/**
 * TIROIR DE L'AVATAR (2026-12) — ouvert depuis l'avatar de l'accueil.
 *
 * Remplace l'onglet Réglages de la barre : le profil, les wallets, la sécurité,
 * la seed phrase et l'aide tiennent dans une feuille ; la roue ouvre les
 * réglages complets. Mise en page de la maquette de navigation (variante A).
 */
import { View, ScrollView } from 'react-native';
import { router } from 'expo-router';
import * as Clipboard from 'expo-clipboard';
import { useT } from '../lib/settingsStore';
import { useWallet } from '../lib/walletStore';
import { walletDisplayName, walletPosition } from '../lib/walletNames';
import { toast } from '../lib/toast';
import { haptic } from '../lib/haptics';
import { useTheme } from './theme';
import { Icon, type IconName } from './icon';
import { Text, Pressable as KPressable, CopyGlyph, useCopyFlash } from './kit';
import { SafeModal } from './kit/SafeModal';
import { WalletAvatar } from './avatarArt';
import { fontFamily } from './tokens';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { create } from 'zustand';

/** Le tiroir est global : n'importe quel onglet l'ouvre depuis son avatar. */
export const useProfileDrawer = create<{ open: boolean; setOpen: (o: boolean) => void }>((set) => ({ open: false, setOpen: (open) => set({ open }) }));

export function ProfileDrawerHost() {
  const open = useProfileDrawer((s) => s.open);
  const setOpen = useProfileDrawer((s) => s.setOpen);
  return <ProfileDrawer visible={open} onClose={() => setOpen(false)} />;
}

const short = (a?: string) => (a && a.length > 12 ? `${a.slice(0, 6)}…${a.slice(-4)}` : a ?? '');

export function ProfileDrawer({ visible, onClose }: { visible: boolean; onClose: () => void }) {
  const t = useT();
  const { colors, mode } = useTheme();
  const insets = useSafeAreaInsets();
  const wallets = useWallet((s) => s.wallets);
  const activeId = useWallet((s) => s.activeWalletId);
  const address = useWallet((s) => s.account?.address);
  const active = wallets.find((w) => w.id === activeId);
  const nameOf = (id: string) => {
    const w = wallets.find((x) => x.id === id);
    return w ? walletDisplayName(w, walletPosition(wallets, w.id), t) : 'Kalyx';
  };
  const go = (path: string) => () => { onClose(); router.push(path as never); };
  const [copied, flashCopied] = useCopyFlash();
  const copy = async () => {
    if (!address) return;
    await Clipboard.setStringAsync(address);
    haptic.light();
    flashCopied();
    toast.success(t('addressCopied'));
  };

  const Round = ({ icon, label, onPress }: { icon: IconName; label: string; onPress: () => void }) => (
    <KPressable onPress={onPress} haptic="light" accessibilityRole="button" accessibilityLabel={label} style={{ width: 40, height: 40, borderRadius: 20, backgroundColor: colors.surface2, alignItems: 'center', justifyContent: 'center' }}>
      <Icon name={icon} size={20} color={colors.text} />
    </KPressable>
  );
  const Row = ({ icon, label, right, onPress, first }: { icon: IconName; label: string; right?: string; onPress: () => void; first?: boolean }) => (
    <KPressable noScale onPress={onPress} accessibilityRole="button" accessibilityLabel={label} style={{ height: 54, flexDirection: 'row', alignItems: 'center', gap: 12, borderTopWidth: first ? 0 : 1, borderTopColor: colors.border }}>
      <View style={{ width: 34, height: 34, borderRadius: 11, backgroundColor: colors.surface3, alignItems: 'center', justifyContent: 'center' }}>
        <Icon name={icon} size={18} color={colors.text} />
      </View>
      <Text style={{ flex: 1, fontSize: 15.5, lineHeight: 20, fontFamily: fontFamily.bold, color: colors.text }}>{label}</Text>
      {right ? <Text style={{ fontSize: 12.5, color: colors.textSecondary }}>{right}</Text> : <Icon name="chevron" size={16} color={colors.textSecondary} />}
    </KPressable>
  );

  return (
    <SafeModal visible={visible} transparent animationType="slide" statusBarTranslucent onRequestClose={onClose}>
      <View style={{ flex: 1, backgroundColor: mode === 'dark' ? 'rgba(0,0,0,0.55)' : 'rgba(0,0,0,0.3)', paddingTop: insets.top + 20, paddingHorizontal: 8, paddingBottom: Math.max(insets.bottom, 8) }}>
        <KPressable noScale onPress={onClose} accessibilityLabel={t('close')} style={{ position: 'absolute', top: 0, left: 0, right: 0, height: insets.top + 20 }}>
          <View />
        </KPressable>
        <View style={{ flex: 1, backgroundColor: colors.surface1, borderRadius: 18, borderWidth: 1, borderColor: colors.border, padding: 16, gap: 14, overflow: 'hidden' }}>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
            <Round icon="gear" label={t('settings')} onPress={go('/menu')} />
            <Round icon="close" label={t('close')} onPress={onClose} />
          </View>
          {/* Le contenu défile quand il dépasse (petit écran, grande police) ; le bouton reste en bas. */}
          <ScrollView style={{ flex: 1, marginHorizontal: -16 }} contentContainerStyle={{ gap: 14, paddingHorizontal: 16, paddingBottom: 4 }} showsVerticalScrollIndicator={false}>
          <View style={{ alignItems: 'center', gap: 6 }}>
            <WalletAvatar size={84} />
            <Text style={{ fontSize: 22, lineHeight: 28, fontFamily: fontFamily.bold, color: colors.text, marginTop: 4 }} numberOfLines={1}>{active ? nameOf(active.id) : 'Kalyx'}</Text>
            <KPressable onPress={copy} hitSlop={8} accessibilityRole="button" accessibilityLabel={t('copyAddress')} style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
              <Text style={{ fontSize: 13.5, color: colors.textSecondary }}>{short(address)}</Text>
              <CopyGlyph copied={copied} size={14} color={colors.textSecondary} />
            </KPressable>
          </View>
          <View style={{ flexDirection: 'row', gap: 8 }}>
            {([['profile', t('profile'), '/profile'], ['accounts', t('inviteFriends'), '/invite']] as const).map(([ic, label, path]) => (
              <KPressable key={path} onPress={go(path)} haptic="light" accessibilityRole="button" accessibilityLabel={label} style={{ flex: 1, height: 46, borderRadius: 23, backgroundColor: colors.surface2, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8 }}>
                <Icon name={ic} size={18} color={colors.text} />
                <Text numberOfLines={1} style={{ fontSize: 14, fontFamily: fontFamily.bold, color: colors.text }}>{label}</Text>
              </KPressable>
            ))}
          </View>
          <Text style={{ fontSize: 13, fontFamily: fontFamily.bold, color: colors.textSecondary, marginBottom: -6, marginLeft: 2 }}>{t('myWallets')}</Text>
          <View style={{ backgroundColor: colors.surface2, borderRadius: 14, paddingHorizontal: 14 }}>
            {wallets.slice(0, 4).map((w, i) => (
              <KPressable
                key={w.id}
                noScale
                onPress={async () => { haptic.selection(); if (w.id !== activeId) await useWallet.getState().setActiveWallet(w.id); onClose(); }}
                accessibilityRole="button"
                accessibilityLabel={nameOf(w.id)}
                style={{ height: 54, flexDirection: 'row', alignItems: 'center', gap: 12, borderTopWidth: i ? 1 : 0, borderTopColor: colors.border }}
              >
                <WalletAvatar walletId={w.id} size={34} />
                <Text numberOfLines={1} style={{ flex: 1, fontSize: 15.5, fontFamily: fontFamily.bold, color: colors.text }}>{nameOf(w.id)}</Text>
                {w.id === activeId ? <Icon name="check" size={18} color={colors.text} /> : <Icon name="chevron" size={16} color={colors.textSecondary} />}
              </KPressable>
            ))}
          </View>
          <View style={{ backgroundColor: colors.surface2, borderRadius: 14, paddingHorizontal: 14 }}>
            <Row first icon="security" label={t('security')} onPress={go('/security')} />
            <Row icon="lock" label={t('recoveryPhrase')} onPress={go('/reveal-phrase')} />
            <Row icon="gift" label={t('pkTitle')} onPress={go('/perks')} />
            <Row icon="support" label={t('menuSecHelp')} onPress={go('/faq')} />
          </View>
          </ScrollView>
          <KPressable onPress={go('/wallets')} haptic="light" accessibilityRole="button" accessibilityLabel={t('drawerAddWallet')} style={{ height: 54, borderRadius: 27, backgroundColor: colors.primary, alignItems: 'center', justifyContent: 'center' }}>
            <Text style={{ fontSize: 16, fontFamily: fontFamily.bold, color: colors.onPrimary }}>{t('drawerAddWallet')}</Text>
          </KPressable>
        </View>
      </View>
    </SafeModal>
  );
}
