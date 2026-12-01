/**
 * LIQUID GLASS (2026-12) — pastilles de filtre et menu de choix du Marché.
 *
 * Verre sans flou natif (pas de dépendance ajoutée) : fond translucide, reflet
 * en dégradé sur le haut, liseré lumineux d'un pixel et ombre douce. Le menu
 * flotte au-dessus d'un voile, avec les mêmes matières.
 */
import type { ReactNode } from 'react';
import { View, StyleSheet } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import Animated, { FadeIn, FadeInDown } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTheme } from './theme';
import { Icon, type IconName } from './icon';
import { Text, LogoImage, Pressable as KPressable } from './kit';
import { SafeModal } from './kit/SafeModal';
import { fontFamily } from './tokens';
import { haptic } from '../lib/haptics';

export function useGlass() {
  const { mode } = useTheme();
  const dark = mode === 'dark';
  return {
    fill: dark ? 'rgba(255,255,255,0.07)' : 'rgba(255,255,255,0.72)',
    sheen: (dark ? ['rgba(255,255,255,0.16)', 'rgba(255,255,255,0.02)'] : ['rgba(255,255,255,0.95)', 'rgba(255,255,255,0.35)']) as [string, string],
    rim: dark ? 'rgba(255,255,255,0.16)' : 'rgba(0,0,0,0.08)',
    glint: dark ? 'rgba(255,255,255,0.38)' : 'rgba(255,255,255,1)',
    // Sans flou natif, un panneau translucide laisse lire la liste derrière : fond plein, le verre vient du reflet et du liseré.
    panel: dark ? '#1C1C1E' : '#FAFAFC',
    shadow: dark ? '#000' : 'rgba(0,0,0,0.5)',
  };
}

/** Matière verre : dégradé, liseré et reflet, derrière le contenu. */
export function GlassSkin({ r }: { r: number }) {
  const g = useGlass();
  return (
    <>
      <LinearGradient pointerEvents="none" colors={g.sheen} start={{ x: 0, y: 0 }} end={{ x: 0, y: 1 }} style={[StyleSheet.absoluteFill, { borderRadius: r }]} />
      <View pointerEvents="none" style={[StyleSheet.absoluteFill, { borderRadius: r, borderWidth: 1, borderColor: g.rim }]} />
      <View pointerEvents="none" style={{ position: 'absolute', top: 1, left: r * 0.6, right: r * 0.6, height: 1, borderRadius: 1, backgroundColor: g.glint, opacity: 0.7 }} />
    </>
  );
}

export function GlassPill({ icon, label, onPress, active }: { icon: IconName; label: string; onPress: () => void; /** Filtre différent du réglage par défaut. */ active?: boolean }) {
  const { colors } = useTheme();
  const g = useGlass();
  return (
    <KPressable
      onPress={onPress}
      haptic="light"
      accessibilityRole="button"
      accessibilityLabel={label}
      style={{ height: 44, borderRadius: 22, paddingHorizontal: 16, backgroundColor: g.fill, flexDirection: 'row', alignItems: 'center', gap: 8, shadowColor: g.shadow, shadowOpacity: 0.18, shadowRadius: 12, shadowOffset: { width: 0, height: 4 }, elevation: 2 }}
    >
      <GlassSkin r={22} />
      <Icon name={icon} size={19} color={active ? colors.text : colors.textSecondary} />
      <Text numberOfLines={1} style={{ fontSize: 16, fontFamily: fontFamily.bold, color: colors.text }}>{label}</Text>
      <Icon name="caretUpDown" size={15} color={colors.text} />
      {active ? <View pointerEvents="none" style={{ position: 'absolute', top: 7, right: 9, width: 7, height: 7, borderRadius: 4, backgroundColor: colors.text }} /> : null}
    </KPressable>
  );
}

export type GlassOption<K extends string> = { key: K; label: string; icon?: IconName; /** Logo distant ou embarqué (réseau, marque). */ logo?: string; hint?: string };

export function GlassMenu<K extends string>({ visible, title, options, value, onSelect, onClose, footer }: { visible: boolean; title: string; options: GlassOption<K>[]; value: K; onSelect: (k: K) => void; onClose: () => void; footer?: ReactNode }) {
  const { colors, mode } = useTheme();
  const g = useGlass();
  const insets = useSafeAreaInsets();
  if (!visible) return null;
  return (
    <SafeModal visible transparent animationType="none" statusBarTranslucent onRequestClose={onClose}>
      <Animated.View entering={FadeIn.duration(160)} style={[StyleSheet.absoluteFill, { backgroundColor: mode === 'dark' ? 'rgba(0,0,0,0.5)' : 'rgba(0,0,0,0.22)' }]}>
        <KPressable noScale onPress={onClose} accessibilityLabel={title} style={StyleSheet.absoluteFill}>
          <View />
        </KPressable>
      </Animated.View>
      <View pointerEvents="box-none" style={{ flex: 1, justifyContent: 'flex-end', paddingHorizontal: 10, paddingBottom: Math.max(insets.bottom, 10) + 6 }}>
        <Animated.View entering={FadeInDown.springify().damping(18).stiffness(220)} style={{ borderRadius: 30, backgroundColor: g.panel, padding: 8, shadowColor: '#000', shadowOpacity: 0.35, shadowRadius: 30, shadowOffset: { width: 0, height: 12 }, elevation: 12 }}>
          <GlassSkin r={30} />
          <Text style={{ fontSize: 13.5, fontFamily: fontFamily.bold, color: colors.textSecondary, paddingHorizontal: 14, paddingTop: 10, paddingBottom: 6 }}>{title}</Text>
          {options.map((o) => {
            const on = o.key === value;
            return (
              <KPressable
                key={o.key}
                noScale
                onPress={() => { haptic.selection(); onSelect(o.key); onClose(); }}
                accessibilityRole="radio"
                accessibilityState={{ selected: on }}
                accessibilityLabel={o.label}
                style={{ height: 52, borderRadius: 22, paddingHorizontal: 14, flexDirection: 'row', alignItems: 'center', gap: 12, backgroundColor: on ? (mode === 'dark' ? 'rgba(255,255,255,0.10)' : 'rgba(0,0,0,0.05)') : 'transparent' }}
              >
                {o.logo ? <LogoImage uri={o.logo} size={30} /> : o.icon ? <Icon name={o.icon} size={20} color={colors.text} /> : null}
                <Text numberOfLines={1} style={{ flex: 1, fontSize: 16.5, fontFamily: on ? fontFamily.bold : fontFamily.medium, color: colors.text }}>{o.label}</Text>
                {o.hint ? <Text style={{ fontSize: 14, color: colors.textSecondary }}>{o.hint}</Text> : null}
                {on ? <Icon name="check" size={20} color={colors.text} /> : null}
              </KPressable>
            );
          })}
          {footer}
        </Animated.View>
      </View>
    </SafeModal>
  );
}
