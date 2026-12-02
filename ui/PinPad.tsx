/**
 * Saisie de PIN : anneau de progression + pavé numérique, retour haptique par
 * touche, secousse à l'erreur.
 *
 * Nettoyé à l'étape 2 (docs/08 §18, §7.2) :
 *  - les touches étaient dessinées avec un LinearGradient « pour le volume ».
 *    Un dégradé décoratif est précisément ce que le §18 interdit : le relief
 *    vient du contraste de la surface, pas d'une fausse lumière peinte dessus ;
 *  - un composant `Dot` et ses trois variables de taille étaient calculés à
 *    chaque rendu sans jamais être affichés — l'anneau les avait remplacés.
 *    Code mort supprimé ;
 *  - la touche s'enfonce au RESSORT au lieu de sauter d'un état à l'autre, et
 *    respecte « réduire les animations » ;
 *  - alias de thème hérités (`glassBorder`, `accent`) remplacés par les tokens.
 *
 * `expectedLength` connu → auto-validation quand c'est plein ; sinon l'appelant
 * valide via un bouton.
 *
 * Les deux `Pressable` de ce fichier sont VOLONTAIREMENT ceux de React Native et
 * non ceux du kit : `Key` implémente son propre enfoncement (valeur partagée +
 * ressort + changement de fond) et sa propre haptique de sélection. Passer par
 * le kit superposerait un second scale au premier. C'est le cas que la doctrine
 * prévoit explicitement pour AmountKeypad et HoldButton.
 */
import React, { useCallback, useEffect, useRef } from 'react';
import { Animated, Pressable, Text, View, useWindowDimensions } from 'react-native';
import Reanimated, { ZoomIn, useAnimatedStyle, useReducedMotion, useSharedValue, withSpring, withTiming } from 'react-native-reanimated';
import { haptic } from '../lib/haptics';
import { fonts, spacing, useTheme } from './theme';
import { Icon } from './icon';
import { useT } from '../lib/settingsStore';
import { springs, durations } from './tokens';

const KEYS = ['1', '2', '3', '4', '5', '6', '7', '8', '9'];
/** Taille d'une touche et espacement : le pavé fait 4 rangées = 4×KEY + 3×GAP = 324 px. */
export const PIN_KEY = 82;
export const PIN_GAP = spacing(1.5);
const KEY = PIN_KEY;

export function PinPad({
  value,
  onChange,
  minLength = 6,
  maxLength = 12,
  expectedLength,
  onComplete,
  disabled,
  errorSignal,
  bottomLeft,
  hideRing,
  keySize = PIN_KEY,
  ringSize = 104,
  ringLength,
}: {
  value: string;
  onChange: (v: string) => void;
  minLength?: number;
  maxLength?: number;
  /** Longueur connue du PIN → ronds exacts + auto-validation. */
  expectedLength?: number;
  /** Appelé quand la saisie atteint expectedLength (auto-validation). */
  onComplete?: (v: string) => void;
  disabled?: boolean;
  /** Change de valeur pour déclencher la secousse (ex. compteur d'erreurs). */
  errorSignal?: number;
  /** Élément en bas à gauche du pavé (rarement utilisé — bio est au-dessus). */
  bottomLeft?: React.ReactNode;
  /** L'écran affiche l'anneau lui-même (layout fixe : anneau au centre, pavé ancré en bas). */
  hideRing?: boolean;
  /**
   * Diamètre des touches. Un écran FIXE (sans défilement) le réduit quand la
   * hauteur manque, au lieu de pousser le pavé hors de l'écran.
   */
  keySize?: number;
  /** Diamètre de l'anneau de progression. */
  ringSize?: number;
  /**
   * Longueur qui REMPLIT l'anneau quand elle n'est pas connue d'avance (nouveau
   * PIN : le minimum). Sans elle, l'anneau se remplissait sur 12 chiffres : un
   * code de 6 ne le remplissait qu'à moitié.
   */
  ringLength?: number;
}) {
  const { colors } = useTheme();
  const t = useT();
  const { width: winW } = useWindowDimensions();
  // Touches LARGES sur toute la largeur (comme iOS / Coinbase), pas de petits disques.
  const keyW = Math.max(keySize, Math.min(132, Math.floor((Math.min(winW, 480) - 32 - PIN_GAP * 2) / 3)));
  const shake = useRef(new Animated.Value(0)).current;
  const cap = expectedLength ? Math.min(expectedLength, maxLength) : maxLength;

  useEffect(() => {
    if (!errorSignal) return;
    haptic.error();
    Animated.sequence([
      Animated.timing(shake, { toValue: 10, duration: 45, useNativeDriver: true }),
      Animated.timing(shake, { toValue: -10, duration: 45, useNativeDriver: true }),
      Animated.timing(shake, { toValue: 6, duration: 45, useNativeDriver: true }),
      Animated.timing(shake, { toValue: 0, duration: 45, useNativeDriver: true }),
    ]).start();
  }, [errorSignal, shake]);

  /*
   * Validation différée (le dernier rond se remplit d'abord) : ANNULÉE si le
   * pavé disparaît (Annuler, fond) ou si un chiffre est effacé entre-temps —
   * sinon le code partait après « Annuler », ou complet après un retour arrière.
   */
  const submitTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const cancelSubmit = useCallback(() => {
    if (submitTimer.current) clearTimeout(submitTimer.current);
    submitTimer.current = null;
  }, []);
  useEffect(() => cancelSubmit, [cancelSubmit]);
  const press = (digit: string) => {
    if (disabled || value.length >= cap) return;
    haptic.selection();
    const next = value + digit;
    onChange(next);
    if (expectedLength && next.length === expectedLength) {
      cancelSubmit();
      submitTimer.current = setTimeout(() => {
        submitTimer.current = null;
        onComplete?.(next);
      }, 120);
    }
  };
  const back = () => {
    if (disabled || !value.length) return;
    haptic.selection();
    cancelSubmit();
    onChange(value.slice(0, -1));
  };

  return (
    <View style={{ alignItems: 'center', gap: spacing(2) }}>
      {/* Anneau de progression (compact : le pavé complet doit tenir sans défiler) */}
      {hideRing ? null : (
        <Animated.View style={{ transform: [{ translateX: shake }], marginVertical: spacing(1) }}>
          <PinDots length={value.length} count={expectedLength || ringLength} error={!!errorSignal && value.length === 0} />
        </Animated.View>
      )}

      {/* Pavé numérique (3 colonnes ; effacement aligné sous le 0) */}
      <View style={{ width: keyW * 3 + PIN_GAP * 2, flexDirection: 'row', flexWrap: 'wrap', gap: PIN_GAP, justifyContent: 'center' }}>
        {KEYS.map((k) => (
          <Key key={k} label={k} onPress={() => press(k)} disabled={disabled} size={keySize} width={keyW} />
        ))}
        <View style={{ width: keyW, height: keySize, alignItems: 'center', justifyContent: 'center' }}>{bottomLeft}</View>
        <Key label="0" onPress={() => press('0')} disabled={disabled} size={keySize} width={keyW} />
        <Pressable
          onPress={back}
          disabled={disabled || !value.length}
          hitSlop={6}
          accessibilityRole="button"
          accessibilityLabel={t('keypadErase')}
          style={({ pressed }) => ({ width: keyW, height: keySize, alignItems: 'center', justifyContent: 'center', opacity: pressed ? 0.5 : value.length ? 1 : 0.3 })}
        >
          <Icon name="backspace" size={30} color={colors.text} />
        </Pressable>
      </View>
    </View>
  );
}

/**
 * Points de saisie (comme Coinbase) : un point par chiffre, plein quand saisi.
 * Longueur inconnue : au moins 6 points, puis un de plus par chiffre au-delà.
 */
export function PinDots({ length, count, error }: { length: number; count?: number; error?: boolean }) {
  const { colors } = useTheme();
  const reduce = useReducedMotion();
  const n = Math.max(count || 6, length);
  return (
    <View accessibilityRole="progressbar" accessibilityValue={{ min: 0, max: n, now: length }} style={{ flexDirection: 'row', gap: 16, height: 18, alignItems: 'center', justifyContent: 'center' }}>
      {Array.from({ length: n }, (_, i) => {
        const on = i < length;
        // Un rond rempli « tombe » avec un petit rebond : on sent chaque chiffre saisi.
        return (
          <Reanimated.View
            key={`${i}-${on ? 1 : 0}`}
            entering={on && !reduce ? ZoomIn.springify().damping(14).stiffness(320) : undefined}
            style={{ width: 14, height: 14, borderRadius: 7, backgroundColor: on ? colors.text : 'transparent', borderWidth: on ? 0 : 1.5, borderColor: error ? colors.danger : colors.textTertiary }}
          />
        );
      })}
    </View>
  );
}

/** Touche du pavé : surface pleine, enfoncement au ressort. */
function Key({ label, onPress, disabled, size = KEY, width }: { label: string; onPress: () => void; disabled?: boolean; size?: number; width?: number }) {
  const { colors } = useTheme();
  const reduced = useReducedMotion();
  const pressed = useSharedValue(0);

  const style = useAnimatedStyle(() => ({
    transform: [{ scale: reduced ? 1 : 1 - pressed.value * 0.06 }],
    backgroundColor: pressed.value > 0.5 ? colors.surface2 : colors.surface1,
  }));

  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      onPressIn={() => { pressed.value = reduced ? withTiming(1, { duration: durations.micro }) : withSpring(1, springs.snappy); }}
      onPressOut={() => { pressed.value = reduced ? withTiming(0, { duration: durations.micro }) : withSpring(0, springs.snappy); }}
      accessibilityRole="button"
      accessibilityLabel={label}
    >
      <Reanimated.View
        style={[
          {
            width: width ?? size,
            height: size,
            borderRadius: Math.round(size * 0.32),
            alignItems: 'center',
            justifyContent: 'center',
          },
          style,
        ]}
      >
        {/* Touche de taille FIXE : sans plafond, le Dynamic Type maximal faisait
            déborder le chiffre du disque. 1,2 garde un gain lisible. */}
        <Text maxFontSizeMultiplier={1.2} style={{ color: colors.text, fontSize: Math.round(size * 0.44), fontFamily: fonts.medium }}>{label}</Text>
      </Reanimated.View>
    </Pressable>
  );
}
