/**
 * ACHETER DE LA CRYPTO (Stripe, page hébergée crypto.link.com).
 *
 *   1. le montant (pavé), la crypto et son réseau (feuille), une estimation
 *      AVANT frais au prix du marché ;
 *   2. le récapitulatif : ce qu'on achète, où ça arrive, 0 € de frais Kalyx ;
 *   puis la page Stripe (paiement, vérification d'identité la 1re fois) ;
 *   3. le suivi en direct ; 4. le succès ; 5. le détail ; 6. l'échec.
 *
 * La session est créée par notre relais (clé secrète Stripe côté serveur,
 * jamais dans l'app), pour l'adresse de l'utilisateur sur le réseau choisi :
 * la page Stripe ne propose ni une autre crypto ni un autre réseau. Le mode
 * (test ou réel) suit la clé posée sur le relais. Stripe affiche ses frais et
 * le montant exact avant paiement ; Kalyx n'ajoute aucun frais.
 *
 * MoonPay n'est plus proposé (2026-12). Les commandes MoonPay déjà passées
 * restent lisibles dans « Mes achats ».
 */
import { withWatchOnlyGate } from '../ui/WatchOnlyGate';
import { useEffect, useMemo, useState } from 'react';
import { View, Linking, ActivityIndicator, Platform, ScrollView } from 'react-native';
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { WebView } from 'react-native-webview';
import Animated, { Easing, FadeInDown, useAnimatedStyle, useSharedValue, withRepeat, withSequence, withSpring, withTiming, cancelAnimation } from 'react-native-reanimated';
import Svg, { Circle, SvgXml } from 'react-native-svg';
import * as Clipboard from 'expo-clipboard';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Text, Button, Sheet, TokenIcon, AmountKeypad, Input, Pressable as KPressable } from '../ui/kit';
import { createStripeSession, isStripeSessionId, stripeAvailableCodes, STRIPE_EU_CODES, stripeQuote, type StripeQuote, stripeOrMoonpayTx, stripeSession, StripeRampError } from '../lib/stripeOnramp';
import { useBuyHistory, type BuyRecord } from '../lib/buyHistory';
import { useFallbackLogo, nativeCoinLogo } from '../ui/kit/useFallbackLogo';
import { useTheme } from '../ui/theme';
import { Icon, type IconName } from '../ui/icon';
import { HeadRound } from '../ui/TabHeader';
import { GlassMenu, GlassSkin, useGlass } from '../ui/Glass';
import { space, SCREEN_MARGIN, fontFamily } from '../ui/tokens';
import { useT, useSettings, fiatSymbol } from '../lib/settingsStore';
import { fill } from '../lib/i18n';
import { useWallet } from '../lib/walletStore';
import { addressForChain } from '../lib/accountAddress';
import { notifyAndLog } from '../lib/notificationCenter';
import { technicalLogger } from '../lib/technicalLogger';
import { toast } from '../lib/toast';
import { useReduceMotion } from '../lib/reduceMotion';
import { rampTransaction, type RampTx } from '../lib/moonpay';
import {
  listChains,
  chainNameOf,
  chainIconUrl,
  shortAddress,
  formatFiat,
  formatNumber,
  buildExplorerTxUrl,
  embeddedTokenLogo,
  isStablecoin,
  buyProgress,
  getPrices,
  PAY_LOGO_PATH,
  BRAND_PATH,
  BRAND_COLOR,
  type BuyAsset,
  type BuyStepState,
} from '../src';

type Step = 'amount' | 'review' | 'widget' | 'processing' | 'success' | 'details' | 'failed';

/**
 * Ce que Stripe livre et que Kalyx sait recevoir : couples crypto / réseau.
 * Les cinq premiers sont vendus partout ; les autres hors de l'UE seulement :
 * le relais dit lesquels proposer selon le pays (`/stripe/assets`) et refuse
 * une session interdite. Le relais vérifie aussi le réseau et l'adresse ; la
 * page Stripe verrouille la crypto et le réseau.
 */
const STRIPE_ASSETS: (BuyAsset & { cg: string })[] = [
  { code: 'eth-ethereum', symbol: 'ETH', name: 'Ethereum', chainId: 'ethereum', contract: null, cg: 'ethereum' },
  { code: 'usdc-ethereum', symbol: 'USDC', name: 'USD Coin', chainId: 'ethereum', contract: null, cg: 'usd-coin' },
  { code: 'sol-solana', symbol: 'SOL', name: 'Solana', chainId: 'solana', contract: null, cg: 'solana' },
  { code: 'btc-bitcoin', symbol: 'BTC', name: 'Bitcoin', chainId: 'bitcoin', contract: null, cg: 'bitcoin' },
  { code: 'pol-polygon', symbol: 'POL', name: 'Polygon', chainId: 'polygon', contract: null, cg: 'polygon-ecosystem-token' },
  { code: 'usdc-solana', symbol: 'USDC', name: 'USD Coin', chainId: 'solana', contract: null, cg: 'usd-coin' },
  { code: 'eth-base', symbol: 'ETH', name: 'Ethereum', chainId: 'base', contract: null, cg: 'ethereum' },
  { code: 'usdc-base', symbol: 'USDC', name: 'USD Coin', chainId: 'base', contract: null, cg: 'usd-coin' },
  { code: 'usdc-polygon', symbol: 'USDC', name: 'USD Coin', chainId: 'polygon', contract: null, cg: 'usd-coin' },
  { code: 'avax-avalanche', symbol: 'AVAX', name: 'Avalanche', chainId: 'avalanche', contract: null, cg: 'avalanche-2' },
  { code: 'usdc-avalanche', symbol: 'USDC', name: 'USD Coin', chainId: 'avalanche', contract: null, cg: 'usd-coin' },
];

/** Badge « vérifié » (même bleu que le Marché). */
const VERIFIED = '#3DB6F2';

/** Montants rapides. */
const QUICK = [50, 100, 250];
/**
 * Moyens de paiement acceptés par la page Stripe. Le choix ici sert à
 * l'annoncer ; il se confirme sur la page Stripe (la session ne le fixe pas).
 */
type PayMethod = 'card' | 'applepay' | 'googlepay' | 'bank';
const PAY_METHODS: PayMethod[] = Platform.OS === 'ios' ? ['applepay', 'card', 'bank'] : Platform.OS === 'android' ? ['googlepay', 'card', 'bank'] : ['card', 'bank'];

/** Plafond du relais (une seule session). */
const MAX_AMOUNT = 100_000;
const LAST_ASSET_KEY = 'kalyx.buyAsset';

function BuyScreenInner() {
  const t = useT();
  const { colors, mode } = useTheme();
  const insets = useSafeAreaInsets();
  const params = useLocalSearchParams<{ symbol?: string; chain?: string; amount?: string }>();
  const fiatPref = useSettings((s) => s.fiat);
  const account = useWallet((s) => s.accounts.find((a) => a.index === s.activeAccountIndex) ?? s.accounts[0]);
  const chains = useMemo(() => listChains({ includeTestnets: false }), []);

  // Stripe ne prend que l'USD et l'EUR : l'EUR par défaut (l'USD si c'est la devise de l'app), changeable ici.
  const [fiatCode, setFiatCode] = useState<'eur' | 'usd'>(fiatPref === 'usd' ? 'usd' : 'eur');
  const fiatSym = fiatSymbol(fiatCode);
  const money = (v: number) => `${formatFiat(v)} ${fiatSym}`;
  const methodName = (m: PayMethod) => (m === 'card' ? t('pmCard') : m === 'applepay' ? t('pmApplePay') : m === 'googlepay' ? t('pmGooglePay') : fiatCode === 'eur' ? t('pmSepa') : t('pmBankTransfer'));
  const methodSub = (m: PayMethod) => (m === 'card' ? t('pmCardSub') : m === 'bank' ? t('pmTransferSub') : t('buyInstant'));

  // Ce que Stripe vend dans le pays de l'utilisateur ; liste de l'UE tant que le relais n'a pas répondu (ou s'il échoue).
  const [available, setAvailable] = useState<{ codes: string[]; loaded: boolean }>({ codes: STRIPE_EU_CODES, loaded: false });
  useEffect(() => {
    let alive = true;
    stripeAvailableCodes()
      .then((codes) => alive && setAvailable({ codes, loaded: true }))
      .catch(() => alive && setAvailable((a) => ({ ...a, loaded: true })));
    return () => { alive = false; };
  }, []);

  /** Seulement ce que Stripe vend ici, et pour lequel CE compte a une adresse. */
  const assets = useMemo(
    () => STRIPE_ASSETS.filter((a) => {
      if (!available.codes.includes(a.code)) return false;
      const cfg = chains.find((c) => c.id === a.chainId);
      return !!cfg && !!addressForChain(account, cfg);
    }),
    [chains, account, available.codes],
  );

  const [step, setStep] = useState<Step>('amount');
  const [asset, setAsset] = useState<(typeof STRIPE_ASSETS)[number] | null>(null);
  const [pickOpen, setPickOpen] = useState(false);
  const [methodOpen, setMethodOpen] = useState(false);
  const [method, setMethod] = useState<PayMethod>(PAY_METHODS[0]);
  const [netMenu, setNetMenu] = useState(false);
  const [search, setSearch] = useState('');
  const [netFilter, setNetFilter] = useState<string | null>(null);
  /** Prix et variation 24 h de chaque crypto proposée (feuille de choix). */
  const [quotes, setQuotes] = useState<Record<string, { price: number; change24h: number }>>({});
  const [historyOpen, setHistoryOpen] = useState(false);
  // Montant pré-rempli (achat d'or par carte : ui/GoldPanel.tsx).
  const [amountText, setAmountText] = useState(/^\d{1,6}$/.test(String(params.amount ?? '')) ? String(params.amount) : '');
  const [price, setPrice] = useState<number | null>(null);
  const [opening, setOpening] = useState(false);
  const [widgetUrl, setWidgetUrl] = useState<string | null>(null);
  const [stripe, setStripe] = useState<{ id: string; mode: 'test' | 'live' } | null>(null);
  const [checkingStripe, setCheckingStripe] = useState(false);
  const [txId, setTxId] = useState<string | null>(null);
  const [tx, setTx] = useState<RampTx | null>(null);
  const history = useBuyHistory((h) => h.items);
  const upsertBuy = useBuyHistory((h) => h.upsert);
  // Les commandes MoonPay d'avant restent lisibles ; les nouvelles sont des sessions Stripe (cos_…).
  const txOf = (id: string) => stripeOrMoonpayTx(id, rampTransaction);

  useEffect(() => {
    void useBuyHistory.getState().load();
  }, []);

  // Pré-sélection (une fois connue la liste du pays) : la crypto demandée (fiche token), sinon l'USDC sur Ethereum, sinon la première.
  /** Dernière crypto achetée : reprise à l'ouverture (personne ne veut la rechoisir à chaque fois). */
  const [lastCode, setLastCode] = useState<string | null | undefined>(undefined);
  useEffect(() => {
    AsyncStorage.getItem(LAST_ASSET_KEY).then((v) => setLastCode(v)).catch(() => setLastCode(null));
  }, []);
  useEffect(() => {
    if (asset || assets.length === 0 || !available.loaded || lastCode === undefined) return;
    const sym = String(params.symbol ?? '').toUpperCase();
    const ch = String(params.chain ?? '');
    setAsset(
      (sym ? assets.find((a) => a.symbol === sym && (!ch || a.chainId === ch)) ?? assets.find((a) => a.symbol === sym) : undefined) ??
        assets.find((a) => a.code === lastCode) ??
        assets.find((a) => a.code === 'usdc-ethereum') ??
        assets[0],
    );
  }, [assets, asset, params.symbol, params.chain, available.loaded, lastCode]);

  // Prix du marché, pour l'estimation AVANT frais (Stripe donne le montant exact sur sa page).
  useEffect(() => {
    setPrice(null);
    if (!asset?.cg) return;
    let alive = true;
    getPrices([asset.cg], fiatCode)
      .then((p) => alive && setPrice(p[asset.cg]?.price ?? null))
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [asset, fiatCode]);

  useEffect(() => {
    if (!pickOpen) return;
    let alive = true;
    getPrices([...new Set(STRIPE_ASSETS.map((a) => a.cg))], fiatCode)
      .then((p) => alive && setQuotes(Object.fromEntries(Object.entries(p).map(([k, v]) => [k, { price: v.price, change24h: v.change24h }]))))
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [pickOpen, fiatCode]);

  /*
   * MES ACHATS À JOUR : à l'ouverture de la liste, les commandes encore en
   * cours sont relues (sinon elles restaient « en cours » pour toujours).
   */
  useEffect(() => {
    if (!historyOpen) return;
    const pending = useBuyHistory.getState().items.filter((h) => buyProgress({ status: h.status }).outcome === 'pending').slice(0, 5);
    for (const h of pending) {
      void txOf(h.id)
        .then((next) => useBuyHistory.getState().upsert({ id: next.id, status: next.status, cryptoAmount: next.quoteCurrencyAmount, txHash: next.cryptoTransactionId }))
        .catch(() => {});
    }
  }, [historyOpen]); // eslint-disable-line react-hooks/exhaustive-deps

  const chainCfg = asset ? chains.find((c) => c.id === asset.chainId) : undefined;
  const address = chainCfg ? addressForChain(account, chainCfg) : '';
  const amount = Number((amountText || '0').replace(',', '.'));
  const validAmount = Number.isFinite(amount) && amount > 0 && amount <= MAX_AMOUNT;
  const amountLabel = `${amountText || '0'} ${fiatSym}`;
  const cryptoLabel = (n: number | null | undefined) => `${n == null ? '—' : formatNumber(n)} ${asset?.symbol ?? ''}`;
  const estimate = validAmount && price && price > 0 ? amount / price : null;

  // Devis Stripe sur l'écran de vérification : frais réels et montant reçu, avant d'ouvrir la page Stripe.
  /*
   * DEVIS EN DIRECT, DÈS LA SAISIE. Stripe ajoute ses frais et ceux du réseau
   * AU-DESSUS du montant : 50 € tapés, c'était 53,19 € débités, alors que
   * l'écran annonçait « Total 50,00 € ». Le vrai total et ce qu'on reçoit
   * s'affichent maintenant pendant la frappe (après une courte pause).
   */
  const quoteKey = asset && validAmount ? `${asset.code}:${amount}:${fiatCode}` : '';
  const [quoteState, setQuoteState] = useState<{ key: string; q: StripeQuote } | null>(null);
  const [quoteFailed, setQuoteFailed] = useState(false);
  useEffect(() => {
    setQuoteFailed(false);
    if ((step !== 'review' && step !== 'amount') || !asset || !validAmount || quoteState?.key === quoteKey) return;
    let alive = true;
    const id = setTimeout(() => {
      stripeQuote({ chainId: asset.chainId, symbol: asset.symbol, amount, fiat: fiatCode })
        .then((q) => alive && setQuoteState({ key: quoteKey, q }))
        .catch(() => alive && setQuoteFailed(true)); // pas de devis : la page Stripe affiche les frais
    }, step === 'amount' ? 450 : 0);
    return () => { alive = false; clearTimeout(id); };
  }, [step, asset, amount, validAmount, fiatCode, quoteKey]); // eslint-disable-line react-hooks/exhaustive-deps
  const quote = quoteState && quoteState.key === quoteKey ? quoteState.q : null;
  /** Devis précédent (même crypto) gardé à l'écran, estompé, pendant le calcul du suivant : pas de clignotement. */
  const staleQuote = !quote && quoteState && asset && quoteState.key.startsWith(`${asset.code}:`) && validAmount && !quoteFailed ? quoteState.q : null;

  /*
   * FRAIS RÉSEAU PAR CRYPTO, dans la feuille de choix : en France, l'USDC
   * n'arrive que sur Ethereum (≈ 1,15 € de réseau pour 50 €) quand le SOL
   * arrive sans frais réseau. On le montre avant le choix.
   */
  const [netFees, setNetFees] = useState<Record<string, number>>({});
  useEffect(() => {
    if (!pickOpen) return;
    let alive = true;
    const base = validAmount ? amount : 50;
    for (const a of assets) {
      stripeQuote({ chainId: a.chainId, symbol: a.symbol, amount: base, fiat: fiatCode })
        .then((q) => alive && setNetFees((m) => ({ ...m, [a.code]: q.networkFee })))
        .catch(() => {});
    }
    return () => { alive = false; };
  }, [pickOpen, fiatCode]); // eslint-disable-line react-hooks/exhaustive-deps

  const openStripe = async () => {
    if (!asset || !address || !validAmount) return;
    setOpening(true);
    try {
      const s = await createStripeSession({ chainId: asset.chainId, symbol: asset.symbol, address, fiat: fiatCode, amount });
      if (!s.url) throw new StripeRampError('no url', 502);
      technicalLogger.log('DAPP', 'Achat : page Stripe ouverte', { mode: s.mode, currency: asset.symbol, chain: asset.chainId });
      setStripe({ id: s.id, mode: s.mode });
      setWidgetUrl(s.url);
      setStep('widget');
    } catch (e) {
      toast.error(t('buyUnavailable'), e instanceof StripeRampError ? e.message : undefined);
    } finally {
      setOpening(false);
    }
  };

  const onPurchaseReturned = (r: { transactionId: string; status: string }) => {
    setWidgetUrl(null);
    setTxId(r.transactionId);
    setTx(null);
    setStep(r.status === 'failed' ? 'failed' : 'processing');
    if (asset) {
      upsertBuy({ id: r.transactionId, at: Date.now(), fiatAmount: amount, fiat: fiatCode, code: asset.code, symbol: asset.symbol, name: asset.name, chainId: asset.chainId, contract: asset.contract, status: r.status, cryptoAmount: null, txHash: null });
    }
    notifyAndLog('tx', t('buyPendingTitle'), asset ? `${amountLabel} → ${asset.symbol} (${chainNameOf(asset.chainId) ?? asset.chainId})` : undefined);
  };

  /*
   * Page Stripe fermée : elle ne renvoie pas vers l'app. On relit la session :
   * payée (en cours de livraison ou livrée) → suivi ; refusée → échec ;
   * sinon (rien payé) → retour au récapitulatif, sans bruit.
   */
  const closeStripe = async () => {
    const cur = stripe;
    setWidgetUrl(null);
    if (!cur) return setStep('review');
    setCheckingStripe(true);
    try {
      const s = await stripeSession(cur.id);
      if (s.status === 'fulfillment_processing' || s.status === 'fulfillment_complete') onPurchaseReturned({ transactionId: s.id, status: 'pending' });
      else if (s.status === 'rejected') onPurchaseReturned({ transactionId: s.id, status: 'failed' });
      else setStep('review');
    } catch {
      setStep('review');
    } finally {
      setCheckingStripe(false);
    }
  };

  // Suivi en direct de la commande, jusqu'à son issue.
  useEffect(() => {
    if (!txId || step !== 'processing') return;
    let alive = true;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const poll = async () => {
      try {
        const next = await txOf(txId);
        if (!alive) return;
        setTx(next);
        upsertBuy({ id: next.id, status: next.status, cryptoAmount: next.quoteCurrencyAmount, txHash: next.cryptoTransactionId });
        const { outcome } = buyProgress(next);
        if (outcome === 'completed') {
          notifyAndLog('tx', t('buySuccessTitle'), `+${formatNumber(next.quoteCurrencyAmount ?? 0)} ${asset?.symbol ?? ''}`);
          setStep('success');
          return;
        }
        if (outcome === 'failed') {
          setStep('failed');
          return;
        }
      } catch {
        // Réseau coupé ou commande pas encore visible : on réessaie.
      }
      if (alive) timer = setTimeout(poll, 4000);
    };
    void poll();
    return () => {
      alive = false;
      if (timer) clearTimeout(timer);
    };
  }, [txId, step, asset?.symbol, t, upsertBuy]); // eslint-disable-line react-hooks/exhaustive-deps

  const close = () => (router.canGoBack() ? router.back() : router.replace('/home'));
  const back = () => {
    if (step === 'review') setStep('amount');
    else if (step === 'details') setStep('success');
    else if (step === 'widget') void closeStripe();
    else close();
  };

  /* ── Page Stripe, plein écran ─────────────────────────────────────────── */
  if (step === 'widget' && widgetUrl) {
    return (
      <View style={{ flex: 1, backgroundColor: colors.bg, paddingTop: insets.top }}>
        <Stack.Screen options={{ headerShown: false, gestureEnabled: false }} />
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: SCREEN_MARGIN, height: 56 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            <StripeLogo size={28} />
            <Text style={{ fontSize: 17, fontFamily: fontFamily.bold, color: colors.text }}>{`Stripe${stripe?.mode === 'test' ? ` · ${t('buyTestMode')}` : ''}`}</Text>
          </View>
          {checkingStripe ? <ActivityIndicator size="small" color={colors.textTertiary} /> : <HeadRound icon="close" label={t('close')} onPress={back} />}
        </View>
        <WebView
          source={{ uri: widgetUrl }}
          sharedCookiesEnabled
          thirdPartyCookiesEnabled
          cacheEnabled
          // Vérification d'identité : caméra, vidéo d'instructions, envoi de documents.
          javaScriptEnabled
          domStorageEnabled
          allowsInlineMediaPlayback
          mediaPlaybackRequiresUserAction={false}
          // Caméra et micro : accordés d'office au seul site de la page ; toute autre page doit les demander.
          mediaCapturePermissionGrantType="grantIfSameHostElsePrompt"
          // Pas d'accès aux fichiers locaux (file://) : l'envoi de documents passe par le sélecteur du système.
          allowFileAccess={false}
          // Apple Pay dans la vue web (iOS). Aucun script n'est injecté dans cette page.
          enableApplePay
          setSupportMultipleWindows={false}
          originWhitelist={['https://*']}
          startInLoadingState
          onShouldStartLoadWithRequest={(req) => {
            if (req.isTopFrame === false) return /^(?:https|about|blob):/i.test(req.url);
            if (/^(?:about|blob):/i.test(req.url)) return true;
            if (req.url.startsWith('https://')) {
              // Stripe / Link, et ce qu'ils enchaînent (3-D Secure de la banque…) : dans la page.
              try {
                const host = new URL(req.url).hostname.toLowerCase();
                const own = host === 'link.com' || host.endsWith('.link.com') || host.endsWith('.stripe.com') || host === 'stripe.com';
                if (!own) technicalLogger.log('DAPP', 'Achat : page tierce dans Stripe', { host });
              } catch {
                return false;
              }
              return true;
            }
            void Linking.openURL(req.url).catch(() => {});
            return false;
          }}
        />
      </View>
    );
  }

  const title = step === 'details' ? t('buyDetailsTitle') : step === 'review' ? t('verify') : t('buy');
  const showBack = step !== 'success' && step !== 'processing';

  const body = (() => {
    if (assets.length === 0 || !asset) {
      return (
        <Centered>
          <IllusDisc icon="faq" />
          <Text style={{ fontSize: 22, fontFamily: fontFamily.bold, color: colors.text, textAlign: 'center' }}>{t('buyUnavailableTitle')}</Text>
          <Text style={{ fontSize: 15.5, lineHeight: 22, color: colors.textSecondary, textAlign: 'center' }}>{t('buyNoAssets')}</Text>
        </Centered>
      );
    }

    if (step === 'amount') {
      const big = amountText.length > 6 ? 52 : 64;
      return (
        <View style={{ flex: 1, gap: space[3] }}>
          {/* Le moyen de paiement (comme Coinbase « Debit Card »), avec les montants rapides. */}
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, padding: 14, borderRadius: 16, backgroundColor: colors.surface1, borderWidth: 1, borderColor: colors.border }}>
            <KPressable noScale onPress={() => setMethodOpen(true)} accessibilityRole="button" accessibilityLabel={t('buyWith')} style={{ flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: 10 }}>
              <MethodLogo method={method} fiat={fiatCode} />
              <View style={{ flexShrink: 1, flexDirection: 'row', alignItems: 'center', gap: 4 }}>
                <Text numberOfLines={1} style={{ flexShrink: 1, fontSize: 16, fontFamily: fontFamily.bold, color: colors.text }}>{methodName(method)}</Text>
                <Icon name="chevron" size={14} color={colors.textSecondary} />
              </View>
            </KPressable>
            {QUICK.slice(0, 2).map((q) => (
              <KPressable key={q} onPress={() => setAmountText(String(q))} haptic="light" accessibilityRole="button" accessibilityLabel={`${q} ${fiatSym}`} style={{ height: 38, paddingHorizontal: 10, borderRadius: 19, backgroundColor: colors.surface2, alignItems: 'center', justifyContent: 'center' }}>
                <Text tabular style={{ fontSize: 14, fontFamily: fontFamily.bold, color: colors.text }}>{`${q} ${fiatSym}`}</Text>
              </KPressable>
            ))}
          </View>

          {/* Le montant et sa devise (EUR ⇄ USD), puis l'équivalent en crypto. */}
          <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', gap: space[2], minHeight: 96 }}>
            <KPressable noScale onPress={() => { setFiatCode((f) => (f === 'eur' ? 'usd' : 'eur')); }} accessibilityRole="button" accessibilityLabel={fiatCode.toUpperCase()} style={{ flexDirection: 'row', alignItems: 'baseline', gap: 10, maxWidth: '100%' }}>
              <AmountText label={amountText || '0'} empty={!amountText} size={big} />
              <Text numberOfLines={1} style={{ fontFamily: fontFamily.bold, fontSize: Math.round(big * 0.62), lineHeight: Math.round(big * 0.78), letterSpacing: -1, color: colors.textSecondary }}>{fiatCode.toUpperCase()}</Text>
              <Icon name="caretDown" size={22} color={colors.textSecondary} />
            </KPressable>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
              <Icon name="arrowsDownUp" size={16} color={colors.textSecondary} />
              <Text tabular style={{ fontSize: 16, color: colors.textSecondary, opacity: staleQuote ? 0.5 : 1 }}>
                {quote || staleQuote ? fill(t('buyYouReceive'), { amount: cryptoLabel(Number((quote ?? staleQuote)!.destinationAmount)) }) : estimate != null ? fill(t('buyEstimate'), { amount: cryptoLabel(estimate) }) : `0 ${asset.symbol}`}
              </Text>
            </View>
            {amount > MAX_AMOUNT ? <Text style={{ fontSize: 14, color: colors.warning }}>{fill(t('buyMax'), { amount: money(MAX_AMOUNT) })}</Text> : null}
          </View>

          {/* La crypto reçue (et son réseau) ; un appui ouvre le choix. */}
          <KPressable noScale onPress={() => setPickOpen(true)} accessibilityRole="button" accessibilityLabel={t('buyPickToken')} style={{ flexDirection: 'row', alignItems: 'center', gap: 12, padding: 14, borderRadius: 16, backgroundColor: colors.surface1, borderWidth: 1, borderColor: colors.border }}>
            <AssetIcon asset={asset} size={44} />
            <View style={{ flex: 1, minWidth: 0 }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}>
                <Text numberOfLines={1} style={{ flexShrink: 1, fontSize: 17, fontFamily: fontFamily.bold, color: colors.text }}>{asset.symbol}</Text>
                <Icon name="verified" size={17} color={VERIFIED} />
                <Icon name="chevron" size={14} color={colors.textSecondary} />
              </View>
              <Text numberOfLines={1} style={{ fontSize: 14, color: colors.textSecondary }}>{`${t('buyReceived')} · ${chainNameOf(asset.chainId) ?? asset.chainId}`}</Text>
            </View>
          </KPressable>
          <AmountKeypad value={amountText} onChange={setAmountText} maxDecimals={2} />
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline', paddingHorizontal: 4 }}>
            {/* Le VRAI total débité (montant + frais Stripe + réseau), et les frais à côté. */}
            <Text numberOfLines={1} style={{ flexShrink: 1, fontSize: 16, color: colors.textSecondary }}>
              {t('buyTotalCharged')}
              {quote || staleQuote ? <Text style={{ fontSize: 13.5, color: colors.textTertiary }}>{`  ${fill(t('buyFeesIncl'), { fee: money((quote ?? staleQuote)!.transactionFee + (quote ?? staleQuote)!.networkFee) })}`}</Text> : null}
            </Text>
            <Text tabular style={{ fontSize: 16, fontFamily: fontFamily.bold, color: colors.text, opacity: staleQuote ? 0.5 : 1 }}>
              {!validAmount ? money(0) : quote || staleQuote ? money((quote ?? staleQuote)!.total) : quoteFailed ? `${money(amount)} + ${t('buyFeesShort')}` : '…'}
            </Text>
          </View>
          {!address ? <Text style={{ fontSize: 13, color: colors.warning, textAlign: 'center' }}>{t('buyNoAddress')}</Text> : null}
          <Button label={t('continueWord')} disabled={!validAmount || !address} onPress={() => setStep('review')} />
        </View>
      );
    }

    if (step === 'review') {
      return (
        <View style={{ flex: 1, gap: space[4] }}>
          {/* Ce qu'on achète, en grand, comme le récapitulatif d'Envoyer. */}
          <View style={{ alignItems: 'center', gap: 10, paddingTop: space[2] }}>
            <AssetIcon asset={asset} size={64} />
            <Text tabular style={{ fontSize: 44, lineHeight: 52, fontFamily: fontFamily.bold, letterSpacing: -1, color: colors.text }}>{amountLabel}</Text>
            <Text tabular style={{ fontSize: 15, color: colors.textSecondary }}>{quote ? fill(t('buyYouReceive'), { amount: cryptoLabel(Number(quote.destinationAmount)) }) : estimate != null ? fill(t('buyEstimate'), { amount: cryptoLabel(estimate) }) : t('buyStripeFees')}</Text>
          </View>
          <View style={{ borderRadius: 16, backgroundColor: colors.surface1, borderWidth: 1, borderColor: colors.border, paddingHorizontal: 18, paddingVertical: 6 }}>
            <Row label={t('payToken')} value={asset.symbol} />
            <Row label={t('network')} value={chainNameOf(asset.chainId) ?? asset.chainId} left={<TokenIcon symbol="" logo={chainIconUrl(asset.chainId)} size={18} />} />
            <Row label={t('buyReceiveOn')} value={shortAddress(address)} />
            <Row label={t('buyProvider')} value="Stripe" left={<StripeLogo size={18} />} />
            <Row label={t('buyKalyxFees')} value={money(0)} tone={colors.up} last={!quote} />
            {quote ? (
              <>
                <Row label={t('buyStripeFeeRow')} value={`${formatFiat(quote.transactionFee)} ${fiatSymbol(quote.fiat)}`} />
                <Row label={t('buyNetworkFeeRow')} value={`${formatFiat(quote.networkFee)} ${fiatSymbol(quote.fiat)}`} />
                <Row label={t('buyTotalCharged')} value={`${formatFiat(quote.total)} ${fiatSymbol(quote.fiat)}`} last />
              </>
            ) : null}
          </View>
          <View style={{ flexDirection: 'row', gap: 10 }}>
            <Icon name="info" size={18} color={colors.textSecondary} />
            <Text style={{ flex: 1, fontSize: 14, lineHeight: 20, color: colors.textSecondary }}>{quote ? `${t('buyQuoteNote')} ${t('buyStripeNote')}` : `${t('buyStripeFees')}. ${t('buyStripeNote')}`}</Text>
          </View>
          <View style={{ flex: 1 }} />
          <Button label={fill(t('buyCta'), { amount: amountLabel })} loading={opening} disabled={opening || !address || !validAmount} onPress={() => void openStripe()} />
        </View>
      );
    }

    if (step === 'processing') {
      const p = tx ? buyProgress(tx) : { steps: ['active', 'todo', 'todo', 'todo'] as BuyStepState[] };
      return (
        <Centered>
          <ProgressRing>
            <AssetIcon asset={asset} size={56} badge={false} />
          </ProgressRing>
          <Text style={{ fontSize: 22, fontFamily: fontFamily.bold, color: colors.text, textAlign: 'center' }}>{t('buyPendingTitle')}</Text>
          <Text style={{ fontSize: 15.5, lineHeight: 22, color: colors.textSecondary, textAlign: 'center' }}>{txId && !isStripeSessionId(txId) ? t('buyProcessingBody') : t('buyStripeProcessing')}</Text>
          <View style={{ height: space[3] }} />
          <Stepper labels={[t('buyStepPaid'), t('buyStepBuying'), t('buyStepSending'), t('buyStepFinal')]} states={p.steps} />
          <View style={{ height: space[3] }} />
          <Button label={t('backToHome')} variant="secondary" onPress={() => router.dismissTo('/home')} />
        </Centered>
      );
    }

    if (step === 'success') {
      return (
        <Centered>
          <View style={{ alignSelf: 'stretch', alignItems: 'center', height: 180, justifyContent: 'center' }}>
            <View style={{ width: 104, height: 104, borderRadius: 52, backgroundColor: mode === 'dark' ? 'rgba(46,190,120,0.18)' : '#DDF3E6', alignItems: 'center', justifyContent: 'center' }}>
              <View style={{ width: 72, height: 72, borderRadius: 36, backgroundColor: colors.up, alignItems: 'center', justifyContent: 'center' }}>
                <Icon name="checkmark" size={34} color="#FFFFFF" weight="bold" />
              </View>
            </View>
          </View>
          <Text style={{ fontSize: 22, fontFamily: fontFamily.bold, color: colors.text, textAlign: 'center' }}>{t('buySuccessTitle')}</Text>
          <Text tabular style={{ fontFamily: fontFamily.bold, fontSize: 30, lineHeight: 38, color: colors.text, textAlign: 'center' }}>{`+${cryptoLabel(tx?.quoteCurrencyAmount)}`}</Text>
          {stripe?.mode === 'test' ? <Text style={{ fontSize: 14, color: colors.textSecondary, textAlign: 'center' }}>{t('buyTestDelivery')}</Text> : null}
          <View style={{ height: space[4] }} />
          <Button label={t('buySeeWallet')} onPress={() => router.dismissTo('/home')} />
          <Button label={t('buyDetailsTitle')} variant="secondary" onPress={() => setStep('details')} />
        </Centered>
      );
    }

    if (step === 'details') {
      const hash = tx?.cryptoTransactionId ?? null;
      // Mode test : la transaction est sur un réseau de test, l'explorateur du réseau principal ne la connaît pas.
      const explorer = hash && chainCfg?.explorerUrl && stripe?.mode !== 'test' ? buildExplorerTxUrl(chainCfg.explorerUrl, hash) : null;
      const status = tx ? buyProgress(tx).outcome : 'pending';
      return (
        <View style={{ gap: space[4] }}>
          <View style={{ alignItems: 'center', gap: 8, paddingTop: space[2] }}>
            <AssetIcon asset={asset} size={56} />
            <Text tabular style={{ fontFamily: fontFamily.bold, fontSize: 30, lineHeight: 38, color: colors.text }}>{`+${cryptoLabel(tx?.quoteCurrencyAmount)}`}</Text>
            <Text tabular style={{ fontSize: 15, color: colors.textSecondary }}>{tx?.baseCurrencyAmount != null ? `≈ ${money(tx.baseCurrencyAmount)}` : '—'}</Text>
          </View>
          <View style={{ borderRadius: 16, backgroundColor: colors.surface1, borderWidth: 1, borderColor: colors.border, paddingHorizontal: 18, paddingVertical: 6 }}>
            <Row label={t('buyStatus')} value={status === 'completed' ? t('buyStatusDone') : status === 'failed' ? t('buyStatusFailed') : t('buyStatusPending')} tone={status === 'completed' ? colors.up : status === 'failed' ? colors.danger : undefined} />
            <KPressable
              noScale
              onPress={() => {
                const v = hash ?? txId ?? '';
                if (!v) return;
                void Clipboard.setStringAsync(v);
                toast.success(t('copied'));
              }}
            >
              <Row label={t('buyTxId')} value={shortAddress(hash ?? txId ?? '—')} left={<Icon name="copy" size={14} color={colors.textSecondary} />} />
            </KPressable>
            <Row label={t('network')} value={chainNameOf(asset.chainId) ?? asset.chainId} left={<TokenIcon symbol="" logo={chainIconUrl(asset.chainId)} size={18} />} />
            <Row label={t('buyProvider')} value={isStripeSessionId(txId) ? 'Stripe' : 'MoonPay'} />
            <Row label={t('buyDate')} value={tx?.createdAt ? new Date(tx.createdAt).toLocaleString() : '—'} last />
          </View>
          {explorer ? <Button label={t('viewOnExplorer')} variant="secondary" icon="arrowUpRight" onPress={() => void Linking.openURL(explorer)} /> : null}
        </View>
      );
    }

    // step === 'failed'
    return (
      <Centered>
        <View style={{ alignSelf: 'center', width: 72, height: 72, borderRadius: 36, backgroundColor: mode === 'dark' ? 'rgba(255,77,94,0.18)' : '#FBE0E0', alignItems: 'center', justifyContent: 'center' }}>
          <View style={{ width: 48, height: 48, borderRadius: 24, backgroundColor: colors.danger, alignItems: 'center', justifyContent: 'center' }}>
            <Text style={{ color: '#FFFFFF', fontFamily: fontFamily.bold, fontSize: 26, lineHeight: 30 }}>!</Text>
          </View>
        </View>
        <Text style={{ fontSize: 22, fontFamily: fontFamily.bold, color: colors.text, textAlign: 'center' }}>{t('buyFailedTitle')}</Text>
        <Text style={{ fontSize: 15.5, lineHeight: 22, color: colors.textSecondary, textAlign: 'center' }}>{t('buyStripeFailedBody')}</Text>
        {tx?.failureReason ? <Text style={{ fontSize: 12.5, color: colors.textTertiary, textAlign: 'center' }}>{tx.failureReason}</Text> : null}
        <View style={{ height: space[3] }} />
        <Button label={t('retry')} loading={opening} onPress={() => void openStripe()} />
        <Button label={t('back')} variant="secondary" onPress={() => setStep('amount')} />
      </Centered>
    );
  })();

  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }}>
      <Stack.Screen options={{ headerShown: false }} />
      {/* En-tête commun (Envoyer, Recevoir, Swap, Acheter) : retour, titre centré, Mes achats à droite. */}
      <View style={{ paddingTop: insets.top + 8, paddingHorizontal: SCREEN_MARGIN }}>
        <View style={{ height: 56, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
          {showBack ? <HeadRound icon="back" label={t('back')} onPress={back} /> : <View style={{ width: 48 }} />}
          <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75} style={{ position: 'absolute', left: 60, right: 60, textAlign: 'center', fontSize: 21, lineHeight: 28, fontFamily: fontFamily.bold, color: colors.text }}>{title}</Text>
          {step === 'amount' && history.length > 0 ? <HeadRound icon="history" label={t('buyHistory')} onPress={() => setHistoryOpen(true)} /> : <View style={{ width: 48 }} />}
        </View>
      </View>

      {/* Saisie du montant : tout tient à l'écran, sans défilement (comme Coinbase). */}
      {step === 'amount' ? (
        <Animated.View key={step} entering={FadeInDown.duration(240)} style={{ flex: 1, padding: SCREEN_MARGIN, paddingTop: space[2], paddingBottom: insets.bottom + space[3] }}>
          {body}
        </Animated.View>
      ) : (
        <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ flexGrow: 1, padding: SCREEN_MARGIN, paddingTop: space[3], paddingBottom: insets.bottom + space[4] }}>
          <Animated.View key={step} entering={FadeInDown.duration(240)} style={{ flexGrow: 1 }}>
            {body}
          </Animated.View>
        </ScrollView>
      )}

      {/* La crypto et son réseau (comme Coinbase) : recherche, filtre réseau, prix et variation. */}
      <Sheet visible={pickOpen} onClose={() => setPickOpen(false)}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingBottom: 12, borderBottomWidth: 1, borderBottomColor: colors.border }}>
          <Text style={{ flex: 1, fontSize: 24, lineHeight: 30, fontFamily: fontFamily.bold, color: colors.text }}>{t('buy')}</Text>
          <HeadRound icon="close" label={t('close')} onPress={() => setPickOpen(false)} />
        </View>
        <View style={{ flexDirection: 'row', gap: 10, alignItems: 'center' }}>
          <View style={{ flex: 1 }}><Input icon="search" placeholder={t('searchCrypto')} value={search} onChangeText={setSearch} autoCapitalize="none" /></View>
          <NetworkDropdown chainIds={[...new Set(assets.map((a) => a.chainId))]} selected={netFilter} onPress={() => setNetMenu(true)} label={netFilter ? chainNameOf(netFilter) ?? netFilter : t('sendAllNetworks')} />
        </View>
        <View>
          {assets
            .filter((a) => (!netFilter || a.chainId === netFilter) && (!search.trim() || `${a.symbol} ${a.name} ${chainNameOf(a.chainId) ?? ''}`.toLowerCase().includes(search.trim().toLowerCase())))
            .map((a) => {
              const on = asset?.code === a.code;
              const q = quotes[a.cg];
              const up = (q?.change24h ?? 0) >= 0;
              return (
                <KPressable
                  key={a.code}
                  noScale
                  onPress={() => {
                    setAsset(a);
                    setPickOpen(false);
                    AsyncStorage.setItem(LAST_ASSET_KEY, a.code).catch(() => {});
                  }}
                  accessibilityRole="radio"
                  accessibilityState={{ selected: on }}
                  accessibilityLabel={`${a.symbol} ${chainNameOf(a.chainId) ?? a.chainId}`}
                  style={{ flexDirection: 'row', alignItems: 'center', gap: 14, minHeight: 72, marginHorizontal: -8, paddingHorizontal: 8, borderRadius: 14, backgroundColor: on ? colors.surface2 : 'transparent' }}
                >
                  <AssetIcon asset={a} size={50} />
                  <View style={{ flex: 1, minWidth: 0 }}>
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}>
                      <Text numberOfLines={1} style={{ flexShrink: 1, fontSize: 17, fontFamily: fontFamily.bold, color: colors.text }}>{isStablecoin(a.symbol) ? a.symbol : a.name}</Text>
                      <Icon name="verified" size={17} color={VERIFIED} />
                    </View>
                    <Text numberOfLines={2} style={{ fontSize: 14, color: colors.textSecondary }}>
                      {/* Le nom est déjà au-dessus : ici le réseau et ses frais, lisibles en entier. */}
                      {isStablecoin(a.symbol) ? (chainNameOf(a.chainId) ?? a.chainId) : `${a.symbol} · ${chainNameOf(a.chainId) ?? a.chainId}`}
                      {netFees[a.code] != null ? (
                        <Text style={{ color: netFees[a.code] < 0.01 ? colors.up : colors.textSecondary }}>{`\n${netFees[a.code] < 0.01 ? t('buyNetFree') : fill(t('buyNetFee'), { fee: money(netFees[a.code]) })}`}</Text>
                      ) : null}
                    </Text>
                  </View>
                  <View style={{ alignItems: 'flex-end' }}>
                    <Text tabular style={{ fontSize: 16, fontFamily: fontFamily.semibold, color: colors.text }}>{q ? money(q.price) : '—'}</Text>
                    {q ? <Text tabular style={{ fontSize: 14, fontFamily: fontFamily.semibold, color: up ? colors.up : colors.down }}>{`${up ? '▲' : '▼'} ${Math.abs(q.change24h).toFixed(2).replace('.', ',')} %`}</Text> : null}
                  </View>
                </KPressable>
              );
            })}
        </View>
      </Sheet>

      {/* Menu déroulant des réseaux (liquid glass). */}
      <GlassMenu
        visible={netMenu}
        title={t('network')}
        options={[{ key: 'all', label: t('sendAllNetworks'), icon: 'networks' as const }, ...[...new Set(assets.map((a) => a.chainId))].map((id) => ({ key: id, label: chainNameOf(id) ?? id, logo: chainIconUrl(id) ?? undefined }))]}
        value={netFilter ?? 'all'}
        onSelect={(k) => setNetFilter(k === 'all' ? null : k)}
        onClose={() => setNetMenu(false)}
      />

      {/* Acheter avec : Stripe (carte, banque, Link), ou recevoir depuis un autre wallet. */}
      <Sheet visible={methodOpen} onClose={() => setMethodOpen(false)}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingBottom: 12, borderBottomWidth: 1, borderBottomColor: colors.border }}>
          <Text style={{ flex: 1, fontSize: 24, lineHeight: 30, fontFamily: fontFamily.bold, color: colors.text }}>{t('buyWith')}</Text>
          <HeadRound icon="close" label={t('close')} onPress={() => setMethodOpen(false)} />
        </View>
        <View>
          {PAY_METHODS.map((m) => (
            <KPressable key={m} noScale onPress={() => { setMethod(m); setMethodOpen(false); }} accessibilityRole="radio" accessibilityState={{ selected: method === m }} accessibilityLabel={methodName(m)} style={{ flexDirection: 'row', alignItems: 'center', gap: 14, minHeight: 72 }}>
              <MethodLogo method={m} fiat={fiatCode} />
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text style={{ fontSize: 17, fontFamily: fontFamily.bold, color: colors.text }}>{methodName(m)}</Text>
                <Text numberOfLines={1} style={{ fontSize: 14, color: colors.textSecondary }}>{`${methodSub(m)} · ${t('buyByStripe')}`}</Text>
              </View>
              {method === m ? <Icon name="check" size={22} color={colors.text} /> : null}
            </KPressable>
          ))}
          <KPressable noScale onPress={() => { setMethodOpen(false); router.push('/receive'); }} accessibilityRole="button" accessibilityLabel={t('buyFromWallet')} style={{ flexDirection: 'row', alignItems: 'center', gap: 14, minHeight: 72 }}>
            <View style={{ width: 48, height: 34, borderRadius: 8, borderWidth: 1, borderColor: colors.border, alignItems: 'center', justifyContent: 'center' }}><Icon name="receive" size={20} color={colors.text} /></View>
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text style={{ fontSize: 17, fontFamily: fontFamily.bold, color: colors.text }}>{t('buyFromWallet')}</Text>
              <Text numberOfLines={1} style={{ fontSize: 14, color: colors.textSecondary }}>{t('buyFromWalletSub')}</Text>
            </View>
            <Icon name="chevron" size={16} color={colors.textSecondary} />
          </KPressable>
        </View>
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8 }}>
          <StripeLogo size={22} />
          <Text style={{ fontSize: 13.5, color: colors.textSecondary }}>{t('buyMethodNote')}</Text>
        </View>
        <Text style={{ fontSize: 13.5, lineHeight: 19, color: colors.textSecondary, textAlign: 'center' }}>{t('buyStripeNote')}</Text>
      </Sheet>

      {/* Mes achats : reprendre le suivi d'une commande */}
      <Sheet visible={historyOpen} onClose={() => setHistoryOpen(false)}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingBottom: 12, borderBottomWidth: 1, borderBottomColor: colors.border }}>
          <Text style={{ flex: 1, fontSize: 24, lineHeight: 30, fontFamily: fontFamily.bold, color: colors.text }}>{t('buyHistory')}</Text>
          <HeadRound icon="close" label={t('close')} onPress={() => setHistoryOpen(false)} />
        </View>
        <View>
          {history.map((h) => (
            <HistoryRow
              key={h.id}
              item={h}
              onPress={() => {
                setHistoryOpen(false);
                const known = STRIPE_ASSETS.find((a) => a.code === h.code) ?? { code: h.code, symbol: h.symbol, name: h.name, chainId: h.chainId, contract: h.contract, cg: '' };
                setAsset(known);
                setAmountText(String(h.fiatAmount));
                setTxId(h.id);
                setTx(null);
                const out = buyProgress({ status: h.status }).outcome;
                if (out === 'pending') setStep('processing');
                else {
                  void txOf(h.id).then(setTx, () => {});
                  setStep(out === 'failed' ? 'failed' : 'details');
                }
              }}
            />
          ))}
        </View>
      </Sheet>
    </View>
  );
}

function AssetIcon({ asset, size = 40, badge = true }: { asset: BuyAsset; size?: number; badge?: boolean }) {
  const fallback = useFallbackLogo(asset.chainId, asset.contract ?? undefined, asset.contract ? null : nativeCoinLogo(asset.chainId));
  const logo = embeddedTokenLogo(asset.symbol) ?? fallback;
  // Pastille du réseau, sauf sur la chaîne d'origine de la crypto (ETH sur Ethereum, SOL sur Solana, BTC sur Bitcoin).
  const home = (asset.symbol === 'ETH' && asset.chainId === 'ethereum') || (asset.symbol === 'SOL' && asset.chainId === 'solana') || (asset.symbol === 'BTC' && asset.chainId === 'bitcoin') || (asset.symbol === 'POL' && asset.chainId === 'polygon') || (asset.symbol === 'AVAX' && asset.chainId === 'avalanche');
  return <TokenIcon symbol={asset.symbol} logo={logo} seed={asset.contract ?? asset.code} size={size} badge={badge && !home ? chainIconUrl(asset.chainId) : null} />;
}

/** Logo Stripe officiel (tracé Simple Icons) : le « S » blanc sur le violet de la marque. */
function StripeLogo({ size = 36 }: { size?: number }) {
  return (
    <View style={{ width: size, height: size, borderRadius: size * 0.26, backgroundColor: BRAND_COLOR.stripe, alignItems: 'center', justifyContent: 'center' }}>
      <SvgXml xml={`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path fill="#FFFFFF" d="${BRAND_PATH.stripe}"/></svg>`} width={size * 0.58} height={size * 0.58} />
    </View>
  );
}

/** Logos officiels des moyens de paiement, dans un cadre de carte (comme sur les terminaux). */
function MethodLogo({ method, fiat }: { method: PayMethod; fiat: 'eur' | 'usd' }) {
  const { colors, mode } = useTheme();
  const ink = mode === 'dark' ? '#FFFFFF' : '#000000';
  const glyph = (d: string, fill: string, w: number) => <SvgXml xml={`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path fill="${fill}" d="${d}"/></svg>`} width={w} height={w} />;
  const frame = (child: React.ReactNode) => (
    <View style={{ width: 48, height: 34, borderRadius: 8, borderWidth: 1, borderColor: colors.border, backgroundColor: mode === 'dark' ? colors.surface2 : '#FFFFFF', alignItems: 'center', justifyContent: 'center', flexDirection: 'row', gap: 2 }}>
      {child}
    </View>
  );
  if (method === 'applepay') return frame(glyph(PAY_LOGO_PATH.applepay, ink, 34));
  if (method === 'googlepay') return frame(glyph(PAY_LOGO_PATH.googlepay, ink, 34));
  if (method === 'bank') return frame(fiat === 'eur' ? glyph(PAY_LOGO_PATH.sepa, mode === 'dark' ? '#8EA6FF' : '#2350A9', 32) : <Icon name="bank" size={20} color={colors.text} />);
  return frame(
    <>
      {glyph(PAY_LOGO_PATH.visa, mode === 'dark' ? '#FFFFFF' : BRAND_COLOR.visa, 20)}
      {/* Mastercard : ses deux disques et leur intersection, aux couleurs officielles. */}
      <SvgXml xml={'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 20"><circle cx="11" cy="10" r="8" fill="#EB001B"/><circle cx="21" cy="10" r="8" fill="#F79E1B"/><path fill="#FF5F00" d="M16 3.75a8 8 0 0 1 0 12.5 8 8 0 0 1 0-12.5"/></svg>'} width={19} height={12} />
    </>,
  );
}

/** Bouton du filtre réseau, en verre : les logos des réseaux empilés (2 × 2), puis la flèche. */
function NetworkDropdown({ chainIds, selected, onPress, label }: { chainIds: string[]; selected: string | null; onPress: () => void; label: string }) {
  const { colors } = useTheme();
  const g = useGlass();
  const shown = selected ? [selected] : chainIds.slice(0, 4);
  return (
    <KPressable onPress={onPress} haptic="light" accessibilityRole="button" accessibilityLabel={label} style={{ height: 52, paddingLeft: 10, paddingRight: 12, borderRadius: 26, backgroundColor: g.fill, flexDirection: 'row', alignItems: 'center', gap: 8 }}>
      <GlassSkin r={26} />
      {shown.length === 1 ? (
        <TokenIcon symbol="" logo={chainIconUrl(shown[0])} size={30} />
      ) : (
        <View style={{ width: 32, height: 32, flexDirection: 'row', flexWrap: 'wrap', gap: 2 }}>
          {shown.map((id) => <TokenIcon key={id} symbol="" logo={chainIconUrl(id)} size={15} />)}
        </View>
      )}
      <Icon name="caretDown" size={16} color={colors.text} />
    </KPressable>
  );
}

/** Le montant saisi : il « répond » à chaque touche (petit rebond). */
function AmountText({ label, empty, size = 44 }: { label: string; empty: boolean; size?: number }) {
  const { colors } = useTheme();
  const reduce = useReduceMotion();
  const k = useSharedValue(1);
  useEffect(() => {
    if (reduce) return;
    k.value = withSequence(withTiming(1.06, { duration: 70 }), withSpring(1, { damping: 12, stiffness: 260 }));
  }, [label, reduce, k]);
  const st = useAnimatedStyle(() => ({ transform: [{ scale: k.value }] }));
  return (
    <Animated.Text numberOfLines={1} adjustsFontSizeToFit style={[{ fontFamily: fontFamily.bold, fontSize: size, lineHeight: Math.round(size * 1.18), letterSpacing: -2, color: empty ? colors.textTertiary : colors.text, fontVariant: ['tabular-nums'] }, st]} accessibilityRole="text">
      {label}
    </Animated.Text>
  );
}

/** Ligne libellé → valeur des cartes de récapitulatif et de détail. */
function Row({ label, value, left, last, tone }: { label: string; value: string; left?: React.ReactNode; last?: boolean; tone?: string }) {
  const { colors } = useTheme();
  return (
    <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: space[3], minHeight: 52, borderBottomWidth: last ? 0 : 1, borderBottomColor: colors.border }}>
      <Text style={{ fontSize: 15, color: colors.textSecondary }}>{label}</Text>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flexShrink: 1 }}>
        {left}
        <Text tabular numberOfLines={1} style={{ fontSize: 15, fontFamily: fontFamily.semibold, textAlign: 'right', color: tone ?? colors.text }}>{value}</Text>
      </View>
    </View>
  );
}

/** Anneau qui tourne autour du logo pendant le traitement. */
function ProgressRing({ children }: { children: React.ReactNode }) {
  const { colors } = useTheme();
  const reduce = useReduceMotion();
  const spin = useSharedValue(0);
  useEffect(() => {
    if (reduce) return;
    spin.value = withRepeat(withTiming(1, { duration: 1600, easing: Easing.linear }), -1, false);
    return () => cancelAnimation(spin);
  }, [reduce, spin]);
  const style = useAnimatedStyle(() => ({ transform: [{ rotate: `${spin.value * 360}deg` }] }));
  const S = 156;
  const r = 72;
  const c = 2 * Math.PI * r;
  return (
    <View style={{ width: S, height: S, alignItems: 'center', justifyContent: 'center', alignSelf: 'center' }}>
      <Svg width={S} height={S} style={{ position: 'absolute' }}>
        <Circle cx={S / 2} cy={S / 2} r={r} stroke={colors.border} strokeWidth={6} fill="none" />
      </Svg>
      <Animated.View style={[{ position: 'absolute', width: S, height: S }, style]}>
        <Svg width={S} height={S}>
          <Circle cx={S / 2} cy={S / 2} r={r} stroke={colors.text} strokeWidth={6} fill="none" strokeLinecap="round" strokeDasharray={`${c * 0.32} ${c}`} />
        </Svg>
      </Animated.View>
      {children}
    </View>
  );
}

/** Étapes du traitement. */
function Stepper({ labels, states }: { labels: string[]; states: BuyStepState[] }) {
  const { colors } = useTheme();
  return (
    <View style={{ gap: space[3], alignSelf: 'stretch', paddingHorizontal: space[4] }}>
      {labels.map((l, i) => {
        const s = states[i] ?? 'todo';
        const bg = s === 'done' ? colors.up : s === 'failed' ? colors.danger : 'transparent';
        return (
          <View key={l} style={{ flexDirection: 'row', alignItems: 'center', gap: space[3] }}>
            <View style={{ width: 22, height: 22, borderRadius: 11, alignItems: 'center', justifyContent: 'center', backgroundColor: bg, borderWidth: s === 'todo' || s === 'active' ? 2 : 0, borderColor: s === 'active' ? colors.text : colors.border }}>
              {s === 'done' ? <Icon name="checkmark" size={12} color="#FFFFFF" weight="bold" /> : null}
              {s === 'failed' ? <Icon name="close" size={12} color="#FFFFFF" weight="bold" /> : null}
              {s === 'active' ? <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: colors.text }} /> : null}
            </View>
            <Text style={{ fontSize: 16, fontFamily: fontFamily.semibold, color: s === 'todo' ? colors.textTertiary : colors.text }}>{l}</Text>
          </View>
        );
      })}
    </View>
  );
}

function HistoryRow({ item, onPress }: { item: BuyRecord; onPress: () => void }) {
  const t = useT();
  const { colors } = useTheme();
  const out = buyProgress({ status: item.status }).outcome;
  const asset: BuyAsset = { code: item.code, symbol: item.symbol, name: item.name, chainId: item.chainId, contract: item.contract };
  return (
    <KPressable noScale onPress={onPress} style={{ flexDirection: 'row', alignItems: 'center', gap: 14, minHeight: 70 }}>
      <AssetIcon asset={asset} size={44} />
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text numberOfLines={1} style={{ fontSize: 16.5, fontFamily: fontFamily.bold, color: colors.text }}>{item.cryptoAmount != null ? `+${formatNumber(item.cryptoAmount)} ${item.symbol}` : item.symbol}</Text>
        <Text numberOfLines={1} style={{ fontSize: 13.5, color: colors.textSecondary }}>{`${formatFiat(item.fiatAmount)} ${fiatSymbol(item.fiat)} · ${new Date(item.at).toLocaleDateString()}`}</Text>
      </View>
      <Text style={{ fontSize: 13.5, fontFamily: fontFamily.semibold, color: out === 'completed' ? colors.up : out === 'failed' ? colors.danger : colors.textSecondary }}>
        {out === 'completed' ? t('buyStatusDone') : out === 'failed' ? t('buyStatusFailed') : t('buyStatusPending')}
      </Text>
    </KPressable>
  );
}

function Centered({ children }: { children: React.ReactNode }) {
  return <View style={{ flex: 1, justifyContent: 'center', alignItems: 'stretch', gap: space[3], paddingVertical: space[4] }}>{children}</View>;
}

function IllusDisc({ icon }: { icon: IconName }) {
  const { colors } = useTheme();
  return (
    <View style={{ alignSelf: 'center', width: 88, height: 88, borderRadius: 44, backgroundColor: colors.surface2, alignItems: 'center', justifyContent: 'center' }}>
      <Icon name={icon} size={40} color={colors.textSecondary} />
    </View>
  );
}

// Lecture seule : un portefeuille surveillé n'achète pas à son nom.
export default withWatchOnlyGate(BuyScreenInner);
