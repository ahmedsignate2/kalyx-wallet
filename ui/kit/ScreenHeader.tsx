import { useT } from "../../lib/settingsStore";
/**
 * En-tête d'écran Kalyx — rangée de 56 sous la barre d'état. Même gabarit que
 * les écrans refaits (2026-12) : retour dans un disque plein à gauche, titre
 * centré, action à droite (ou un vide de même largeur pour garder le centre).
 * Remplace l'en-tête natif (désactivé globalement dans app/_layout.tsx).
 */
import React from 'react';
import { View, Text as RNText } from 'react-native';
import { router } from 'expo-router';
import { Pressable as KPressable } from './Pressable';
import { Icon } from '../icon';
import { fonts, useTheme } from '../theme';

export function ScreenHeader({ title, right, onBack, fallback = '/home' }: { title?: string; right?: React.ReactNode; onBack?: () => void; /** Route si aucun écran précédent. */ fallback?: string }) {
  const t = useT();
  const { colors } = useTheme();
  const back = onBack ?? (() => (router.canGoBack() ? router.back() : router.replace(fallback as never)));
  return (
    <View style={{ height: 56, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
      <KPressable onPress={back} haptic="light" accessibilityRole="button" accessibilityLabel={t('back')} style={{ width: 48, height: 48, borderRadius: 24, backgroundColor: colors.surface2, alignItems: 'center', justifyContent: 'center' }}>
        <Icon name="back" size={24} color={colors.text} />
      </KPressable>
      {title ? (
        <RNText numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75} style={{ position: 'absolute', left: 60, right: 60, textAlign: 'center', fontSize: 19, lineHeight: 26, fontFamily: fonts.bold, color: colors.text }}>{title}</RNText>
      ) : null}
      {right ?? <View style={{ width: 48 }} />}
    </View>
  );
}
