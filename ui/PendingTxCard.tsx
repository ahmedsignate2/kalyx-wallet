/**
 * La carte « Envoi en cours » de l'accueil, au-dessus des jetons.
 *
 * Un cercle qui se remplit (au rythme habituel du réseau : quelques secondes
 * sur Solana, une dizaine de minutes sur Bitcoin), le montant, et le temps
 * écoulé. À la confirmation, le cercle se ferme et la coche apparaît ; la carte
 * s'efface seule 5 s après. Un échec reste (30 min au plus) ; un appui ouvre
 * l'Historique et l'efface. Pas de son, pas de vibration, pas de fenêtre.
 */
import { useEffect, useState } from 'react';
import { View } from 'react-native';
import { router } from 'expo-router';
import Svg, { Circle } from 'react-native-svg';
import Animated, { Easing, FadeInDown, FadeOut, LinearTransition, useAnimatedProps, useReducedMotion, useSharedValue, withTiming } from 'react-native-reanimated';
import { Pressable as KPressable, Text } from './kit';
import { Icon } from './icon';
import { useTheme } from './theme';
import { fontFamily } from './tokens';
import { useT } from '../lib/settingsStore';
import { usePendingTx, visibleTx, DONE_VISIBLE_MS, FAILED_VISIBLE_MS, type TrackedTx } from '../lib/pendingTx';

const AnimatedCircle = Animated.createAnimatedComponent(Circle);
const SIZE = 48;
const STROKE = 2.5;
const R = (SIZE - STROKE) / 2;
const C = 2 * Math.PI * R;

/** Durée habituelle d'une confirmation, en secondes : le cercle avance à ce rythme. */
function expectedSec(chainId: string): number {
  if (chainId.startsWith('bitcoin')) return 600;
  if (chainId.startsWith('solana')) return 6;
  if (chainId.startsWith('ton')) return 12;
  if (chainId === 'ethereum') return 15;
  return 8; // L2 et autres EVM
}

/** Avance du cercle : rapide au début, jamais pleine avant la confirmation. */
export function ringProgress(elapsedSec: number, chainId: string): number {
  return 0.92 * (1 - Math.exp(-elapsedSec / expectedSec(chainId)));
}

export function formatElapsed(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), r = s % 60;
  const mm = String(m).padStart(2, '0'), ss = String(r).padStart(2, '0');
  return h ? `${h}:${mm}:${ss}` : `${mm}:${ss}`;
}

/** La transaction à montrer maintenant (re-rendu quand elle doit s'effacer). */
export function useVisibleTx(): TrackedTx | null {
  const items = usePendingTx((s) => s.items);
  const [, tick] = useState(0);
  const tx = visibleTx(items);
  useEffect(() => {
    if (!tx || tx.status === 'pending') return;
    const left = (tx.doneAt ?? tx.at) + (tx.status === 'confirmed' ? DONE_VISIBLE_MS : FAILED_VISIBLE_MS) - Date.now();
    const id = setTimeout(() => tick((n) => n + 1), Math.max(0, left) + 50);
    return () => clearTimeout(id);
  }, [tx]);
  return tx;
}

export function PendingTxCard({ tx, hideAmount }: { tx: TrackedTx; hideAmount: boolean }) {
  const { colors } = useTheme();
  const t = useT();
  const reduced = useReducedMotion();
  const pending = tx.status === 'pending';
  const failed = tx.status === 'failed' || tx.status === 'expired';
  const swap = tx.kind === 'swap';

  // Le chrono avance chaque seconde tant que c'est en cours, puis se fige.
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    if (!pending) return;
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, [pending]);
  const end = pending ? now : Math.min(tx.doneAt ?? now, now);
  const elapsed = (end - tx.at) / 1000;

  const target = pending ? ringProgress(elapsed, tx.chainId) : 1;
  const progress = useSharedValue(reduced ? target : 0);
  useEffect(() => {
    progress.value = reduced ? target : withTiming(target, { duration: pending ? 1000 : 500, easing: pending ? Easing.linear : Easing.out(Easing.cubic) });
  }, [target, pending, reduced, progress]);
  const arc = useAnimatedProps(() => ({ strokeDashoffset: C * (1 - progress.value) }));

  const ring = failed ? colors.warning : tx.status === 'confirmed' ? colors.up : colors.text;
  const title = hideAmount ? t(swap ? 'actionSwap' : 'actionSend') : tx.short;
  const sub =
    pending ? t(swap ? 'pillSwapping' : 'pillSending') + '…'
    : tx.status === 'confirmed' ? t(swap ? 'pillSwapped' : 'pillSent')
    : t('pillFailed');
  const open = () => {
    if (!pending) usePendingTx.getState().dismiss(tx.hash);
    router.push('/history');
  };

  return (
    <Animated.View entering={reduced ? undefined : FadeInDown.duration(260)} exiting={reduced ? undefined : FadeOut.duration(220)} layout={reduced ? undefined : LinearTransition.duration(220)}>
      <KPressable onPress={open} accessibilityRole="button" accessibilityLabel={`${title}, ${sub}`}
        style={{ flexDirection: 'row', alignItems: 'center', gap: 14, padding: 14, borderRadius: 16, backgroundColor: colors.surface1, borderWidth: 1, borderColor: colors.border }}>
        <View style={{ width: SIZE, height: SIZE, alignItems: 'center', justifyContent: 'center' }}>
          <Svg width={SIZE} height={SIZE} style={{ position: 'absolute', transform: [{ rotate: '-90deg' }] }}>
            <Circle cx={SIZE / 2} cy={SIZE / 2} r={R} stroke={colors.border} strokeWidth={STROKE} fill="none" />
            <AnimatedCircle animatedProps={arc} cx={SIZE / 2} cy={SIZE / 2} r={R} stroke={ring} strokeWidth={STROKE} fill="none" strokeLinecap="round" strokeDasharray={`${C} ${C}`} />
          </Svg>
          <Icon name={failed ? 'alert' : tx.status === 'confirmed' ? 'check' : swap ? 'arrowsDownUp' : 'arrowUpRight'} size={20} color={failed ? colors.warning : tx.status === 'confirmed' ? colors.up : colors.text} />
        </View>
        <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
          <Text numberOfLines={1} style={{ fontSize: 16, lineHeight: 21, fontFamily: fontFamily.bold, color: colors.text }}>{title}</Text>
          <Text numberOfLines={1} style={{ fontSize: 13.5, lineHeight: 18, color: colors.textSecondary }}>{sub}</Text>
        </View>
        <Text style={{ fontSize: 16, lineHeight: 21, fontFamily: fontFamily.bold, color: colors.text, fontVariant: ['tabular-nums'] }}>{formatElapsed(elapsed)}</Text>
      </KPressable>
    </Animated.View>
  );
}
