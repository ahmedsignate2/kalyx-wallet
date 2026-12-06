import { haptic } from "../lib/haptics";
import { withWatchOnlyGate } from '../ui/WatchOnlyGate';
import { useReduceMotion } from '../lib/reduceMotion';
import { sound } from "../lib/sound";
import React, { useEffect, useEffectEvent, useState, useRef } from 'react';
import { decimalSeparator, listChains } from '../src';
import { View, ScrollView } from 'react-native';
import { router } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Animated, { FadeIn, useAnimatedStyle, useSharedValue, withSpring } from 'react-native-reanimated';
import { LinearGradient } from 'expo-linear-gradient';
import { HeadRound } from '../ui/TabHeader';
import { swapTokenTint, withAlpha } from '../lib/tokenColors';
import { availableFrom, freshRaw } from '../lib/swapBalance';
import { beginSwap, useSwapBalances } from '../lib/useSwapBalances';
import { CHAIN_LOGO_SVG } from '../src/domain/chains/chainLogos.generated';
import { Stack, useLocalSearchParams } from 'expo-router';
import { Text, Button, Divider, TokenIcon, AmountKeypad, useFitKeypad, Chip, Sheet, TickerCountdownRing, Skeleton, EmptyState, Pressable as KPressable, Card } from '../ui/kit';
import { BridgeProgress } from '../ui/BridgeProgress';
import { SuccessModal } from '../ui/SuccessModal';
import { ConfirmUnlock } from '../ui/ConfirmUnlock';
import { notifyAndLog } from '../lib/notificationCenter';
import { trackTx } from '../lib/pendingTx';
import { useReferral } from '../lib/referral';
import { friendlyTxError } from '../lib/txError';
import { Icon } from '../ui/icon';
import { useTheme } from '../ui/theme';
import { toast } from '../lib/toast';
import { space, SCREEN_MARGIN, springs, radii, fontFamily } from '../ui/tokens';
import { useWallet, type Unlock } from '../lib/walletStore';
import { useT } from '../lib/settingsStore';
import { fill } from '../lib/i18n';
import { createTicker, useTicker } from '../lib/ticker';
import { Rise } from '../ui/nova';
import {
  getAdapter,
  withTimeout,
  getErc20Tokens,
  getAdapterV2,
  getBestQuote,
  parseAmount,
  formatTokenAmount,
  formatInputAmount,
  formatFiat,
  isWalletError,
  NATIVE_TOKEN,
  estimateGasReserve,
  STONFI_TON_RESERVE,
  type ChainAdapter,
  type GasReserve,
  type SwapQuote
} from '../src';
import { useTokenStore, type Tok } from '../lib/tokenStore';
import { usePortfolioStore } from '../lib/portfolio';
import { TokenPicker } from '../ui/TokenPicker';

/** Durée de validité d'un devis avant auto-actualisation (s). */
const QUOTE_TTL_S = 30;
const isPositive = (v: number) => v > 0;

// Clés i18n des étapes du swap (traduites à l'affichage via t()).
const STATUS_KEY = {
  approving: 'stApproving',
  approvalWait: 'stApprovalWait',
  swapping: 'stSwapping',
  confirming: 'stConfirming',
} as const;

/**
 * Réserve de natif pour un ÉCHANGE. Sur TON, STON.fi fait joindre ~0,3 TON de
 * gas au message (l'essentiel revient en excédent) : la réserve d'un envoi
 * simple (0,01 TON) laissait « Max » proposer un montant que le portefeuille ne
 * pouvait pas payer, et l'échange échouait à la simulation.
 */
function swapGasReserve(adapter: ChainAdapter): Promise<GasReserve> {
  if (adapter.config.family === 'ton') return Promise.resolve({ raw: STONFI_TON_RESERVE, live: false });
  return estimateGasReserve(adapter);
}

function isNativeTokenAddress(address?: string): boolean {
  if (!address) return false;
  const a = address.toLowerCase();
  return (
    a === '0x0000000000000000000000000000000000000000' ||
    a === '0xeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee' ||
    a === '11111111111111111111111111111111' ||
    a === NATIVE_TOKEN.toLowerCase()
  );
}

/** Commission Kalyx en % (0,25 %, 0,05 %…) : deux décimales, zéros de fin retirés. */
const fmtFeePct = (fraction: number) => (Math.round(fraction * 10_000) / 100).toFixed(2).replace(/\.?0+$/, '').replace('.', decimalSeparator());

function SwapInner() {
  const { colors, mode, tints } = useTheme();
  const insets = useSafeAreaInsets();
  const fitPad = useFitKeypad();
  const t = useT();
  const activeChain = useWallet((s) => s.activeChain);
  const setActiveChain = useWallet((s) => s.setActiveChain);
  // Jeton « Tu donnes » choisi sur un AUTRE réseau : on bascule, puis on le sélectionne dès que sa liste est là.
  const pendingFrom = useRef<{ chainId: string; address: string } | null>(null);
  const pendingTo = useRef<{ chainId: string; address: string } | null>(null);
  /** Destination choisie dont la liste n'est pas encore là : pas de devis tant qu'elle n'est pas appliquée. */
  const [awaitingTo, setAwaitingTo] = useState(false);
  // Liste qui n'arrive jamais (réseau muet) : le devis n'est pas bloqué pour toujours.
  const reportOffline = useEffectEvent(() => toast.error(t('errNetworkOffline')));
  useEffect(() => {
    if (!awaitingTo) return;
    const id = setTimeout(() => {
      if (!pendingTo.current) return;
      pendingTo.current = null;
      setAwaitingTo(false);
      reportOffline();
    }, 15_000);
    return () => clearTimeout(id);
  }, [awaitingTo]);
  /** `params.to` appliqué UNE fois : il ne doit plus écraser un choix fait ensuite. */
  const paramToApplied = useRef(false);
  /** Jeton d'arrivée choisi par l'utilisateur (sélecteur ou inversion) : le défaut ne le remplace plus. */
  const toChosen = useRef(false);
  const account = useWallet((s) => s.account);
  const executeSwap = useWallet((s) => s.executeSwap);
  const chain = getAdapter(activeChain).config;

  const fetchTokens = useTokenStore(s => s.fetchTokens);
  const tokensByChain = useTokenStore(s => s.tokensByChain);

  useEffect(() => {
    fetchTokens(activeChain);
  }, [activeChain, fetchTokens]);
  // TON : échanges STON.fi, sur TON seulement (src/domain/swap/stonfi.ts).
  const available = !chain.testnet && (chain.family === 'evm' || chain.family === 'solana' || chain.family === 'ton');

  const [from, setFrom] = useState(0);
  const [to, setTo] = useState(1);
  const [toChain, setToChain] = useState(activeChain); // chaîne de destination (bridge)
  const [amount, setAmount] = useState('');
  const [quote, setQuote] = useState<SwapQuote | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [pickerState, setPickerState] = useState<{ visible: boolean; side: 'from' | 'to' }>({ visible: false, side: 'from' });
  const [slippage, setSlippage] = useState('0.005');
  // Compte à rebours hors état React : l'écran ne lit que « actif ou non », l'anneau lit les secondes.
  const [countdown] = useState(() => createTicker(0));
  const countdownActive = useTicker(countdown, isPositive);
  const [stale, setStale] = useState(false);
  const countdownInterval = useRef<ReturnType<typeof setInterval> | null>(null);
  // Valeur courante du compteur, lue par l'intervalle (un updater setState doit rester pur).
  const countdownRef = useRef(0);
  /*
   * Génération du devis : incrémentée à chaque requête ET à chaque reset() (montant,
   * jeton, réseau, glissement changés). Un devis en vol d'une génération dépassée
   * est jeté : jamais de devis affiché (ni confirmable) pour un autre montant.
   */
  const quoteGen = useRef(0);

  /**
   * Réserve de gas DYNAMIQUE (estimée sur le RPC du réseau actif) : ce qu'on
   * garde de natif pour que la tx passe. `null` = pas encore chargée.
   */
  const [gasReserve, setGasReserve] = useState<GasReserve | null>(null);
  /** Estimation sans réponse après 8 s : « Disponible » propose de réessayer. */
  const [gasSlow, setGasSlow] = useState(false);
  const [gasNonce, setGasNonce] = useState(0);
  useEffect(() => {
    let cancelled = false;
    setGasReserve(null);
    setGasSlow(false);
    /*
     * L'estimation n'est JAMAIS remplacée par le repli bas au bout d'un délai :
     * elle s'applique dès qu'elle arrive, même tard. Passé 8 s, on propose
     * seulement de relancer (RPC de frais suspendu) au lieu d'un « … » sans fin.
     */
    const slow = setTimeout(() => {
      if (!cancelled) setGasSlow(true);
    }, 8000);
    swapGasReserve(getAdapter(activeChain))
      .then((r: GasReserve) => {
        if (!cancelled) setGasReserve(r);
      })
      .catch(() => {
        if (!cancelled) setGasSlow(true);
      })
      .finally(() => clearTimeout(slow));
    return () => {
      cancelled = true;
      clearTimeout(slow);
    };
  }, [activeChain, gasNonce]);

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [step, setStep] = useState<string | null>(null);
  // Succès : hash + résumé (capturés avant reset) pour l'écran animé.
  const [success, setSuccess] = useState<{ hash: string; summary: string; isBridge?: boolean; fromChain?: string; toChain?: string } | null>(null);
  const [held, setHeld] = useState<Tok[]>([]);
  /** Branché plus bas sur useSwapBalances (déclaré après le choix du jeton source). */
  const seedHeldRef = useRef<{ seed: (chainId: string, owner: string, list: { token: string; raw: bigint }[], gen: number) => void; gen: () => number }>({ seed: () => {}, gen: () => 0 });
  const params = useLocalSearchParams<{ contract?: string; to?: string; toChain?: string }>();
  /*
   * Réseau d'arrivée imposé par l'appelant (paiement marchand : « Transférer des
   * fonds vers Ethereum »), appliqué UNE fois et seulement s'il existe.
   */
  const paramChainApplied = useRef(false);
  useEffect(() => {
    const c = String(params.toChain ?? '');
    if (paramChainApplied.current || !c) return;
    paramChainApplied.current = true;
    if (listChains({ includeTestnets: false }).some((x) => x.id === c)) setToChain(c);
  }, [params.toChain]);

  // Tokens réellement détenus sur la chaîne active → swappables même hors liste curée.
  useEffect(() => {
    let cancelled = false;
    setHeld([]);
    if (!account?.address) return;
    const chainId = activeChain;
    const owner = account.address;
    const genAtLoad = seedHeldRef.current.gen();
    const loaded = (list: Tok[]) => {
      if (cancelled) return;
      setHeld(list);
      // Leurs soldes s'affichent tout de suite (tenus pour vieux : une lecture directe suit).
      seedHeldRef.current.seed(
        chainId,
        owner,
        list.flatMap((tk) => {
          const bal = (tk as Tok & { balance?: bigint }).balance;
          return typeof bal === 'bigint' ? [{ token: tk.address, raw: bal }] : [];
        }),
        genAtLoad,
      );
    };

    if (chain.family === 'evm') {
      getErc20Tokens(chain, account.address)
        .then((detected) => {
          loaded(detected.map((tk) => ({ symbol: tk.symbol, address: tk.contract, decimals: tk.decimals, logo: tk.logo, balance: tk.raw })));
        })
        .catch(() => loaded([]));
    } else if (chain.family === 'ton') {
      // Jettons détenus, par adresse brute du maître (même forme que la liste STON.fi).
      getAdapterV2(activeChain)
        .listTokens?.(account.address)
        .then((detected) => {
          loaded(detected.map((tk) => ({ symbol: tk.symbol, address: String(tk.id), decimals: tk.decimals, logo: tk.logo, balance: tk.raw })));
        })
        .catch(() => loaded([]));
    } else if (chain.family === 'solana') {
      const adapter = getAdapter(activeChain) as any;
      if (adapter.getSplTokens) {
        adapter.getSplTokens(account.address)
          .then((detected: any[]) => {
            loaded(detected.map((tk) => ({ symbol: tk.symbol, address: tk.mint, decimals: tk.decimals, logo: tk.logo, balance: tk.raw })));
          })
          .catch(() => loaded([]));
      } else loaded([]);
    } else loaded([]);

    return () => {
      cancelled = true;
    };
  }, [activeChain, chain, account?.address]);

  // Liste source = tokens curés + tokens détenus non déjà listés (dédupliqués par adresse).
  const curated = tokensByChain[activeChain] ?? [];
  const curatedAddrs = new Set(curated.map((tk) => tk.address.toLowerCase()));
  const fromTokens = [...curated, ...held.filter((tk) => !curatedAddrs.has(tk.address.toLowerCase()))];

  // Réseau changé depuis le sélecteur : sélectionner le jeton demandé quand sa liste est chargée.
  const applyPendingFrom = useEffectEvent(() => {
    const p = pendingFrom.current;
    if (!p || p.chainId !== activeChain) return;
    const idx = fromTokens.findIndex((tk) => tk.address.toLowerCase() === p.address.toLowerCase());
    if (idx >= 0) {
      setFrom(idx);
      pendingFrom.current = null;
    }
  });
  useEffect(() => {
    applyPendingFrom();
  }, [activeChain, fromTokens.length]);

  // Pré-sélection si on arrive depuis le portefeuille avec un token précis.
  const selectParamToken = useEffectEvent(() => {
    if (!params.contract) return;
    const idx = fromTokens.findIndex((tk) => tk.address.toLowerCase() === String(params.contract).toLowerCase());
    if (idx >= 0) setFrom(idx);
  });
  useEffect(() => {
    selectParamToken();
  }, [params.contract, fromTokens.length]);

  useEffect(() => {
    if (toChain !== activeChain) {
      fetchTokens(toChain);
    }
  }, [toChain, activeChain, fetchTokens]);


  const reset = () => {
    quoteGen.current += 1; // tout devis encore en vol devient caduc
    setQuote(null);
    setConfirming(false);
    setError(null);
    setStale(false);
  };

  const fromTok = fromTokens[from] ?? fromTokens[0];
  const toTokens = tokensByChain[toChain] ?? [];

  // Destination choisie avant que la liste de son réseau soit chargée : appliquée à son arrivée.
  const applyPendingTo = useEffectEvent(() => {
    const p = pendingTo.current;
    if (p && p.chainId !== toChain) {
      // Réseau d'arrivée changé depuis : ce choix n'a plus d'objet.
      pendingTo.current = null;
      setAwaitingTo(false);
      return;
    }
    if (!p || !toTokens.length) return;
    const idx = toTokens.findIndex((tk) => tk.address.toLowerCase() === p.address.toLowerCase());
    pendingTo.current = null;
    setAwaitingTo(false);
    if (idx >= 0) setTo(idx);
    else toast.error(t('errInvalidToken')); // liste chargée sans lui : dit, jamais remplacé en silence
  });
  useEffect(() => {
    applyPendingTo();
  }, [toChain, toTokens.length]);

  const toTok = toTokens[to] ?? toTokens[0];

  /*
   * JETON D'ARRIVÉE PAR DÉFAUT : un stablecoin connu (USDC, puis USDT).
   * Avant, c'était simplement le 2e jeton de la liste du réseau, qui pouvait
   * être un mème inconnu (« POOF » sur Ethereum) : mauvais signal pour un
   * wallet qui protège des arnaques. Un choix explicite (sélecteur, lien
   * d'arrivée, inversion) n'est jamais remplacé.
   */
  const pickDefaultTo = useEffectEvent(() => {
    if (toChosen.current || paramToApplied.current || pendingTo.current || params.to) return;
    if (!toTokens.length) return;
    const fromAddr = fromTok?.address.toLowerCase();
    for (const sym of ['USDC', 'USDT', 'USD₮']) {
      const idx = toTokens.findIndex((tk) => tk.symbol.toUpperCase() === sym && tk.address.toLowerCase() !== fromAddr);
      if (idx >= 0) {
        setTo(idx);
        return;
      }
    }
  });
  useEffect(() => {
    pickDefaultTo();
  }, [toChain, toTokens.length, fromTok?.address]);

  // Arrivée depuis une fiche token ou le marché : le token demandé en destination.
  const selectParamTo = useEffectEvent(() => {
    const sym = String(params.to ?? '').toLowerCase();
    if (!sym || paramToApplied.current) return;
    const idx = toTokens.findIndex((tk) => tk.symbol.toLowerCase() === sym);
    if (idx >= 0) {
      setTo(idx);
      paramToApplied.current = true;
    }
  });
  useEffect(() => {
    selectParamTo();
  }, [params.to, toTokens.length]);
  const isBridge = toChain !== activeChain;
  const flip = useSharedValue(0);
  const flipStyle = useAnimatedStyle(() => ({ transform: [{ rotate: `${flip.value * 180}deg` }] }));
  /*
   * INVERSION EN ORBITE : les deux cartes échangent leur place en tournant
   * l'une autour de l'autre — celle du haut passe par la droite, l'autre par
   * la gauche, en se rétrécissant au croisement. L'état est inversé tout de
   * suite ; chaque carte part de l'ancienne place de l'autre et revient à la
   * sienne. Distance = hauteur d'une carte + l'écart, mesurée.
   */
  const reduceMotion = useReduceMotion();
  const orbit = useSharedValue(1);
  const [blockH, setBlockH] = useState(0);
  const dist = blockH + space[2];
  const topOrbitStyle = useAnimatedStyle(() => {
    const k = Math.sin(orbit.value * Math.PI);
    return { zIndex: 2, transform: [{ translateY: dist * (1 - orbit.value) }, { translateX: 34 * k }, { scale: 1 - 0.08 * k }] };
  });
  const bottomOrbitStyle = useAnimatedStyle(() => {
    const k = Math.sin(orbit.value * Math.PI);
    return { zIndex: 1, transform: [{ translateY: -dist * (1 - orbit.value) }, { translateX: -34 * k }, { scale: 1 - 0.08 * k }], opacity: 1 - 0.25 * k };
  });

  const onFlip = () => {
    if (isBridge) return;
    haptic.heavy();
    // Un montant tiré d'un cran (« Max » de l'ancien jeton) ne vaut rien pour l'autre : effacé.
    if (sliderPct != null) setAmount('');
    setSliderPct(null);
    toChosen.current = true;
    setFrom(to);
    setTo(from);
    reset();
    stopCountdown();
    flip.value = 0;
    flip.value = withSpring(1, springs.snappy);
    if (!reduceMotion && blockH > 0) {
      orbit.value = 0;
      orbit.value = withSpring(1, { damping: 17, stiffness: 150, mass: 0.9 });
    }
  };

  const owner = account?.address;
  const srcNative = !!fromTok && isNativeTokenAddress(fromTok.address);
  /** Confirmation ou exécution en cours : rafraîchissements suspendus. */
  const pausedRef = useRef(false);
  const sb = useSwapBalances({ chainId: activeChain, owner, srcToken: fromTok?.address ?? null, srcNative, pausedRef });
  // Le hook dépend de `fromTok`, lui-même tiré de la liste détenue : d'où ce relais par ref.
  seedHeldRef.current = { seed: sb.seedHeld, gen: sb.currentGen };
  const { srcEntry, gasEntry, swapPending } = sb;
  /** Lecture du solde en échec : « Disponible » propose de réessayer. */
  const balanceError = srcEntry?.status === 'error' || (srcNative && !gasReserve && gasSlow);
  const retryBalance = () => {
    sb.retry(); // déjà en vol : sans effet
    if (srcNative && !gasReserve) setGasNonce((n) => n + 1);
  };
  /**
   * Solde DISPONIBLE pour l'échange : solde brut moins la réserve de gas si
   * le jeton source est la monnaie native ; null tant que l'un des deux est
   * inconnu. Les raccourcis (Max, curseur) et la validation n'utilisent que lui.
   */
  const availableOrNull = (): bigint | null => (fromTok ? availableFrom(srcEntry, srcNative, gasReserve?.raw ?? null) : null);
  const getAvailable = (): bigint => availableOrNull() ?? 0n;

  const [sliderPct, setSliderPct] = useState<number | null>(null);
  /** Disponible pas encore lu : le curseur attend (un cran calculé sur 0 restait faux). */
  const balanceUnknown = swapPending || availableOrNull() == null;
  const setPercent = (pct: bigint) => {
    if (!fromTok) return;
    const avail = getAvailable();
    setAmount(avail > 0n ? formatInputAmount((avail * pct) / 100n, fromTok.decimals) : '0');
  };
  const onMax = () => {
    if (balanceUnknown) return; // pas de « Max » calculé sur un solde pas encore lu
    setSliderPct(100);
    setPercent(100n);
    reset();
    stopCountdown();
  };
  /*
   * Changer de jeton source ou de réseau EFFACE le cran : l'ancienne part ne
   * vaut rien pour l'autre jeton, et ses soldes ne sont pas encore relus.
   */
  const sliderPctRef = useRef(sliderPct);
  sliderPctRef.current = sliderPct;
  const clearSliderAmount = useEffectEvent(() => {
    // Un montant tiré d'un cran (« Max » de l'ancien jeton) n'a plus de sens : on l'efface aussi.
    if (sliderPctRef.current != null) {
      setAmount('');
      reset(); // le devis portait sur l'ancien montant
      stopCountdown();
    }
    setSliderPct(null);
  });
  useEffect(() => {
    clearSliderAmount();
  }, [fromTok?.address, activeChain, account?.address]);

  // Auto-refresh du devis : en PAUSE pendant la confirmation/exécution (sinon
  // la fenêtre PIN se fermait au milieu de la saisie) et STOPPÉ après une erreur
  // (sinon on spammait l'API toutes les 15 s sans route).
  useEffect(() => {
    pausedRef.current = confirming || step !== null;
  }, [confirming, step]);
  const stopCountdown = () => {
    if (countdownInterval.current) clearInterval(countdownInterval.current);
    countdownInterval.current = null;
    countdownRef.current = 0;
    countdown.set(0);
  };
  const startCountdown = () => {
    stopCountdown();
    countdownRef.current = QUOTE_TTL_S;
    countdown.set(QUOTE_TTL_S);
    countdownInterval.current = setInterval(() => {
      if (pausedRef.current) return; // on gèle le compteur tant qu'on confirme
      // Devis relancé HORS de l'updater : le mode strict peut appeler un updater deux fois (double devis).
      const expired = countdownRef.current <= 1;
      countdownRef.current = expired ? QUOTE_TTL_S : countdownRef.current - 1;
      countdown.set(countdownRef.current);
      if (expired) void onQuote({ auto: true });
    }, 1000);
  };

  /** Vérifications locales AVANT tout appel réseau (messages immédiats et précis). */
  const preflight = async (raw: bigint): Promise<string | null> => {
    if (!isBridge && fromTok.address.toLowerCase() === toTok.address.toLowerCase()) return t('swapTwoTokens');
    // Échange précédent pas encore abouti : les soldes du réseau ne sont pas fiables.
    if (swapPending) return t('errSwapPending');
    /*
     * LISTE BLANCHE : un échange ne peut pas vider le portefeuille vers un faux
     * jeton, car la destination n'est choisie QUE dans la liste curée du réseau
     * (TokenPicker, `toTokens`). Si ce choix s'élargit un jour (jeton collé,
     * recherche), il faudra y appliquer assertDappAllowed comme ailleurs.
     */
    // Solde inconnu, en erreur ou lu il y a plus de 30 s : relu avant de juger les fonds (jamais pris pour 0).
    let bal = freshRaw(srcEntry, Date.now());
    if (bal == null) {
      try {
        bal = await sb.readSrc(); // partage une lecture déjà en vol ; bornée à 15 s
      } catch {
        // Jamais de devis sur un solde qu'on n'a pas pu lire (l'indexeur peut être en retard).
        return t('errBalanceUnreadable');
      }
    }
    // Réserve : celle du state, ou ré-estimée à la volée (8 s au plus) ; inestimable → le devis tranchera.
    let reserve: bigint;
    try {
      reserve = gasReserve?.raw ?? (await withTimeout(swapGasReserve(getAdapter(activeChain)), 8000, () => new Error('timeout'))).raw;
    } catch {
      return null;
    }
    const reserveStr = `${formatTokenAmount(reserve, chain.nativeDecimals)} ${chain.nativeSymbol}`;
    if (srcNative) {
      // Deux cas distincts : pas même de quoi payer le gas / montant trop grand une fois le gas réservé.
      if (bal < reserve) return t('errGasBelowMinimum').replace('{amount}', reserveStr);
      if (raw > bal - reserve) return t('errAboveAvailable').replace('{amount}', reserveStr);
    } else {
      if (raw > bal) return t('errInsufficientFunds');
      // Token SPL/ERC-20 : le natif du wallet doit couvrir le gas estimé.
      try {
        // Natif lu il y a plus de 30 s : relu, comme le solde du jeton (lecture bornée à 15 s).
        const native = freshRaw(gasEntry, Date.now()) ?? (await sb.readGas());
        if (native < reserve) return t('errNeedNativeForGas').replace('{amount}', reserveStr);
      } catch {
        /* réseau muet : on laisse le devis trancher */
      }
    }
    return null;
  };

  const onQuote = async (opts: { auto?: boolean } = {}) => {
    if (!fromTok || !toTok || !account) return;
    if (opts.auto && pausedRef.current) return;
    let raw: bigint;
    try {
      raw = parseAmount(amount, fromTok.decimals).raw;
    } catch (e) {
      stopCountdown();
      reset();
      setError(isWalletError(e) && /décimales/.test(e.message) ? t('errTooManyDecimals').replace('{max}', String(fromTok.decimals)) : t('amountInvalid'));
      return;
    }
    if (!opts.auto) reset();
    // Génération de CETTE requête : une plus récente, ou un reset(), la rend caduque.
    const gen = ++quoteGen.current;
    const latest = () => gen === quoteGen.current;
    if (!opts.auto) {
      const pre = await preflight(raw);
      if (!latest()) return; // montant ou jeton changé pendant les vérifications
      if (pre) {
        stopCountdown();
        setError(pre);
        return;
      }
      setLoading(true);
    }
    try {
      const w = useWallet.getState();
      const storedAccount = w.accounts.find((a) => a.index === w.activeAccountIndex) ?? w.accounts[0];
      const toFamily = getAdapter(toChain).config.family;
      let targetAddress = account.address;
      if (toFamily === 'solana') targetAddress = storedAccount?.solAddress ?? '';
      else if (toFamily === 'bitcoin') targetAddress = storedAccount?.btcAddress ?? '';
      else if (toFamily === 'evm') targetAddress = storedAccount?.evmAddress ?? account.address;
      else if (toFamily === 'ton') targetAddress = account.address; // TON → TON : même adresse

      // Taux du parrainage (relais) ; un premier swap gratuit ne vaut que jusqu'à 100 $.
      const ref = useReferral.getState();
      const firstBps = ref.applyRate();
      const ask = () => getBestQuote({
        fromChainId: activeChain,
        toChainId: toChain,
        fromToken: fromTok.address,
        toToken: toTok.address,
        fromAmount: raw.toString(),
        fromAddress: account.address,
        toAddress: targetAddress,
        slippage: Number(slippage),
        fromTokenInfo: { symbol: fromTok.symbol, decimals: fromTok.decimals, logo: fromTok.logo },
        toTokenInfo: { symbol: toTok.symbol, decimals: toTok.decimals, logo: toTok.logo },
      });
      let q = await ask();
      if (q && firstBps === 0 && q.fromAmountUsd > 100 && ref.applyRate(q.fromAmountUsd) > 0) q = await ask();
      if (!latest()) return; // devis d'un ancien montant/jeton : jamais affiché
      if (!q) {
        setError(t('noRoute'));
        stopCountdown();
        return;
      }
      setError(null);
      setStale(false);
      setQuote(q);
      if (!countdownInterval.current) startCountdown();
    } catch (e) {
      console.warn('[swap] devis impossible :', e instanceof Error ? e.message : e);
      if (!latest()) return; // échec d'une requête dépassée : rien à signaler
      if (opts.auto) {
        // Le devis affiché reste utilisable mais peut être dépassé : on le signale sans le retirer.
        setStale(true);
      } else {
        setError(friendlyTxError(e, t));
        stopCountdown();
      }
    } finally {
      if (!opts.auto) setLoading(false);
    }
  };

  useEffect(() => {
    return () => { if (countdownInterval.current) clearInterval(countdownInterval.current); };
  }, []);


  // Un échange en cours n'est jamais relancé (feuille fermée puis rouverte pendant la diffusion).
  const inFlight = useRef<Promise<void> | null>(null);
  const onConfirm = (unlock: Unlock): Promise<void> => {
    if (inFlight.current) return inFlight.current;
    const run = executeConfirmed(unlock).finally(() => { inFlight.current = null; });
    inFlight.current = run;
    return run;
  };
  const executeConfirmed = async (unlock: Unlock) => {
    if (!quote) return;
    if (stale) throw new Error(t('errQuoteExpired')); // devenu périmé pendant la saisie du code
    setStep(t('preparing'));
    sound.send();
    try {
      const hash = await executeSwap(quote, unlock, (s) => setStep(t(STATUS_KEY[s])));
      // Parrainage : le relais vérifie ce swap on-chain (amis actifs, montant économisé).
      useReferral.getState().reportSwap({ address: account?.address ?? '', family: chain.family, chainId: chain.evmChainId, tx: hash, usd: quote.fromAmountUsd, feeApplied: quote.kalyxFeeApplied ?? 0 });
      usePortfolioStore.getState().invalidate();
      haptic.success();
      sound.success();
      const summary = `${amount.replace('.', ',')} ${fromTok.symbol} → ≈ ${formatTokenAmount(quote.toAmount, quote.toToken.decimals)} ${toTok.symbol}`;
      stopCountdown();
      reset();
      setConfirming(false);
      setAmount('');
      setSliderPct(null);
      setSuccess({ hash, summary, isBridge, fromChain: activeChain, toChain: toChain });
      notifyAndLog('tx', isBridge ? t('bridgeSent') : t('swapExecuted'), summary);
      /*
       * Soldes du réseau mis de côté jusqu'à l'ISSUE de l'échange (le nœud rend
       * encore ceux d'avant) ; relus dès qu'il est confirmé, échoué ou expiré.
       */
      const settle = beginSwap(activeChain, owner);
      void trackTx({ hash, chainId: activeChain, kind: 'swap', short: `${amount} ${fromTok.symbol} → ${toTok.symbol}`, label: summary, chains: isBridge ? [activeChain, toChain] : [activeChain] })
        .then((st) => settle(st === 'confirmed' || st === 'failed' || st === 'expired'))
        .catch(() => settle(false)); // suivi en échec : le plafond de 3 min libérera
    } catch (e) {
      // Devis probablement invalide après un échec (prix, blockhash, nonce) : on
      // l'invalide pour forcer un nouveau devis avant toute nouvelle tentative.
      setStale(true);
      throw e;
    } finally { setStep(null); }
  };

  const fromChainCfg = chain;
  const toChainCfg = getAdapter(toChain).config;
  const impact = quote && quote.fromAmountUsd > 0 ? ((quote.toAmountUsd - quote.fromAmountUsd) / quote.fromAmountUsd) * 100 : null;
  const impactLevel: 'none' | 'warning' | 'danger' = impact == null ? 'none' : impact <= -10 ? 'danger' : impact <= -3 ? 'warning' : 'none';
  const routeTitle = quote
    ? isBridge
      ? fill(t('swapRouteBridge'), { tool: quote.toolName, from: fromChainCfg.name, to: toChainCfg.name })
      : fill(t('swapRouteOn'), { tool: quote.toolName, chain: fromChainCfg.name })
    : null;
  const routeDuration = quote && quote.durationSec > 0
    ? quote.durationSec < 60 ? fill(t('durSeconds'), { n: String(quote.durationSec) }) : fill(t('durMinutes'), { n: String(Math.round(quote.durationSec / 60)) })
    : '';
  const routeSentence = routeTitle ? `${routeTitle}${routeDuration ? ` · ${routeDuration}` : ''}. ` : null;
  /*
   * TAUX : « 1 ETH ≈ 3 322,24 USDC ». Ce qu'on regarde d'abord sur un échange,
   * avant même les frais. Petits taux (USDC → ETH) : quatre chiffres significatifs.
   */
  const rate = quote && fromTok && toTok && quote.fromAmount > 0n
    ? (Number(quote.toAmount) / 10 ** quote.toToken.decimals) / (Number(quote.fromAmount) / 10 ** fromTok.decimals)
    : null;
  const rateText = rate != null && Number.isFinite(rate) && rate > 0
    ? `1 ${fromTok!.symbol} ≈ ${rate >= 1 ? formatFiat(rate) : Number(rate.toPrecision(4)).toString().replace('.', decimalSeparator())} ${toTok!.symbol}`
    : null;
  const slippagePct = `${(Number(slippage) * 100).toFixed(1).replace('.', decimalSeparator())} %`;
  const [advanced, setAdvanced] = useState(false);
  const [review, setReview] = useState(false);

  const TokenBlock = ({ label, tok, chainId, value, onPick, right, bottom, muted }: { label: string; tok: Tok | undefined; chainId: string; value: string; onPick: () => void; right?: React.ReactNode; bottom?: React.ReactNode; muted?: boolean }) => (
    // Même carte que celles d'Envoyer : fond léger, contour fin, coins de 28.
    <View style={{ padding: 18, gap: 10, borderRadius: 16, backgroundColor: colors.surface1, borderWidth: 1, borderColor: colors.border }}>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 10 }}>
        <Text style={{ fontSize: 15, fontFamily: fontFamily.semibold, color: colors.textSecondary }}>{label}</Text>
        {right}
      </View>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: space[3] }}>
        <Text tabular numberOfLines={1} adjustsFontSizeToFit style={{ flex: 1, fontSize: 40, lineHeight: 48, fontFamily: fontFamily.bold, letterSpacing: -1, color: muted ? colors.textTertiary : colors.text }}>{value || '0'}</Text>
        <KPressable onPress={onPick} accessibilityLabel={`${label} : ${tok?.symbol ?? ''}`} style={{ flexDirection: 'row', alignItems: 'center', gap: 8, height: 52, paddingLeft: 6, paddingRight: 14, borderRadius: 26, backgroundColor: colors.surface2, borderWidth: 1, borderColor: colors.border }}>
          {tok ? <TokenIcon symbol={tok.symbol} logo={tok.logo} seed={tok.address} size={40} /> : <Skeleton width={40} height={40} round />}
          <View>
            <Text style={{ fontSize: 16, fontFamily: fontFamily.bold, color: colors.text }}>{tok?.symbol ?? '…'}</Text>
            <Text style={{ fontSize: 12, color: colors.textSecondary }}>{getAdapter(chainId).config.name}</Text>
          </View>
          <Icon name="caretDown" size={14} color={colors.text} />
        </KPressable>
      </View>
      {bottom}
    </View>
  );

  const RouteRow = ({ label, value, tone }: { label: string; value: string; tone?: 'danger' | 'warning' }) => (
    <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: space[3] }}>
      <Text variant="caption" tone="secondary">{label}</Text>
      <Text variant="caption" tabular tone={tone} style={{ flexShrink: 1, textAlign: 'right' }}>{value}</Text>
    </View>
  );

  /*
   * FOND DU SWAP : la couleur de ce qu'on donne en haut, de ce qu'on reçoit en
   * bas. L'écran dit l'échange avant même qu'on lise les symboles, et il change
   * de lumière quand on change de jeton ou qu'on inverse.
   */
  const fromTint = swapTokenTint(fromTok?.symbol, activeChain, CHAIN_LOGO_SVG);
  const toTint = swapTokenTint(toTok?.symbol, toChain, CHAIN_LOGO_SVG);

  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }}>
      {/* Style A (2026-12) : plus de dégradé aux couleurs des jetons derrière le swap. */}
      {false && (fromTint || toTint) ? (
        <Animated.View key={`${fromTint}-${toTint}`} entering={FadeIn.duration(450)} pointerEvents="none" style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 }}>
          <LinearGradient
            colors={[withAlpha(fromTint ?? colors.bg, mode === 'dark' ? 0.24 : 0.1), withAlpha(fromTint ?? colors.bg, 0), withAlpha(toTint ?? colors.bg, 0), withAlpha(toTint ?? colors.bg, mode === 'dark' ? 0.2 : 0.08)]}
            locations={[0, 0.42, 0.62, 1]}
            style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 }}
          />
        </Animated.View>
      ) : null}
      <Stack.Screen options={{ headerShown: false }} />
      {/* En-tête commun (Envoyer, Recevoir, Swap) : retour, titre centré, réglage du slippage à droite. */}
      <View style={{ paddingTop: insets.top + 8, paddingHorizontal: SCREEN_MARGIN }}>
        <View style={{ height: 56, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
          <HeadRound icon="back" label={t('back')} onPress={() => (router.canGoBack() ? router.back() : router.replace('/home'))} />
          <Text numberOfLines={1} style={{ position: 'absolute', left: 110, right: 110, textAlign: 'center', fontSize: 21, lineHeight: 28, fontFamily: fontFamily.bold, color: colors.text }}>{isBridge ? t('bridgeAction') : t('swapAction')}</Text>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            {quote && countdownActive && !stale ? <TickerCountdownRing ticker={countdown} total={QUOTE_TTL_S} /> : null}
            {available && account ? <HeadRound icon="gear" label={fill(t('slippageChip'), { pct: slippagePct })} onPress={() => setAdvanced((v) => !v)} /> : <View style={{ width: 48 }} />}
          </View>
        </View>
      </View>

      {!available || !account ? (
        <View style={{ padding: SCREEN_MARGIN }}>
          <Card><EmptyState icon="exchange" title={t('swapUnavailable')} body={t('swapUnavailableHint')} /></Card>
        </View>
      ) : !fromTok || !toTok ? (
        <View style={{ padding: SCREEN_MARGIN, gap: space[3] }}><Skeleton height={110} /><Skeleton height={110} /></View>
      ) : (
        <ScrollView onLayout={fitPad.onLayout} onContentSizeChange={fitPad.onContentSizeChange} contentContainerStyle={{ flexGrow: 1, padding: SCREEN_MARGIN, paddingTop: space[3], paddingBottom: insets.bottom + space[4], gap: space[3] }} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
          {advanced ? (
            <Rise style={{ flexDirection: 'row', gap: space[2] }}>
              {['0.001', '0.005', '0.01', '0.03'].map((v) => <Chip key={v} label={`${(Number(v) * 100).toFixed(1).replace('.', decimalSeparator())} %`} selected={slippage === v} onPress={() => { setSlippage(v); reset(); stopCountdown(); }} />)}
            </Rise>
          ) : null}

          {/* Les deux cartes, et le disque d'inversion posé à cheval entre elles. */}
          <View style={{ gap: space[2] }}>
            <Rise style={{ zIndex: 2 }}>
              <Animated.View style={topOrbitStyle} onLayout={(e) => setBlockH(Math.round(e.nativeEvent.layout.height))}>
              <TokenBlock
                label={t("youGive")}
                tok={fromTok}
                chainId={activeChain}
                value={amount}
                onPick={() => setPickerState({ visible: true, side: 'from' })}
                /*
                 * « Disponible · Max » EN HAUT, face au libellé : en bas de la
                 * carte, il passait sous le disque d'inversion posé à cheval.
                 */
                right={
                  swapPending ? (
                    <Text variant="caption" tone="secondary" numberOfLines={1}>{t('availableLabel')} : {t('swapPendingShort')}</Text>
                  ) : (
                    <KPressable onPress={balanceError ? retryBalance : onMax} hitSlop={8} accessibilityLabel={balanceError ? t('retry') : t("chipMax")}>
                      <Text variant="caption" tone="secondary" tabular numberOfLines={1}>{t('availableLabel')} : {balanceError ? '—' : balanceUnknown ? '…' : formatTokenAmount(getAvailable(), fromTok.decimals)} · <Text variant="caption" style={{ color: colors.warm }}>{balanceError ? t('retry') : t("chipMax")}</Text></Text>
                    </KPressable>
                  )
                }
                bottom={<Text variant="caption" tone="secondary" tabular>{quote && quote.fromAmountUsd > 0 ? `≈ ${formatFiat(quote.fromAmountUsd)} $` : ' '}</Text>}
              />
              </Animated.View>
            </Rise>
            <Rise delay={70}>
              <Animated.View style={bottomOrbitStyle}>
              <TokenBlock
                label={t("youReceive")}
                tok={toTok}
                chainId={toChain}
                value={quote ? formatTokenAmount(quote.toAmount, quote.toToken.decimals) : ''}
                muted={!quote}
                onPick={() => setPickerState({ visible: true, side: 'to' })}
                bottom={<Text variant="caption" tone="secondary" tabular>{quote && quote.toAmountUsd > 0 ? `≈ ${formatFiat(quote.toAmountUsd)} $` : ' '}</Text>}
              />
              </Animated.View>
            </Rise>
            <View pointerEvents="box-none" style={{ position: 'absolute', left: 0, right: 0, top: 0, bottom: 0, zIndex: 5, alignItems: 'center', justifyContent: 'center' }}>
              <Animated.View style={flipStyle}>
                <KPressable onPress={onFlip} disabled={isBridge} overshoot haptic="light" accessibilityLabel={t('swapFlip')} style={{ width: 56, height: 56, borderRadius: radii.full, backgroundColor: colors.surface2, borderWidth: 5, borderColor: colors.bg, alignItems: 'center', justifyContent: 'center', opacity: isBridge ? 0.5 : 1 }}>
                  <Icon name="swapVertical" size={24} color={colors.text} />
                </KPressable>
              </Animated.View>
            </View>
          </View>

          {/* La route, en carte : par où passe l'échange, ce qu'il coûte, ce qu'on reçoit au pire. */}
          {quote ? (
            <Card delay={120} gap="md">
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: space[2] }}>
                <View style={{ width: 8, height: 8, borderRadius: radii.full, backgroundColor: stale ? colors.warning : colors.up }} />
                <Text variant="body" numberOfLines={2} style={{ flex: 1 }}>{routeTitle}</Text>
                {routeDuration ? <Text variant="caption" tone="secondary">{routeDuration}</Text> : null}
              </View>
              {rateText ? (
                <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: space[3], paddingVertical: space[2], paddingHorizontal: space[3], borderRadius: radii.md, backgroundColor: colors.surface2 }}>
                  <Text variant="caption" tabular numberOfLines={1} style={{ flexShrink: 1 }}>{rateText}</Text>
                  {/* Le devis retenu est le meilleur des routes interrogées (getBestQuote). */}
                  {!stale ? (
                    <View style={{ paddingHorizontal: space[2], height: 22, justifyContent: 'center', borderRadius: radii.full, backgroundColor: tints.receive.bg }}>
                      <Text variant="micro" style={{ color: tints.receive.ink }}>{t('bestPrice')}</Text>
                    </View>
                  ) : null}
                </View>
              ) : null}
              <RouteRow label={t('minReceived')} value={`${formatTokenAmount(quote.toAmountMin, quote.toToken.decimals)} ${toTok.symbol}`} />
              <RouteRow label={t('kalyxFee')} value={`${fmtFeePct(quote.kalyxFeeApplied ?? 0)} %`} />
              <RouteRow label={t('networkFee')} value={quote.gasCostUsd > 0 ? `≈ ${formatFiat(quote.gasCostUsd)} $` : quote.gasCostNative > 0n && quote.gasToken ? `≈ ${formatTokenAmount(quote.gasCostNative, quote.gasToken.decimals)} ${quote.gasToken.symbol}` : '—'} />
              {impact != null && impactLevel !== 'none' ? <Text variant="caption" tone={impactLevel === 'danger' ? 'danger' : 'warning'} tabular>{t('priceImpact').replace('{impact}', impact.toFixed(2))}</Text> : null}
              {stale ? <Text variant="caption" tone="warning">{t('quoteStale')}</Text> : null}
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: space[2] }}>
                <Icon name="security" size={15} color={colors.up} />
                <Text variant="micro" tone="secondary" style={{ flex: 1 }}>{t('swapGuarded')}</Text>
              </View>
            </Card>
          ) : null}
          {error ? <Text variant="caption" tone="danger">{error}</Text> : null}
          {isNativeTokenAddress(fromTok.address) ? <Text variant="micro" tone="tertiary">{t('gasReserve')} : {gasReserve ? `≈ ${formatTokenAmount(gasReserve.raw, chain.nativeDecimals)} ${chain.nativeSymbol}${gasReserve.live ? '' : ' (est.)'}` : '…'}</Text> : null}

          <View style={{ flex: 1 }} />
          {/* Raccourcis de montant (comme 10 € / 25 € / Max d'Envoyer), puis le pavé et l'action. */}
          <View style={{ flexDirection: 'row', gap: 8 }}>
            {[25, 50, 100].map((p) => {
              const on = sliderPct === p;
              return (
                <KPressable key={p} onPress={() => { if (balanceUnknown) return; setSliderPct(p); setPercent(BigInt(p)); reset(); stopCountdown(); }} disabled={balanceUnknown} haptic="light" accessibilityRole="button" accessibilityLabel={p === 100 ? t('chipMax') : `${p} %`} style={{ flex: 1, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center', backgroundColor: on ? colors.text : colors.surface2, opacity: balanceUnknown ? 0.5 : 1 }}>
                  <Text style={{ fontSize: 15, fontFamily: fontFamily.bold, color: on ? colors.bg : colors.text }}>{p === 100 ? t('chipMax') : `${p} %`}</Text>
                </KPressable>
              );
            })}
          </View>
          <AmountKeypad value={amount} onChange={(v) => { setSliderPct(null); setAmount(v); reset(); stopCountdown(); }} maxDecimals={Math.min(fromTok.decimals, 8)} keyHeight={fitPad.keyHeight} />
          {!quote ? (
            <Button label={t('getQuote')} onPress={() => onQuote()} loading={loading || awaitingTo} disabled={!amount || Number(amount) <= 0 || awaitingTo} />
          ) : stale ? (
            <Button label={t('getQuote')} onPress={() => onQuote()} loading={loading} />
          ) : (
            <Button label={isBridge ? t("verifyBridgeBtn") : t("verifySwapBtn")} onPress={() => setReview(true)} />
          )}
        </ScrollView>
      )}

      {/* Récapitulatif */}
      <Sheet visible={review && !confirming && !!quote && !!fromTok && !!toTok} onClose={() => setReview(false)}>
        {quote && fromTok && toTok ? (
          <>
            <Text variant="title2">{isBridge ? t("verifyBridgeTitle") : t("verifySwapTitle")}</Text>
            <Card level={1} padded={false}>
              <View style={{ flexDirection: 'row', justifyContent: 'space-between', padding: space[3] }}><Text variant="caption" tone="secondary">{t("youGive")}</Text><Text variant="body" tone="down" tabular>− {amount} {fromTok.symbol}</Text></View>
              <Divider />
              <View style={{ flexDirection: 'row', justifyContent: 'space-between', padding: space[3] }}><Text variant="caption" tone="secondary">{t("youReceiveEstimated")}</Text><Text variant="body" tone="up" tabular>+ {formatTokenAmount(quote.toAmount, quote.toToken.decimals)} {toTok.symbol}</Text></View>
              <Divider />
              <View style={{ flexDirection: 'row', justifyContent: 'space-between', padding: space[3] }}><Text variant="caption" tone="secondary">{t('minReceived')}</Text><Text variant="caption" tabular>{formatTokenAmount(quote.toAmountMin, quote.toToken.decimals)} {toTok.symbol}</Text></View>
              <Divider />
              <View style={{ flexDirection: 'row', justifyContent: 'space-between', padding: space[3] }}><Text variant="caption" tone="secondary">{t('networkFee')}</Text><Text variant="caption" tabular>{quote.gasCostNative > 0n && quote.gasToken ? `≈ ${formatTokenAmount(quote.gasCostNative, quote.gasToken.decimals)} ${quote.gasToken.symbol}` : ''}{quote.gasCostUsd > 0 ? ` (≈ ${formatFiat(quote.gasCostUsd)} $)` : quote.gasCostNative > 0n ? '' : '—'}</Text></View>
              <Divider />
              <View style={{ flexDirection: 'row', justifyContent: 'space-between', padding: space[3] }}><Text variant="caption" tone="secondary">{t('kalyxFee')}</Text><Text variant="caption" tabular>{fmtFeePct(quote.kalyxFeeApplied ?? 0)} %</Text></View>
            </Card>
            <Text variant="caption" tone="secondary">{routeSentence}{t("slippageTolerance")}{(quote.slippage * 100).toFixed(1).replace('.', decimalSeparator())} %.</Text>
            {stale ? (
              // Devis périmé : on le renouvelle, on ne signe pas un prix qui n'a plus cours.
              <>
                <Text variant="caption" tone="warning">{t('errQuoteExpired')}</Text>
                <Button label={t('getQuote')} onPress={() => { setReview(false); onQuote(); }} loading={loading} />
              </>
            ) : impactLevel === 'danger' ? (
              <>
                <Text variant="caption" tone="danger">{t("highPriceImpactWarning")}</Text>
                <Button label={isBridge ? t('bridgeConfirmTitle') : t('swapConfirmTitle')} variant="destructive" icon="exchange" onPress={() => { setReview(false); setConfirming(true); }} />
              </>
            ) : (
              /*
                MAINTENIR POUR ÉCHANGER : le geste dit « je le veux vraiment »
                (un appui distrait ne lance rien), la vibration monte avec
                l'anneau. Le code ou la biométrie suivent, comme avant.
              */
              <Button label={isBridge ? t('bridgeConfirmTitle') : t('swapConfirmTitle')} icon="exchange" onPress={() => { setReview(false); setConfirming(true); }} />
            )}
          </>
        ) : null}
      </Sheet>

      <ConfirmUnlock
        visible={confirming}
        title={isBridge ? t('bridgeConfirmTitle') : t('swapConfirmTitle')}
        subtitle={quote && fromTok && toTok ? `${amount} ${fromTok.symbol} → ≈ ${formatTokenAmount(quote.toAmount, quote.toToken.decimals)} ${toTok.symbol}` : undefined}
        statusText={step}
        perform={onConfirm}
        onDone={() => setConfirming(false)}
        onCancel={() => setConfirming(false)}
        aiContext={quote ? { to: quote.tx.type === 'evm' ? quote.tx.to : quote.toToken.address, value: quote.fromAmount.toString(), method: 'Swap via ' + quote.toolName } : undefined}
      />

      <TokenPicker
        visible={pickerState.visible}
        initialChainId={pickerState.side === 'from' ? activeChain : toChain}
        onClose={() => setPickerState((prev) => ({ ...prev, visible: false }))}
        onSelect={(token, chainId) => {
          if (pickerState.side === 'from') {
            if (chainId !== activeChain) {
              pendingFrom.current = { chainId, address: token.address };
              setActiveChain(chainId);
              setToChain(chainId);
              setFrom(0);
              setTo(1);
              toChosen.current = false; // nouveau réseau : le défaut (stablecoin) s'applique de nouveau
            } else {
              const idx = fromTokens.findIndex((tk) => tk.address.toLowerCase() === token.address.toLowerCase());
              if (idx >= 0) setFrom(idx);
            }
          } else {
            setToChain(chainId);
            const list = tokensByChain[chainId] ?? [];
            const idx = list.findIndex((tk) => tk.address.toLowerCase() === token.address.toLowerCase());
            /*
             * Liste pas encore chargée : le jeton choisi est retenu et appliqué
             * à son arrivée — on ne bascule plus en silence sur le premier jeton
             * (on aurait échangé vers autre chose que ce qui a été choisi).
             */
            paramToApplied.current = true; // un choix explicite prime sur le lien d'arrivée
            toChosen.current = true;
            if (idx >= 0) {
              pendingTo.current = null;
              setAwaitingTo(false);
              setTo(idx);
            } else if (list.length) {
              // Liste déjà là sans ce jeton : on le dit tout de suite.
              pendingTo.current = null;
              setAwaitingTo(false);
              toast.error(t('errInvalidToken'));
            } else {
              pendingTo.current = { chainId, address: token.address };
              setAwaitingTo(true);
            }
          }
          reset();
          stopCountdown();
        }}
      />

      {success?.isBridge ? (
        <BridgeProgress visible={success != null} hash={success?.hash} summary={success?.summary} fromChainId={success?.fromChain} toChainId={success?.toChain} onClose={() => setSuccess(null)} />
      ) : (
        <SuccessModal visible={success != null} title={t("swapped")} hash={success?.hash} message={success?.summary} onClose={() => setSuccess(null)} />
      )}
    </View>
  );
}

// Lecture seule : rien à signer ici (ui/WatchOnlyGate).
export default withWatchOnlyGate(SwapInner);
