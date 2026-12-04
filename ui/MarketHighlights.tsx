/**
 * Deux grandes cartes de prix en tête du Marché (BTC, ETH) : prix, variation 24 h,
 * et la courbe 7 jours remplie, qui se dessine à l'ouverture. Un appui ouvre la fiche.
 */
import { useEffect, useState } from 'react';
import { View, Text, Image } from 'react-native';
import { router } from 'expo-router';
import Svg, { Defs, LinearGradient, Path, Stop } from 'react-native-svg';
import Animated, { Easing, useAnimatedProps, useReducedMotion, useSharedValue, withTiming } from 'react-native-reanimated';
import { Pressable as KPressable } from './kit';
import { fonts, useTheme } from './theme';
import { useSettings, fiatSymbol } from '../lib/settingsStore';
import { formatFiat, getMarketsByIds, peekMarketsByIds, type MarketCoin } from '../src';

const AnimatedPath = Animated.createAnimatedComponent(Path);
const IDS = ['bitcoin', 'ethereum'];

function Spark({ points, up, width, height }: { points: number[]; up: boolean; width: number; height: number }) {
  const { colors } = useTheme();
  const reduced = useReducedMotion();
  const progress = useSharedValue(reduced ? 1 : 0);
  const step = Math.max(1, Math.floor(points.length / 36));
  const pts = points.filter((_, i) => i % step === 0);
  const min = Math.min(...pts), max = Math.max(...pts), span = max - min || 1;
  const xy = pts.map((v, i) => [(i / Math.max(1, pts.length - 1)) * width, 3 + (1 - (v - min) / span) * (height - 6)] as const);
  const line = xy.map(([x, y], i) => `${i ? 'L' : 'M'}${x.toFixed(1)} ${y.toFixed(1)}`).join(' ');
  const len = xy.reduce((a, [x, y], i) => (i ? a + Math.hypot(x - xy[i - 1][0], y - xy[i - 1][1]) : 0), 0) || 1;
  useEffect(() => {
    if (reduced || width === 0) return;
    progress.value = 0;
    progress.value = withTiming(1, { duration: 900, easing: Easing.out(Easing.cubic) });
  }, [reduced, width, progress]);
  const lineProps = useAnimatedProps(() => ({ strokeDashoffset: len * (1 - progress.value) }), [len]);
  const areaProps = useAnimatedProps(() => ({ opacity: progress.value }));
  const c = up ? colors.up : colors.down;
  const id = `mh${up ? 'u' : 'd'}`;
  if (pts.length < 2 || width === 0) return <View style={{ height }} />;
  return (
    <Svg width={width} height={height}>
      <Defs>
        <LinearGradient id={id} x1="0" y1="0" x2="0" y2="1"><Stop offset="0" stopColor={c} stopOpacity={0.25} /><Stop offset="1" stopColor={c} stopOpacity={0} /></LinearGradient>
      </Defs>
      <AnimatedPath animatedProps={areaProps} d={`${line} L${width} ${height} L0 ${height} Z`} fill={`url(#${id})`} />
      <AnimatedPath animatedProps={lineProps} d={line} stroke={c} strokeWidth={2} fill="none" strokeLinejoin="round" strokeLinecap="round" strokeDasharray={`${len} ${len}`} />
    </Svg>
  );
}

function PriceCard({ coin, fiat }: { coin: MarketCoin; fiat: string }) {
  const { colors } = useTheme();
  const [w, setW] = useState(0);
  const up = (coin.change24h ?? 0) >= 0;
  return (
    <KPressable onPress={() => router.push(`/token/${coin.id}`)} haptic="light" accessibilityRole="button" accessibilityLabel={coin.name}
      style={{ flex: 1, borderRadius: 18, padding: 14, gap: 6, backgroundColor: colors.surface1, borderWidth: 1, borderColor: colors.border, overflow: 'hidden' }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
        <Text style={{ fontSize: 13.5, fontFamily: fonts.semibold, color: colors.textSecondary }}>{`${coin.symbol}-${fiat.toUpperCase()}`}</Text>
        {coin.image ? <Image source={{ uri: coin.image }} style={{ width: 22, height: 22, borderRadius: 11 }} /> : null}
      </View>
      <Text numberOfLines={1} adjustsFontSizeToFit style={{ fontSize: 22, lineHeight: 28, fontFamily: fonts.bold, color: colors.text, fontVariant: ['tabular-nums'] }}>{`${formatFiat(coin.price)} ${fiatSymbol(fiat)}`}</Text>
      <Text style={{ fontSize: 13, fontFamily: fonts.semibold, color: up ? colors.up : colors.down }}>{`${up ? '▲' : '▼'} ${Math.abs(coin.change24h ?? 0).toFixed(2).replace('.', ',')} %`}</Text>
      <View style={{ marginHorizontal: -14, marginBottom: -14, marginTop: 4 }} onLayout={(e) => setW(e.nativeEvent.layout.width)}>
        <Spark points={coin.sparkline ?? []} up={up} width={w} height={64} />
      </View>
    </KPressable>
  );
}

export function MarketHighlights() {
  const fiat = useSettings((s) => s.fiat);
  const vs = fiat.toLowerCase();
  const [coins, setCoins] = useState<MarketCoin[] | undefined>(() => peekMarketsByIds(vs, IDS));
  useEffect(() => {
    let alive = true;
    getMarketsByIds(vs, IDS).then((c) => { if (alive) setCoins(c); }).catch(() => {});
    return () => { alive = false; };
  }, [vs]);
  const list = IDS.map((id) => coins?.find((c) => c.id === id)).filter((c): c is MarketCoin => !!c);
  if (list.length < 2) return null;
  return (
    <View style={{ flexDirection: 'row', gap: 10 }}>
      {list.map((c) => <PriceCard key={c.id} coin={c} fiat={fiat} />)}
    </View>
  );
}
