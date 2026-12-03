/**
 * Onglet « Or » de l'accueil : XAUt0 sur Solana (voir lib/gold.ts).
 * Solde en grammes, prix du gramme, Acheter / Vendre en un appui (feuille + empreinte).
 * Sans assez de crypto : achat par carte, puis « Finaliser » d'un appui quand le SOL arrive.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { View, Text } from 'react-native';
import { router } from 'expo-router';
import { Button, Card, Sheet, AmountKeypad, Pressable as KPressable } from './kit';
import { ConfirmUnlock } from './ConfirmUnlock';
import { fonts, useTheme } from './theme';
import { toast } from '../lib/toast';
import { haptic } from '../lib/haptics';
import { useSettings, useT, fiatSymbol } from '../lib/settingsStore';
import { fill } from '../lib/i18n';
import { useWallet, type Unlock } from '../lib/walletStore';
import { formatFiat, isWalletError, type SwapQuote } from '../src';
import {
  OZ_IN_G, gramsOf, rawOfGrams, pickGoldSource, pendingSource, quoteGold, readGoldBalances, readGoldPending, readGoldPrices, writeGoldPending,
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

  const load = useCallback(async () => {
    if (!owner) return;
    const [b, p, pend] = await Promise.all([readGoldBalances(owner).catch(() => null), readGoldPrices(fiat).catch(() => null), readGoldPending(owner)]);
    if (b) setBal(b);
    if (p) setPrices(p);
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
        <View style={{ gap: 14 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
            <View style={{ width: 44, height: 44, borderRadius: 22, backgroundColor: colors.surface2, alignItems: 'center', justifyContent: 'center' }}>
              <View style={{ width: 16, height: 16, borderRadius: 8, backgroundColor: GOLD }} />
            </View>
            <View style={{ flex: 1, gap: 2 }}>
              <Text style={{ fontSize: 17, fontFamily: fonts.bold, color: colors.text }}>{t('tabGold')}</Text>
              <Text style={{ fontSize: 13.5, color: colors.textSecondary }}>
                {perGram ? fill(t('goldPerGram'), { price: `${formatFiat(perGram)} ${sym}` }) : '…'}
                {prices?.change24h != null ? `  ${prices.change24h >= 0 ? '+' : ''}${prices.change24h.toFixed(2).replace('.', ',')} %` : ''}
              </Text>
            </View>
            <View style={{ alignItems: 'flex-end', gap: 2 }}>
              <Text style={{ fontSize: 17, fontFamily: fonts.bold, color: colors.text }}>{grams === null ? '…' : `${fmtG(grams)} g`}</Text>
              <Text style={{ fontSize: 13.5, color: colors.textSecondary }}>{grams !== null && perGram ? `${formatFiat(grams * perGram)} ${sym}` : ''}</Text>
            </View>
          </View>
          <Text style={{ fontSize: 13, lineHeight: 18, color: colors.textTertiary }}>{t('goldSub')}</Text>
          <View style={{ flexDirection: 'row', gap: 10 }}>
            <View style={{ flex: 1 }}><Button label={t('goldBuy')} onPress={() => setSide('buy')} disabled={!prices || !bal} /></View>
            <View style={{ flex: 1 }}><Button label={t('goldSell')} variant="secondary" onPress={() => setSide('sell')} disabled={!prices || !bal || bal.gold === 0n} /></View>
          </View>
        </View>
      </Card>

      {pending ? (
        <Card>
          <View style={{ gap: 12 }}>
            <Text style={{ fontSize: 14, lineHeight: 20, color: colors.textSecondary }}>{fill(t('goldPending'), { amount: `${formatFiat(pending.fiatAmount)} ${sym}` })}</Text>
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

/** Devis frais puis exécution. Rend vrai si c'est passé ; les erreurs de code/biométrie remontent à la fenêtre. */
async function runGold(owner: string, side: 'buy' | 'sell', from: GoldSource | { token: 'gold'; amount: bigint }, unlock: Unlock, t: ReturnType<typeof useT>): Promise<boolean> {
  try {
    const q = await quoteGold(owner, side, from);
    if (!q) throw new Error('no quote');
    await useWallet.getState().executeSwap(q, unlock, undefined, 'solana');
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
  const feePct = quote ? (quote.kalyxFeeApplied ?? 0) * 100 : null;
  const noFunds = side === 'buy' && amount > 0 && !tooSmall && !source;

  const payByCard = async () => {
    await writeGoldPending({ owner, fiatAmount: amount, fiat, at: Date.now() });
    onClose();
    router.push({ pathname: '/buy', params: { symbol: 'SOL', chain: 'solana', amount: String(Math.ceil(amount)) } });
  };

  return (
    <Sheet visible onClose={onClose}>
      <Text style={{ fontSize: 20, fontFamily: fonts.bold, color: colors.text }}>{side === 'buy' ? t('goldBuy') : t('goldSell')}</Text>
      <Text style={{ fontSize: 34, fontFamily: fonts.bold, color: amount ? colors.text : colors.textTertiary, textAlign: 'center' }}>
        {all ? `${formatFiat(ownedFiat)} ${sym}` : `${text || '0'} ${sym}`}
      </Text>
      <View style={{ flexDirection: 'row', gap: 8, justifyContent: 'center' }}>
        {(side === 'buy' ? [10, 50, 100] : [10, 50]).map((v) => (
          <KPressable key={v} onPress={() => { haptic.selection(); setAll(false); setText(String(v)); }} style={{ paddingHorizontal: 14, height: 34, borderRadius: 17, backgroundColor: colors.surface2, justifyContent: 'center' }}>
            <Text style={{ fontSize: 14, fontFamily: fonts.semibold, color: colors.text }}>{`${v} ${sym}`}</Text>
          </KPressable>
        ))}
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
          <Text style={{ fontSize: 14, lineHeight: 20, color: colors.textSecondary, textAlign: 'center' }}>{t('goldNoBalance')}</Text>
        ) : receive ? (
          <>
            <Text style={{ fontSize: 15, fontFamily: fonts.semibold, color: colors.text }}>{receive}</Text>
            <Text style={{ fontSize: 13, color: colors.textSecondary }}>
              {fill(t('goldFee'), { fee: `${(feePct ?? 0).toFixed(2).replace('.', ',')} %` })}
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
          if (await runGold(owner, side, source, unlock, t)) onDone();
        }}
        onDone={() => setConfirm(false)}
        onCancel={() => setConfirm(false)}
      />
    </Sheet>
  );
}
