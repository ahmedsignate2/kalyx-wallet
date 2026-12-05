/**
 * Onglet « Or » de l'accueil : XAUt0 sur Solana (voir lib/gold.ts).
 * Solde en grammes, prix du gramme, Acheter / Vendre en un appui (feuille + empreinte).
 * Sans assez de crypto : achat par carte, puis « Finaliser » d'un appui quand le SOL arrive.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { View, Text } from 'react-native';
import { router } from 'expo-router';
import Svg, { Defs, LinearGradient as SvgGradient, Path, Polygon, Stop } from 'react-native-svg';
import Animated, { Easing, useAnimatedProps, useReducedMotion, useSharedValue, withTiming } from 'react-native-reanimated';

const AnimatedPath = Animated.createAnimatedComponent(Path);
import { Button, Card, Sheet, AmountKeypad, Pressable as KPressable } from './kit';
import { Icon } from './icon';
import { ConfirmUnlock } from './ConfirmUnlock';
import { fonts, useTheme } from './theme';
import { toast } from '../lib/toast';
import { haptic } from '../lib/haptics';
import { useSettings, useT, fiatSymbol } from '../lib/settingsStore';
import { fill } from '../lib/i18n';
import { useWallet, type Unlock } from '../lib/walletStore';
import { trackTx } from '../lib/pendingTx';
import { decimalSeparator, formatFiat, isWalletError, type SwapQuote } from '../src';
import {
  OZ_IN_G, gramsOf, rawOfGrams, pickGoldSource, maxGoldBuy, goldTotalCostPct, pendingSource, quoteGold, readGoldBalances, readGoldPending, readGoldPrices, writeGoldPending,
  type GoldBalances, type GoldPending, type GoldPrices, type GoldSource,
} from '../lib/gold';

/** Touche d'or, sobre : un seul point de couleur dans un écran monochrome. */
const GOLD = '#C9A227';
const fmtG = (g: number) => (g >= 100 ? g.toFixed(1) : g >= 1 ? g.toFixed(3) : g.toFixed(4)).replace('.', ',');

export function GoldPanel() {
  const { colors } = useTheme();
  const t = useT();
  const fiat = useSettings((s) => s.fiat);
  const sym = fiatSymbol(fiat);
  const owner = useWallet((s) => (s.accounts.find((a) => a.index === s.activeAccountIndex) ?? s.accounts[0])?.solAddress ?? '');
  const [bal, setBal] = useState<GoldBalances | null>(null);
  const [prices, setPrices] = useState<GoldPrices | null>(null);
  const [pending, setPending] = useState<GoldPending | null>(null);
  const [side, setSide] = useState<'buy' | 'sell' | null>(null);
  const [finishing, setFinishing] = useState<GoldSource | null>(null);
  /** Lecture du solde ou du prix en échec (réseau) : on le dit, avec « Réessayer », au lieu de « … » sans fin. */
  const [failed, setFailed] = useState(false);
  const [retrying, setRetrying] = useState(false);

  const load = useCallback(async () => {
    if (!owner) return;
    const [b, p, pend] = await Promise.all([readGoldBalances(owner).catch(() => null), readGoldPrices(fiat).catch(() => null), readGoldPending(owner)]);
    if (b) setBal(b);
    if (p) setPrices(p);
    setFailed(!b || !p);
    setPending(pend);
  }, [owner, fiat]);
  useEffect(() => {
    void load();
    const id = setInterval(() => void load(), 30_000); // le SOL d'un achat par carte arrive en quelques minutes
    return () => clearInterval(id);
  }, [load]);

  if (!owner) return <Card><Text style={{ color: colors.textSecondary, fontSize: 14.5 }}>{t('goldNoSolana')}</Text></Card>;

  const perGram = prices ? prices.goldOz / OZ_IN_G : null;
  const grams = bal ? gramsOf(bal.gold) : null;
  const ready = pending && bal && prices ? pendingSource(pending, bal, prices) : null;

  return (
    <View style={{ gap: 12 }}>
      <Card>
        <View style={{ gap: 16 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
            <GoldNugget size={52} />
            <View style={{ flex: 1, gap: 2 }}>
              <Text style={{ fontSize: 17, fontFamily: fonts.bold, color: colors.text }}>{t('tabGold')}</Text>
              <Text style={{ fontSize: 13, color: colors.textTertiary }}>XAUt0 · Tether</Text>
            </View>
            {prices?.change24h != null ? (
              <View style={{ paddingHorizontal: 10, height: 28, borderRadius: 14, justifyContent: 'center', backgroundColor: colors.surface2 }}>
                <Text style={{ fontSize: 13.5, fontFamily: fonts.semibold, color: prices.change24h >= 0 ? colors.up : colors.down }}>
                  {`${prices.change24h >= 0 ? '+' : '−'}${Math.abs(prices.change24h).toFixed(2).replace('.', ',')} %`}
                </Text>
              </View>
            ) : null}
          </View>

          <View style={{ gap: 2 }}>
            <Text style={{ fontSize: 34, lineHeight: 40, fontFamily: fonts.bold, letterSpacing: -0.8, color: colors.text }}>{grams === null ? '…' : `${fmtG(grams)} g`}</Text>
            <Text style={{ fontSize: 15, color: colors.textSecondary }}>{grams !== null && perGram ? `≈ ${formatFiat(grams * perGram)} ${sym}` : ' '}</Text>
          </View>

          {prices && prices.spark.length > 1 ? (
            <View style={{ gap: 6 }}>
              <GoldSpark points={prices.spark} height={84} />
              <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
                <Text style={{ fontSize: 12.5, color: colors.textTertiary }}>{t('goldChart7d')}</Text>
                <Text style={{ fontSize: 12.5, fontFamily: fonts.semibold, color: colors.textSecondary }}>{perGram ? fill(t('goldPerGram'), { price: `${formatFiat(perGram)} ${sym}` }) : ''}</Text>
              </View>
            </View>
          ) : (
            <Text style={{ fontSize: 13.5, color: colors.textSecondary }}>{perGram ? fill(t('goldPerGram'), { price: `${formatFiat(perGram)} ${sym}` }) : '…'}</Text>
          )}

          {failed && (!bal || !prices) ? (
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
              <Text style={{ flex: 1, fontSize: 13.5, lineHeight: 19, color: colors.textSecondary }}>{t('goldLoadFailed')}</Text>
              <Button label={t('retry')} variant="secondary" size="sm" loading={retrying} onPress={() => { setRetrying(true); void load().finally(() => setRetrying(false)); }} />
            </View>
          ) : null}
          <View style={{ flexDirection: 'row', gap: 10 }}>
            <View style={{ flex: 1 }}><Button label={t('goldBuy')} onPress={() => setSide('buy')} disabled={!prices || !bal} /></View>
            <View style={{ flex: 1 }}><Button label={t('goldSell')} variant="secondary" onPress={() => setSide('sell')} disabled={!prices || !bal || bal.gold === 0n} /></View>
          </View>
          <Text style={{ fontSize: 12.5, lineHeight: 17, color: colors.textTertiary }}>{t('goldSub')}</Text>
        </View>
      </Card>

      {pending ? (
        <Card>
          <View style={{ gap: 12 }}>
            <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 10 }}>
              <Text style={{ flex: 1, fontSize: 14, lineHeight: 20, color: colors.textSecondary }}>{fill(t('goldPending'), { amount: `${formatFiat(pending.fiatAmount)} ${sym}` })}</Text>
              {/* Achat par carte abandonné, ou or acheté autrement : une croix l'efface, comme une bannière. */}
              <KPressable onPress={() => { haptic.selection(); setPending(null); void writeGoldPending(null); }} hitSlop={10} accessibilityRole="button" accessibilityLabel={t('close')}
                style={{ width: 28, height: 28, borderRadius: 14, backgroundColor: colors.surface2, alignItems: 'center', justifyContent: 'center' }}>
                <Icon name="close" size={14} color={colors.textSecondary} />
              </KPressable>
            </View>
            {ready ? <Button label={t('goldFinish')} onPress={() => setFinishing(ready)} /> : null}
          </View>
        </Card>
      ) : null}

      <Text style={{ fontSize: 12.5, lineHeight: 17, color: colors.textTertiary, textAlign: 'center' }}>{t('goldRisk')}</Text>

      {side && bal && prices ? (
        <GoldSheet side={side} owner={owner} bal={bal} prices={prices} onClose={() => setSide(null)} onDone={() => { setSide(null); void load(); }} />
      ) : null}

      <ConfirmUnlock
        visible={!!finishing}
        title={t('goldFinish')}
        perform={async (unlock) => {
          if (!finishing) return;
          const ok = await runGold(owner, 'buy', finishing, unlock, t);
          if (ok) await writeGoldPending(null);
          void load();
        }}
        onDone={() => setFinishing(null)}
        onCancel={() => setFinishing(null)}
      />
    </View>
  );
}

/** Pépite d'or facettée (dessin Kalyx), en SVG : nette à toute taille, sans image à charger. */
export function GoldNugget({ size }: { size: number }) {
  const { colors } = useTheme();
  return (
    <View style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: colors.surface2, alignItems: 'center', justifyContent: 'center' }}>
      <Svg width={size * 0.66} height={size * 0.66} viewBox="0 0 64 64">
        <Defs>
          <SvgGradient id="gA" x1="0" y1="0" x2="1" y2="1"><Stop offset="0" stopColor="#FFF1B8" /><Stop offset="1" stopColor="#E2B33C" /></SvgGradient>
          <SvgGradient id="gB" x1="0" y1="0" x2="1" y2="1"><Stop offset="0" stopColor="#E9BE4A" /><Stop offset="1" stopColor="#A87A12" /></SvgGradient>
          <SvgGradient id="gC" x1="0" y1="0" x2="0" y2="1"><Stop offset="0" stopColor="#B8891C" /><Stop offset="1" stopColor="#6E4E08" /></SvgGradient>
        </Defs>
        <Polygon points="14,26 30,8 46,14 54,32 46,50 26,56 10,42" fill="url(#gB)" />
        <Polygon points="14,26 30,8 46,14 34,30" fill="url(#gA)" />
        <Polygon points="34,30 46,14 54,32 46,50" fill="url(#gB)" />
        <Polygon points="10,42 14,26 34,30 26,56" fill="url(#gC)" />
        <Polygon points="26,56 34,30 46,50" fill="#8C6410" />
        <Polygon points="22,20 30,12 34,16 26,24" fill="#FFFBEA" opacity={0.75} />
      </Svg>
    </View>
  );
}

/** Courbe du prix sur 7 jours, trait doré et dégradé dessous. */
function GoldSpark({ points: raw, height }: { points: number[]; height: number }) {
  const [w, setW] = useState(0);
  const reduced = useReducedMotion();
  const progress = useSharedValue(reduced ? 1 : 0);
  // 168 points horaires : moyennés par paquets (~40 points), courbe lisible et sans dents.
  const step = Math.max(1, Math.floor(raw.length / 40));
  const points = raw.reduce<number[]>((acc, _, i) => (i % step === 0 ? [...acc, raw.slice(i, i + step).reduce((a, b) => a + b, 0) / raw.slice(i, i + step).length] : acc), []);
  const min = Math.min(...points), max = Math.max(...points), span = max - min || 1;
  const xy = points.map((v, i) => [(i / (points.length - 1)) * w, 4 + (1 - (v - min) / span) * (height - 8)] as const);
  const line = xy.map(([x, y], i) => `${i ? 'L' : 'M'}${x.toFixed(1)} ${y.toFixed(1)}`).join(' ');
  // Longueur du tracé : le trait se dessine de gauche à droite (même geste que la courbe de l'accueil).
  const len = xy.reduce((acc, [x, y], i) => (i ? acc + Math.hypot(x - xy[i - 1][0], y - xy[i - 1][1]) : 0), 0) || 1;
  useEffect(() => {
    if (w === 0 || reduced) return;
    progress.value = 0;
    progress.value = withTiming(1, { duration: 900, easing: Easing.out(Easing.cubic) });
  }, [w, reduced, progress]);
  const lineProps = useAnimatedProps(() => ({ strokeDashoffset: len * (1 - progress.value) }), [len]);
  const areaProps = useAnimatedProps(() => ({ opacity: progress.value }));
  return (
    <View style={{ height }} onLayout={(e) => setW(e.nativeEvent.layout.width)}>
      {w > 0 ? (
        <Svg width={w} height={height}>
          <Defs>
            <SvgGradient id="gs" x1="0" y1="0" x2="0" y2="1"><Stop offset="0" stopColor={GOLD} stopOpacity={0.28} /><Stop offset="1" stopColor={GOLD} stopOpacity={0} /></SvgGradient>
          </Defs>
          <AnimatedPath animatedProps={areaProps} d={`${line} L${w} ${height} L0 ${height} Z`} fill="url(#gs)" />
          <AnimatedPath animatedProps={lineProps} d={line} stroke={GOLD} strokeWidth={2.2} fill="none" strokeLinejoin="round" strokeLinecap="round" strokeDasharray={`${len} ${len}`} />
        </Svg>
      ) : null}
    </View>
  );
}

/** Devis frais puis exécution. Rend vrai si c'est passé ; les erreurs de code/biométrie remontent à la fenêtre. */
async function runGold(owner: string, side: 'buy' | 'sell', from: GoldSource | { token: 'gold'; amount: bigint }, unlock: Unlock, t: ReturnType<typeof useT>): Promise<boolean> {
  try {
    const q = await quoteGold(owner, side, from);
    if (!q) throw new Error('no quote');
    const hash = await useWallet.getState().executeSwap(q, unlock, undefined, 'solana');
    void trackTx({ hash, chainId: 'solana', kind: 'swap', short: t('tabGold'), label: `${q.fromToken.symbol} → ${q.toToken.symbol}` });
  } catch (e) {
    if (isWalletError(e) && ['WRONG_PIN', 'BIOMETRIC_REFUSED', 'BIOMETRIC_NOT_SET'].includes(e.code)) throw e;
    haptic.error();
    toast.error(t('goldErr'));
    return false;
  }
  haptic.success();
  toast.success(t(side === 'buy' ? 'goldDone' : 'goldSold'));
  return true;
}

function GoldSheet({ side, owner, bal, prices, onClose, onDone }: { side: 'buy' | 'sell'; owner: string; bal: GoldBalances; prices: GoldPrices; onClose: () => void; onDone: () => void }) {
  const { colors } = useTheme();
  const t = useT();
  const fiat = useSettings((s) => s.fiat);
  const sym = fiatSymbol(fiat);
  const [text, setText] = useState('');
  const [all, setAll] = useState(false);
  const [quote, setQuote] = useState<SwapQuote | null>(null);
  const [quoting, setQuoting] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const seq = useRef(0);

  const perGram = prices.goldOz / OZ_IN_G;
  const ownedFiat = gramsOf(bal.gold) * perGram;
  const amount = all ? ownedFiat : Number(text.replace(',', '.')) || 0;
  const tooSmall = amount > 0 && amount < 1;
  const sellRaw = all ? bal.gold : rawOfGrams(amount / perGram);
  const source: GoldSource | { token: 'gold'; amount: bigint } | null =
    side === 'buy' ? pickGoldSource(amount, bal, prices) : sellRaw > 0n && sellRaw <= bal.gold ? { token: 'gold', amount: sellRaw } : null;
  const srcKey = source ? `${source.token}:${source.amount}` : '';

  // Devis en direct (500 ms après la dernière touche) : montant reçu et commission exacts.
  useEffect(() => {
    setQuote(null);
    if (!source || tooSmall) return;
    const n = ++seq.current;
    setQuoting(true);
    const id = setTimeout(() => {
      quoteGold(owner, side, source)
        .then((q) => { if (n === seq.current) setQuote(q); })
        .catch(() => { if (n === seq.current) setQuote(null); })
        .finally(() => { if (n === seq.current) setQuoting(false); });
    }, 500);
    return () => clearTimeout(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [srcKey, side, owner, tooSmall]);

  const receive = quote
    ? side === 'buy'
      ? fill(t('goldYouGet'), { g: fmtG(gramsOf(quote.toAmount)) })
      : fill(t('goldYouGetFiat'), { amount: `${formatFiat((Number(quote.toAmount) / 1e6) * prices.usdc)} ${sym}` })
    : null;
  // Coût TOTAL (Kalyx + marché), pas la seule part Kalyx : c'est ce que le client paie vraiment.
  const feePct = quote && source ? goldTotalCostPct(source, quote.toAmount, prices, (quote.kalyxFeeApplied ?? 0) * 100) : null;
  const noFunds = side === 'buy' && amount > 0 && !tooSmall && !source;
  /** Plus gros achat possible avec le solde : proposé au lieu d'un refus sec. */
  const max = side === 'buy' ? maxGoldBuy(bal, prices) : null;
  const canMax = !!max && max.fiat >= 1;
  const maxText = max ? max.fiat.toFixed(2) : '';

  const payByCard = async () => {
    await writeGoldPending({ owner, fiatAmount: amount, fiat, at: Date.now() });
    onClose();
    router.push({ pathname: '/buy', params: { symbol: 'SOL', chain: 'solana', amount: String(Math.ceil(amount)) } });
  };

  return (
    <Sheet visible onClose={onClose}>
      <Text style={{ fontSize: 20, fontFamily: fonts.bold, color: colors.text }}>{side === 'buy' ? t('goldBuy') : t('goldSell')}</Text>
      <Text style={{ fontSize: 34, fontFamily: fonts.bold, color: amount ? colors.text : colors.textTertiary, textAlign: 'center' }}>
        {all ? `${formatFiat(ownedFiat)} ${sym}` : `${(text || '0').replace('.', decimalSeparator())} ${sym}`}
      </Text>
      <View style={{ flexDirection: 'row', gap: 8, justifyContent: 'center' }}>
        {(side === 'buy' ? [10, 50, 100] : [10, 50]).map((v) => (
          <KPressable key={v} onPress={() => { haptic.selection(); setAll(false); setText(String(v)); }} accessibilityState={{ selected: !all && text === String(v) }} style={{ paddingHorizontal: 14, height: 34, borderRadius: 17, backgroundColor: !all && text === String(v) ? colors.text : colors.surface2, justifyContent: 'center' }}>
            <Text style={{ fontSize: 14, fontFamily: fonts.semibold, color: !all && text === String(v) ? colors.bg : colors.text }}>{`${v} ${sym}`}</Text>
          </KPressable>
        ))}
        {side === 'buy' && canMax ? (
          <KPressable onPress={() => { haptic.selection(); setAll(false); setText(maxText); }} accessibilityState={{ selected: text === maxText }} style={{ paddingHorizontal: 14, height: 34, borderRadius: 17, backgroundColor: text === maxText ? colors.text : colors.surface2, justifyContent: 'center' }}>
            <Text style={{ fontSize: 14, fontFamily: fonts.semibold, color: text === maxText ? colors.bg : colors.text }}>{t('chipMax')}</Text>
          </KPressable>
        ) : null}
        {side === 'sell' ? (
          <KPressable onPress={() => { haptic.selection(); setAll(true); }} style={{ paddingHorizontal: 14, height: 34, borderRadius: 17, backgroundColor: all ? colors.text : colors.surface2, justifyContent: 'center' }}>
            <Text style={{ fontSize: 14, fontFamily: fonts.semibold, color: all ? colors.bg : colors.text }}>{t('goldAll')}</Text>
          </KPressable>
        ) : null}
      </View>

      <View style={{ minHeight: 44, gap: 2, alignItems: 'center' }}>
        {tooSmall ? (
          <Text style={{ fontSize: 14, color: colors.textSecondary }}>{t('goldTooSmall')}</Text>
        ) : noFunds ? (
          <Text style={{ fontSize: 14, lineHeight: 20, color: colors.textSecondary, textAlign: 'center' }}>
            {canMax ? `${fill(t('goldMaxHint'), { amount: `${formatFiat(max!.fiat)} ${sym}`, asset: max!.asset })} ` : ''}{t('goldNoBalance')}
          </Text>
        ) : receive ? (
          <>
            <Text style={{ fontSize: 15, fontFamily: fonts.semibold, color: colors.text }}>{receive}</Text>
            <Text style={{ fontSize: 13, color: colors.textSecondary }}>
              {fill(t('goldFee'), { fee: `≈ ${(feePct ?? 0).toFixed(1).replace('.', decimalSeparator())} %` })}
              {side === 'buy' && source ? ` · ${fill(t('goldPayWith'), { asset: source.token === 'usdc' ? 'USDC' : 'SOL' })}` : ''}
            </Text>
          </>
        ) : quoting ? (
          <Text style={{ fontSize: 14, color: colors.textTertiary }}>…</Text>
        ) : null}
      </View>

      <AmountKeypad value={all ? '' : text} onChange={(v) => { setAll(false); setText(v); }} maxDecimals={2} compact />

      {noFunds ? (
        <Button label={t('goldPayCard')} onPress={() => void payByCard()} />
      ) : (
        <Button label={side === 'buy' ? t('goldBuy') : t('goldSell')} onPress={() => setConfirm(true)} disabled={!quote || tooSmall} loading={quoting && !quote} />
      )}

      <ConfirmUnlock
        visible={confirm}
        title={side === 'buy' ? t('goldBuy') : t('goldSell')}
        subtitle={receive ?? undefined}
        perform={async (unlock) => {
          if (!source) return;
          if (await runGold(owner, side, source, unlock, t)) {
            // De l'or acheté directement : l'éventuel « achat par carte en cours » n'a plus lieu d'être.
            if (side === 'buy') await writeGoldPending(null);
            onDone();
          }
        }}
        onDone={() => setConfirm(false)}
        onCancel={() => setConfirm(false)}
      />
    </Sheet>
  );
}
