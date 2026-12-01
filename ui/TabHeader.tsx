/**
 * EN-TÊTE DES ONGLETS (style A, 2026-12) — le même partout : l'avatar (qui
 * ouvre le tiroir) ou une flèche de retour, le titre en 30 gras, puis des
 * boutons ronds de 40 à droite.
 */
import type { ReactNode } from 'react';
import { View } from 'react-native';
import { router } from 'expo-router';
import { useT } from '../lib/settingsStore';
import { haptic } from '../lib/haptics';
import { useTheme } from './theme';
import { Icon, type IconName } from './icon';
import { Text, Pressable as KPressable } from './kit';
import { WalletAvatar } from './avatarArt';
import { fontFamily } from './tokens';
import { useProfileDrawer } from './ProfileDrawer';

export function HeadRound({ icon, label, onPress, dot, disabled }: { icon: IconName; label: string; onPress: () => void; dot?: string; disabled?: boolean }) {
  const { colors } = useTheme();
  return (
    <KPressable onPress={onPress} disabled={disabled} haptic="light" accessibilityRole="button" accessibilityLabel={label} style={{ width: 40, height: 40, borderRadius: 20, backgroundColor: colors.surface2, alignItems: 'center', justifyContent: 'center', opacity: disabled ? 0.4 : 1 }}>
      <Icon name={icon} size={20} color={colors.text} />
      {dot ? <View pointerEvents="none" style={{ position: 'absolute', top: 3, right: 3, width: 10, height: 10, borderRadius: 5, borderWidth: 2, borderColor: colors.bg, backgroundColor: dot }} /> : null}
    </KPressable>
  );
}

export function TabHeader({ title, right, back, subtitle }: { title: string; right?: ReactNode; /** Écran poussé : flèche de retour au lieu de l'avatar. */ back?: boolean; subtitle?: string }) {
  const t = useT();
  const { colors } = useTheme();
  const open = useProfileDrawer((s) => s.setOpen);
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 48 }}>
      {back ? (
        <HeadRound icon="back" label={t('back')} onPress={() => (router.canGoBack() ? router.back() : router.replace('/home'))} />
      ) : (
        <KPressable onPress={() => { haptic.light(); open(true); }} accessibilityLabel={t('settings')} style={{ width: 42, height: 42, alignItems: 'center', justifyContent: 'center' }}>
          <WalletAvatar size={42} />
        </KPressable>
      )}
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text numberOfLines={1} style={{ fontSize: 30, lineHeight: 36, fontFamily: fontFamily.bold, letterSpacing: -0.6, color: colors.text }}>{title}</Text>
        {subtitle ? <Text numberOfLines={1} style={{ fontSize: 12.5, lineHeight: 16, color: colors.textSecondary, marginTop: -2 }}>{subtitle}</Text> : null}
      </View>
      {right ? <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>{right}</View> : null}
    </View>
  );
}
