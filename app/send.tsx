/**
 * Envoyer (§4.3) — quatre étapes, barre de progression fine :
 *  1. Destinataire : coller, scanner, ENS, récents, contacts. Glyphe, détection
 *     d'EMPOISONNEMENT (bloquante), adresse jamais utilisée (douce), contrat.
 *  2. Montant : clavier maison, bascule devise/token, Max moins les frais,
 *     message clair si pas assez de gas.
 *  3. Récapitulatif (sheet) : à qui, combien (token + devise), réseau, frais en
 *     devise, simulation « ton solde passera de A à B », MAINTENIR pour envoyer.
 *  4. Suivi : Envoyée → Incluse → Confirmée, on peut quitter (notification).
 */
import { withWatchOnlyGate } from '../ui/WatchOnlyGate';
import { fill } from '../lib/i18n';
import { usePaidAddresses } from '../lib/historySpam';
import { sameAddress } from '../lib/txAuditProbe';
import { SendResult } from '../ui/SendResult';
import { RecipientFacts } from '../ui/RecipientFacts';
import React, { useCallback, useEffect, useEffectEvent, useMemo, useState, useRef } from 'react';
import { View, ScrollView, TextInput, Platform } from 'react-native';
import { router, Stack, useLocalSearchParams, useNavigation } from 'expo-router';
import { usePreventRemove } from 'expo-router/react-navigation';
import { holdingIcon } from '../ui/kit/useFallbackLogo';
import { KeyboardAvoid } from '../ui/KeyboardAvoid';
import { friendlyTxError } from '../lib/txError';

/** Refus de la préparation qui sont CERTAINS : affichés sous le montant, avant le code. */
const PRECHECK_BLOCKING = new Set(['SOL_RENT_SENDER', 'SOL_RENT_RECIPIENT', 'INSUFFICIENT_FUNDS', 'AMOUNT_TOO_SMALL', 'INSUFFICIENT_GAS', 'MEMO_REQUIRED', 'INVALID_ADDRESS', 'INVALID_AMOUNT', 'PREVIOUS_TX_PENDING']);
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import * as Clipboard from 'expo-clipboard';
import { LogoImage, Text, Button, IconButton, Divider, ListRow, AddressGlyph, AmountKeypad, useFitKeypad, TxSteps, TokenIcon, Sheet, Chip, Skeleton, Input, EmptyState, SegmentedControl, type TxStage, Pressable as KPressable, Card, Checkbox } from '../ui/kit';
import { Icon } from '../ui/icon';
import { ConfirmUnlock } from '../ui/ConfirmUnlock';
import { ContactPicker } from '../ui/ContactPicker';
import { FadeInUp } from '../ui/FadeInUp';
import { useTheme } from '../ui/theme';
import { space, SCREEN_MARGIN, radii, monoFont, fontFamily } from '../ui/tokens';
import { useWallet, type Unlock } from '../lib/walletStore';
import { useSettings, useT, fiatSymbol } from '../lib/settingsStore';
import { useRecentRecipients, type RecipientFamily } from '../lib/recentRecipientsStore';
import { accountDisplayName } from '../lib/walletNames';
import { useContacts } from '../lib/contactsStore';
import { usePortfolioStore, splitHoldings, useTestnetBalances, testnetHoldings, type Holding } from '../lib/portfolio';
import { notifyAndLog } from '../lib/notificationCenter';
import { trackTx } from '../lib/pendingTx';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { technicalLogger } from '../lib/technicalLogger';
import { haptic } from '../lib/haptics';
import {
  getAdapter,
  hasChain,
  isWalletError,
  isValidEvmAddress,
  isValidSolanaAddress,
  isWalletAddress,
  isValidBtcAddress,
  parseAmount,
  formatTokenAmount,
  formatInputAmount,
  trimDecimalZeros,
  decimalSeparator,
  formatAmount,
  formatFiat,
  getCustomTokens,
  looksLikeEnsName,
  resolveEnsName,
  detectPoisoning,
  groupAddress,
  shortAddress,
  estimateGasReserve,
  getPrices,
  getTokenPrices,
  chainIconUrl,
  EvmChainAdapter,
  SolanaChainAdapter,
  TonAdapterV2,
  JETTON_TRANSFER_TON,
  normalizeTonDomain,
  findAdapterV2,
  getAdapterV2,
  isValidTonAddress,
  transferFeeFor,
  amountAfterTransferFee,
  type FeeOptions,
  type FeeSpeed,
  type FeeQuotes,
  type TransferFeeConfig,
  simulateSendTransaction,
  type SimulationResult
} from '../src';
import { addressForChain } from '../lib/accountAddress';
import { useHistoryStore } from '../lib/historyStore';
import { AntiDrainerBanner } from '../src/components/security/AntiDrainerBanner';
import { useShallow } from 'zustand/react/shallow';
import { goBack } from '../lib/nav';
import { HeadRound } from '../ui/TabHeader';

type Step = 0 | 1 | 2 | 3 | 4;

const cleanAddressInput = (str: string): string | null => {
  const trimmed = (str ?? '').trim();
  if (
    !trimmed ||
    trimmed.includes('Exception') ||
    trimmed.includes('Error') ||
    trimmed.includes('java.') ||
    trimmed.includes('at com.') ||
    trimmed.includes('\n') ||
    trimmed.includes('\r') ||
    trimmed.length > 120
  ) {
    return null;
  }
  return trimmed;
};

const SEND_UNIT_KEY = 'kalyx.sendUnit';

function SendInner() {
  const t = useT();
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const fitPad = useFitKeypad();
  const fiat = useSettings((s) => s.fiat);
  const showTestnets = useSettings((s) => s.showTestnets);
  const sym = fiatSymbol(fiat);
  const wallet = useWallet(useShallow((s) => ({ account: s.account, activeChain: s.activeChain, accounts: s.accounts, activeAccountIndex: s.activeAccountIndex, sendJetton: s.sendJetton, sendSolToken: s.sendSolToken, sendToken: s.sendToken, signAndSend: s.signAndSend })));
  const { account, activeChain, accounts } = wallet;
  const navigation = useNavigation();
  const params = useLocalSearchParams<{ to?: string; amount?: string; contract?: string; mint?: string; jetton?: string; exp?: string; symbol?: string; decimals?: string; chain?: string; references?: string; memo?: string; payee?: string; note?: string }>();
  const setActiveChain = useWallet((s) => s.setActiveChain);
  const pf = usePortfolioStore(useShallow((s) => ({ holdings: s.holdings, hydrate: s.hydrate, invalidate: s.invalidate, loading: s.loading, refresh: s.refresh })));

  // « Quoi envoyer » (étape 0) : depuis l'accueil, on choisit le TOKEN et la chaîne
  // en découle. Depuis la page d'un token (params), on saute cette étape.
  const presetToken = !!(params.contract || params.mint || params.jetton || params.chain);
  /**
   * Demande de paiement complète : destinataire ET montant fournis par le lien.
   *
   * Dans ce cas l'utilisateur n'a rien à ressaisir, et surtout il ne doit PAS
   * repasser par l'étape « quoi envoyer » — elle appelle `setAmount('')` et
   * effaçait donc le montant que le lien venait de fournir. On part de l'étape
   * du montant, et un effet fait avancer au récapitulatif par la VALIDATION
   * habituelle : la sauter laisserait passer un montant supérieur au solde ou
   * des frais impayables.
   */
  const isPrefilledPayment = !!(params.to && params.amount);
  /** Détails annoncés par le lien de paiement, pour le récapitulatif. */
  const payeeLabel = params.payee ? String(params.payee) : null;
  const noteLabel = params.note ? String(params.note) : null;
  const memoLabel = params.memo ? String(params.memo) : null;
  // Parcours Coinbase (2026-12) : destinataire → montant (le token s'y choisit) → récapitulatif → suivi.
  const [step, setStep] = useState<Step>(2);
  /*
   * DESTINATAIRE EN FEUILLE (2026-12). Un écran entier pour un champ et deux
   * lignes laissait un grand vide. On arrive sur l'écran du montant (plein), et
   * le choix du destinataire monte en feuille, à la taille de son contenu :
   * ouverte d'office à l'arrivée, rouverte d'un appui sur la carte du destinataire.
   */
  const [recipientOpen, setRecipientOpen] = useState(() => !isPrefilledPayment && !params.to);
  const openRecipient = () => setRecipientOpen(true);
  const [pickToken, setPickToken] = useState(false);
  const [netMenu, setNetMenu] = useState(false);
  const [netFilter, setNetFilter] = useState<string | null>(null);
  const [picked, setPicked] = useState<Holding | null>(null);
  const [search, setSearch] = useState('');
  const [environment, setEnvironment] = useState<'mainnet' | 'testnet'>('mainnet');

  const targetChainId = picked?.chainId ?? (params.chain && hasChain(String(params.chain)) ? String(params.chain) : activeChain);
  const chain = getAdapter(targetChainId).config;
  const family: RecipientFamily = chain.family;

  useEffect(() => {
    if (targetChainId !== activeChain) {
      setActiveChain(targetChainId);
    }
  }, [targetChainId, activeChain, setActiveChain]);

  const activeSt = accounts.find((a) => a.index === wallet.activeAccountIndex) ?? accounts[0];
  /** Mes AUTRES comptes, à l'adresse de la famille en cours (EVM, Solana, Bitcoin, TON). */
  const ownTargets = accounts
    .filter((a) => a.index !== wallet.activeAccountIndex)
    .flatMap((a) => (presetToken || isPrefilledPayment
      ? [{ label: accountDisplayName(a, t), address: addressForChain(a, chain) ?? '', chain: chain.name }]
      // Sans token imposé : chaque famille du compte (l'adresse choisie dira le réseau).
      : [{ label: accountDisplayName(a, t), address: a.evmAddress, chain: 'EVM' }, { label: accountDisplayName(a, t), address: a.solAddress ?? '', chain: 'Solana' }, { label: accountDisplayName(a, t), address: a.btcAddress, chain: 'Bitcoin' }]))
    .filter((o) => !!o.address);
  // La fonction unique : sans elle, un envoi TON serait parti de l'adresse EVM.
  const senderAddress = useMemo(() => addressForChain(activeSt, chain), [activeSt, chain]);

  const allRecentsRaw = useRecentRecipients((s) => s.recents);
  const recents = allRecentsRaw.filter((r) => r.family === family);
  // Sans token imposé, l'adresse choisit le réseau : on propose les récents de toutes les familles.
  const allRecents = presetToken || isPrefilledPayment ? recents : allRecentsRaw;
  const addRecent = useRecentRecipients((s) => s.add);
  const contacts = useContacts((s) => s.contacts);

  const decimalsParam = params.decimals != null ? Number(params.decimals) : chain.nativeDecimals;
  const token = picked
    ? picked.kind === 'erc20' ? { kind: 'erc20' as const, contract: picked.contract!, symbol: picked.symbol, decimals: picked.decimals }
      : picked.kind === 'spl' ? { kind: 'spl' as const, mint: picked.contract!, symbol: picked.symbol, decimals: picked.decimals }
      : picked.kind === 'jetton' ? { kind: 'jetton' as const, master: picked.contract!, symbol: picked.symbol, decimals: picked.decimals }
      : null
    : params.contract
      ? { kind: 'erc20' as const, contract: String(params.contract), symbol: String(params.symbol ?? 'TOKEN'), decimals: decimalsParam }
      : params.mint
        ? { kind: 'spl' as const, mint: String(params.mint), symbol: String(params.symbol ?? 'TOKEN'), decimals: decimalsParam }
        : params.jetton
          ? { kind: 'jetton' as const, master: String(params.jetton), symbol: String(params.symbol ?? 'TOKEN'), decimals: decimalsParam }
          : null;
  const symbol = token ? token.symbol : chain.nativeSymbol;
  const decimals = token ? token.decimals : chain.nativeDecimals;
  const isNativeSend = !token;

  const [to, setTo] = useState(cleanAddressInput(String(params.to ?? '')) ?? '');
  const [amount, setAmount] = useState(String(params.amount ?? ''));
  // Retour du scanner / des contacts : les params changent, on les applique.
  useEffect(() => {
    if (params.to) {
      const cleaned = cleanAddressInput(String(params.to));
      if (cleaned) setTo(cleaned);
    }
  }, [params.to]);
  useEffect(() => {
    if (params.amount) setAmount(String(params.amount));
  }, [params.amount]);
  // Étape 0 : le portefeuille agrégé doit être chargé (cache d'abord).
  const loadPortfolio = useEffectEvent(() => {
    const st = accounts.find((a) => a.index === wallet.activeAccountIndex) ?? accounts[0];
    if (!st) return;
    const a = { evmAddress: st.evmAddress, solAddress: st.solAddress, btcAddress: st.btcAddress, tonPublicKey: st.tonPublicKey, tonVersion: st.tonVersion };
    // Le portefeuille agrégé reste celui du réseau principal (accueil, total) ;
    // les réseaux de test se lisent à part et s'ajoutent à la liste ci-dessous.
    pf.hydrate(a, fiat).then((current) => { if (current) void pf.refresh(a, fiat, { force: true }); });
    if (showTestnets) void useTestnetBalances.getState().refresh(a, { force: true });
  });
  useEffect(() => {
    loadPortfolio();
  }, [wallet.activeAccountIndex, fiat, showTestnets]);
  const testnetBals = useTestnetBalances((s) => s.balances);
  const sendable = useMemo(
    () => (showTestnets ? [...pf.holdings.filter((h) => !getAdapter(h.chainId).config.testnet), ...testnetHoldings(testnetBals)] : pf.holdings),
    [pf.holdings, testnetBals, showTestnets],
  );
  const [inFiat, setInFiat] = useState(false);
  /** Montant en devise d'abord (comme Coinbase), dès que le prix est connu — sauf montant fourni par un lien (en token). */
  const fiatFirstDone = useRef(false);
  /** Unité de saisie choisie la dernière fois (€ ou jeton) : on la reprend, personne ne veut rebasculer à chaque envoi. */
  const [unitPref, setUnitPref] = useState<'fiat' | 'token' | null | undefined>(undefined);
  useEffect(() => {
    AsyncStorage.getItem(SEND_UNIT_KEY).then((v) => setUnitPref(v === 'token' || v === 'fiat' ? v : null)).catch(() => setUnitPref(null));
  }, []);
  const [addressError, setAddressError] = useState<string | null>(null);
  const [amountError, setAmountError] = useState<string | null>(null);
  // Vérification de l'envoi par la chaîne (sans clé) avant le récapitulatif.
  const [checking, setChecking] = useState(false);
  const [pickContact, setPickContact] = useState(false);
  /*
   * COMMENTAIRE saisi par l'utilisateur, quand la chaîne en porte un. Les
   * plateformes d'échange l'exigent pour attribuer un dépôt TON : sans champ, un
   * dépôt partait sans propriétaire. Un lien de paiement qui fixe déjà le mémo
   * garde la main — l'écran l'affiche sans le rendre modifiable.
   */
  const [comment, setComment] = useState('');
  const memoCapable = !!findAdapterV2(targetChainId)?.capabilities.memo;
  const memo = params.memo ? String(params.memo) : comment.trim() || undefined;

  // ── Adresse valide selon la famille ──
  /*
   * Une validation PAR FAMILLE, sans cas par défaut. Le ternaire précédent
   * retombait sur Bitcoin : une adresse TON aurait été jugée selon la règle
   * Bitcoin — donc refusée, ou pire, une adresse Bitcoin acceptée pour TON.
   */
  const validAddress = useCallback((a: string) => {
    switch (family) {
      case 'evm': return isValidEvmAddress(a);
      case 'solana': return isValidSolanaAddress(a);
      case 'bitcoin': return isValidBtcAddress(a);
      case 'ton': return isValidTonAddress(a, { testnet: !!chain.testnet });
    }
  }, [family, chain.testnet]);

  // ── Noms : ENS sur EVM, TON DNS (« kalyx.ton ») sur TON ──
  const tonDomain = family === 'ton' ? normalizeTonDomain(to) : null;
  const isEns = (family === 'evm' && looksLikeEnsName(to.trim())) || !!tonDomain;
  const [ens, setEns] = useState<{ status: 'idle' | 'resolving' | 'found' | 'notfound'; address: string | null }>({ status: 'idle', address: null });
  useEffect(() => {
    if (!isEns) return setEns({ status: 'idle', address: null });
    setEns({ status: 'resolving', address: null });
    const name = to.trim();
    // Réponse d'un nom PRÉCÉDENT ignorée : sans cela, l'adresse de « alice.eth » pouvait s'appliquer à « alicе.eth » tapé ensuite.
    let alive = true;
    const timer = setTimeout(() => {
      const ton = tonDomain ? findAdapterV2(targetChainId) : null;
      (ton instanceof TonAdapterV2 ? ton.resolveDomain(tonDomain!) : resolveEnsName(name))
        .then((a) => {
          if (!alive) return;
          const cleaned = a ? cleanAddressInput(a) : null;
          setEns(cleaned ? { status: 'found', address: cleaned } : { status: 'notfound', address: null });
        })
        .catch(() => alive && setEns({ status: 'notfound', address: null }));
    }, 400);
    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, [to, isEns, tonDomain, targetChainId]);
  /*
   * LE DESTINATAIRE D'ABORD. Sans token choisi, c'est l'adresse qui dit le
   * réseau : 0x/ENS → EVM, bc1… → Bitcoin, EQ/UQ/.ton → TON, base58 → Solana.
   * On prend alors le token le mieux doté de cette famille (le plus gros solde),
   * que l'utilisateur change sur l'écran du montant. Un lien ou la fiche d'un
   * token fixent le réseau : rien n'est deviné dans ce cas.
   */
  const autoPick = useEffectEvent((raw: string) => {
    const a = raw.trim();
    if (!a || presetToken || isPrefilledPayment) return;
    const fam: RecipientFamily | null = normalizeTonDomain(a) ? 'ton'
      : looksLikeEnsName(a) || isValidEvmAddress(a) ? 'evm'
      : isValidBtcAddress(a) ? 'bitcoin'
      : isValidTonAddress(a, { testnet: false }) ? 'ton'
      : isValidSolanaAddress(a) ? 'solana'
      : null;
    if (!fam) return;
    if (picked && getAdapter(picked.chainId).config.family === fam) return;
    const best = sendable
      .filter((h) => h.raw > 0n && !getAdapter(h.chainId).config.testnet && getAdapter(h.chainId).config.family === fam)
      .sort((x, y) => y.fiat - x.fiat)[0];
    setAmount('');
    if (best) setPicked(best);
    else {
      setPicked(null);
      setActiveChain(fam === 'evm' ? 'ethereum' : fam);
    }
  });
  // Avant tout destinataire : la carte du token montre le plus gros solde (et non un natif à 0).
  const firstPick = useEffectEvent(() => {
    if (picked || presetToken || isPrefilledPayment || to.trim()) return;
    const best = sendable.filter((h) => h.raw > 0n && !getAdapter(h.chainId).config.testnet).sort((x, y) => y.fiat - x.fiat)[0];
    if (best) setPicked(best);
  });
  useEffect(() => {
    firstPick();
  }, [sendable]);
  useEffect(() => {
    autoPick(to);
  }, [to, sendable]);
  const recipient = isEns ? ens.address ?? '' : to.trim();
  const recipientOk = !!recipient && validAddress(recipient);

  // ── Confiance : mes comptes + récents + contacts ──
  // Mes adresses sur CE réseau aussi (TON se calcule) : s'envoyer à soi-même n'est pas « une adresse jamais utilisée ».
  const paid = usePaidAddresses();
  const known = useMemo(() => [...accounts.flatMap((a) => [a.evmAddress, a.solAddress ?? '', a.btcAddress, addressForChain(a, chain)]).filter(Boolean), ...recents.map((r) => r.address), ...contacts.map((c) => c.address), ...paid], [accounts, recents, contacts, chain, paid]);
  const poisoning = recipientOk ? detectPoisoning(recipient, known) : null;
  // Pour l'audit IA : ce que l'appareil sait de CE destinataire exact.
  const sameAddr = (a: string) => sameAddress(a, recipient); // TON : EQ… / UQ… / 0:… sont la même adresse
  const isOwnRecipient = recipientOk && accounts.some((a) => [a.evmAddress, a.solAddress ?? '', a.btcAddress, addressForChain(a, chain)].some(sameAddr));
  const paidBefore = recipientOk && (paid.some(sameAddr) || recents.some((r) => sameAddr(r.address)));
  const isKnown = recipientOk && known.some((k) => k.toLowerCase() === recipient.toLowerCase());
  const contactName = contacts.find((c) => sameAddress(c.address, recipient))?.name;
  const [isContract, setIsContract] = useState(false);
  /** Destinataire Solana qui n'est pas une clé publique : PDA / compte de jeton. */
  const isSolanaPda = family === 'solana' && recipientOk && !isWalletAddress(recipient);
  useEffect(() => {
    setIsContract(false);
    if (!recipientOk || family !== 'evm') return;
    const a = getAdapter(targetChainId);
    if (!(a instanceof EvmChainAdapter)) return;
    // Réponse d'un destinataire PRÉCÉDENT ignorée ; échec RPC = « pas un contrat » (pas de rejet non géré).
    let alive = true;
    a.isContract(recipient)
      .then((c) => alive && setIsContract(c))
      .catch(() => alive && setIsContract(false));
    return () => { alive = false; };
  }, [recipient, recipientOk, family, targetChainId]);

  // ── Solde, prix, frais ──
  const [balance, setBalance] = useState<bigint | null>(null);
  const [nativeBal, setNativeBal] = useState<bigint | null>(null);
  const [price, setPrice] = useState(0);
  const [nativePrice, setNativePrice] = useState(0);
  const [feeOptions, setFeeOptions] = useState<FeeOptions | null>(null);
  /*
   * Frais PRÉLEVÉS PAR LE JETON (extension Token-2022). Le programme retient un
   * pourcentage à l'arrivée : sans l'afficher, on annonce « tu envoies 100 » et
   * 99,5 arrivent, et l'utilisateur en conclut que le portefeuille a perdu la
   * différence.
   */
  const [tokenFee, setTokenFee] = useState<TransferFeeConfig | null>(null);
  const [speed, setSpeed] = useState<FeeSpeed>('normal');
  const [reserve, setReserve] = useState<bigint>(0n);
  /** Jetton TON : coût RÉEL (émulé), distinct du TON joint au message qu'il faut avoir. */
  const [jettonFee, setJettonFee] = useState<bigint | null>(null);
  /** Cours déjà connu de l'accueil pour ce jeton : secours quand la lecture en direct échoue (API saturée). */
  const knownPrice = (): number => {
    const contract = token?.kind === 'erc20' ? token.contract : token?.kind === 'spl' ? token.mint : null;
    const h = usePortfolioStore.getState().holdings.find((x) => x.chainId === targetChainId && (contract ? x.contract?.toLowerCase() === contract.toLowerCase() : x.kind === 'native'));
    return h && h.price > 0 ? h.price : 0;
  };
  const loadSendCosts = useEffectEvent((isAlive: () => boolean) => {
    setBalance(picked?.raw ?? null);
    setPrice(picked?.price || knownPrice());
    setNativeBal(picked?.kind === 'native' ? picked.raw : null);
    setNativePrice(0);
    setFeeOptions(null);
    setReserve(0n);
    setJettonFee(null);
    setAmountError(null);

    if (!senderAddress) return;
    const a = getAdapter(targetChainId);
    (async () => {
      const [nat, res, np] = await Promise.all([
        a.getBalance(senderAddress).then((b) => b.raw).catch(() => null),
        estimateGasReserve(a).then((r) => r.raw).catch(() => 0n),
        chain.coingeckoId ? getPrices([chain.coingeckoId], fiat).then((p) => p[chain.coingeckoId!]?.price ?? 0).catch(() => 0) : Promise.resolve(0),
      ]);
      if (!isAlive()) return;
      setNativeBal(nat);
      setReserve(res);
      setNativePrice(np);
      if (!token) {
        setBalance(nat);
        // Lecture du cours ratée : on garde le prix déjà connu (portefeuille) au lieu de l'écraser par 0.
        setPrice(np || picked?.price || knownPrice());
      } else if (token.kind === 'erc20' && family === 'evm') {
        /*
         * LECTURE RATÉE ≠ SOLDE NUL. Un RPC muet donnait 0 : « solde
         * insuffisant » pour un jeton bien détenu. Sans réponse, on garde le
         * solde déjà connu (portefeuille), ou « inconnu » — jamais un faux 0.
         */
        const list = await getCustomTokens(chain, senderAddress, [token.contract]).catch(() => null);
        const tp = chain.coingeckoPlatform ? await getTokenPrices(chain.coingeckoPlatform, [token.contract], fiat).catch(() => ({} as Record<string, number>)) : {};
        if (!isAlive()) return;
        const t0 = list?.[0];
        setBalance(t0 ? t0.raw : picked?.raw ?? null);
        setPrice(tp[token.contract.toLowerCase()] || picked?.price || knownPrice());
      } else if (token.kind === 'spl' && a instanceof SolanaChainAdapter) {
        const list = await a.getSplTokens(senderAddress).catch(() => null);
        const tp = await getTokenPrices('solana', [token.mint], fiat).catch(() => ({} as Record<string, number>));
        if (!isAlive()) return;
        // Liste lue : un mint absent est bien un solde nul. Liste illisible : solde déjà connu, sinon inconnu.
        setBalance(list ? list.find((x) => x.mint === token.mint)?.raw ?? 0n : picked?.raw ?? null);
        setPrice(tp[token.mint.toLowerCase()] || picked?.price || knownPrice());
      } else if (token.kind === 'jetton') {
        const ton = findAdapterV2(targetChainId);
        const list = ton instanceof TonAdapterV2 ? await ton.jettons(senderAddress, fiat).catch(() => null) : null;
        if (!isAlive()) return;
        const held = list?.find((x) => x.master === token.master.toLowerCase());
        setBalance(list ? held?.raw ?? 0n : picked?.raw ?? null);
        setPrice(held?.verification === 'whitelist' ? held.price : list ? 0 : picked?.price ?? 0);
        // Le message emporte ce TON pour le gaz (l'excédent revient) : il faut l'avoir.
        setReserve(JETTON_TRANSFER_TON);
        // Coût réel, émulé sur un envoi à soi-même : c'est lui qu'on affiche.
        if (ton instanceof TonAdapterV2 && held && held.raw > 0n) {
          ton.prepareSend(senderAddress, { to: senderAddress, amount: 1n, token: { id: held.master, symbol: held.symbol, decimals: held.decimals } })
            .then((d) => isAlive() && setJettonFee(d.fee))
            .catch(() => {});
        }
      }
      /*
       * PALIERS DE FRAIS — une seule demande, quelle que soit la chaîne.
       *
       * Il y avait ici trois branches `instanceof`, et Bitcoin chiffrait sur une
       * taille SUPPOSÉE : une entrée, deux sorties. Or le coût d'une transaction
       * Bitcoin dépend du nombre d'entrées réellement retenues — annoncer le
       * prix d'une entrée quand le paiement en demandera cinq trompait de
       * 4 × 68 vB. `quoteFees` fait une vraie sélection de pièces, palier par
       * palier, et l'écran n'a plus à savoir de quelle chaîne il parle.
       */
      const v2 = findAdapterV2(targetChainId);
      if (v2?.capabilities.feeTiers && v2.quoteFees) {
        const ref = token
          ? { id: token.kind === 'spl' ? token.mint : token.kind === 'jetton' ? token.master : token.contract, symbol, decimals }
          : null;
        v2.quoteFees(senderAddress, { to: recipientOk ? recipient : senderAddress, amount: 1n, token: ref })
          .then((q: FeeQuotes) => {
            if (!isAlive()) return;
            // `FeeOptions` attend la forme EVM : `costWei` porte le coût, les
            // deux autres champs ne servent qu'au palier EVM, qui les relit.
            const tier = (t: (typeof q)['slow']) => {
              const o = t.opaque as { maxFeePerGas?: bigint; maxPriorityFeePerGas?: bigint } | bigint | number;
              const evm = typeof o === 'object' && o !== null && 'maxFeePerGas' in o ? o : null;
              return {
                maxFeePerGas: evm?.maxFeePerGas ?? 0n,
                maxPriorityFeePerGas: evm?.maxPriorityFeePerGas ?? 0n,
                costWei: t.cost,
              };
            };
            setFeeOptions({ slow: tier(q.slow), normal: tier(q.normal), fast: tier(q.fast) });
          })
          .catch(() => {});
      }

      // Frais PRÉLEVÉS PAR LE JETON (Token-2022) : propre à Solana.
      if (a instanceof SolanaChainAdapter && token?.kind === 'spl') {
        a.getTransferFeeConfig(token.mint).then((c) => isAlive() && setTokenFee(c)).catch(() => {});
      } else {
        setTokenFee(null);
      }
    })();
  });
  useEffect(() => {
    let alive = true;
    loadSendCosts(() => alive);
    return () => {
      alive = false;
    };
  }, [senderAddress, targetChainId, fiat, params.contract, params.mint, params.jetton, picked?.id]);

  // Frais en natif (unité brute) : palier EVM choisi, sinon réserve dynamique.
  // Ce qu'il faut AVOIR en natif pour envoyer, et ce que l'envoi COÛTE : identiques,
  // sauf pour un jetton TON (0,05 TON joints, l'excédent revient).
  const gasRequired = feeOptions ? feeOptions[speed].costWei : reserve;
  const feeRaw = token?.kind === 'jetton' && jettonFee != null ? jettonFee : gasRequired;
  let feeFiat = 0;
  if (family === 'bitcoin') {
    const feeInBtc = Number(feeRaw) / 1e8;
    feeFiat = feeInBtc * nativePrice;
  } else if (family === 'solana') {
    const feeInSol = Number(feeRaw) / 1e9;
    feeFiat = feeInSol * nativePrice;
  } else {
    feeFiat = Number(formatAmount(feeRaw, chain.nativeDecimals)) * nativePrice;
  }

  // ── Montant ──
  const amountNum = Number(amount) || 0;
  const tokenAmountStr = inFiat ? (price > 0 ? trimDecimalZeros((amountNum / price).toFixed(Math.min(decimals, 8))) : '0') : amount;
  let amountRaw = 0n;
  try {
    amountRaw = tokenAmountStr ? parseAmount(tokenAmountStr, decimals).raw : 0n;
  } catch {
    amountRaw = 0n;
  }
  // Prélèvement du jeton sur CE montant (0 si le mint n'en a pas). Calculé ici,
  // après `amountRaw` : il dépend du montant, pas seulement du jeton.
  const transferFeeRaw = transferFeeFor(amountRaw, tokenFee);
  const fiatOfAmount = inFiat ? amountNum : amountNum * price;
  const available = balance != null ? (isNativeSend ? (balance > feeRaw ? balance - feeRaw : 0n) : balance) : 0n;
  const overBalance = balance != null && amountRaw > available;
  const hasEnteredAmount = parseFloat(amount || '0') > 0;
  const notEnoughGas = hasEnteredAmount && nativeBal != null && nativeBal < gasRequired;
  const approxVal = feeFiat > 0 ? `${formatFiat(feeFiat)} ${sym}` : `${formatAmount(feeRaw, chain.nativeDecimals)} ${chain.nativeSymbol}`;
  const missingFeeText = t('aboutApprox').replace('{amount}', gasRequired === feeRaw ? approxVal : `${formatAmount(gasRequired, chain.nativeDecimals)} ${chain.nativeSymbol}`);

  /*
   * BITCOIN : les frais dépendent des pièces retenues, donc du MONTANT. Le devis
   * plus haut part d'un montant fictif (1 sat, une seule entrée) ; sans ce
   * recalcul, le récapitulatif annonçait moins de frais que l'envoi réel n'en
   * prélevait dès que le paiement demandait plusieurs pièces.
   */
  useEffect(() => {
    if (family !== 'bitcoin' || !recipientOk || amountRaw <= 0n) return;
    const v2 = findAdapterV2(targetChainId);
    if (!v2?.quoteFees) return;
    let alive = true;
    const timer = setTimeout(() => {
      v2.quoteFees!(senderAddress, { to: recipient, amount: amountRaw, token: null })
        .then((q: FeeQuotes) => {
          if (!alive) return;
          const tier = (x: (typeof q)['slow']) => ({ maxFeePerGas: 0n, maxPriorityFeePerGas: 0n, costWei: x.cost });
          setFeeOptions({ slow: tier(q.slow), normal: tier(q.normal), fast: tier(q.fast) });
        })
        .catch(() => {});
    }, 400);
    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, [family, recipientOk, recipient, amountRaw, targetChainId, senderAddress]);

  const setMax = async () => {
    haptic.light();
    setAmountError(null);
    // Bitcoin : le vrai maximum paie les frais de TOUTES les pièces dépensées.
    const btc = family === 'bitcoin' && !token ? (findAdapterV2(targetChainId) as { maxSendable?: (f: string, to: string, sp: FeeSpeed) => Promise<{ amount: bigint }> } | undefined) : undefined;
    if (btc?.maxSendable) {
      const m = await btc.maxSendable(senderAddress, recipientOk ? recipient : senderAddress, speed).catch(() => null);
      if (m) {
        setInFiat(false);
        setAmount(m.amount > 0n ? formatInputAmount(m.amount, decimals) : '0');
        return;
      }
    }
    if (balance != null && balance > 0n && available === 0n) {
      setAmount('0');
      // Aucun message rouge affiché si le montant est à 0
    } else {
      setInFiat(false);
      setAmount(formatInputAmount(available, decimals));
    }
  };

  // ── Étape 3 → 4 ──
  const [confirming, setConfirming] = useState(false);
  const [stage, setStage] = useState<TxStage>('sent');
  const [hash, setHash] = useState<string | null>(null);

  // ── Anti-Drainer simulation ──
  const [simResult, setSimResult] = useState<SimulationResult | null>(null);
  const [isSimulating, setIsSimulating] = useState<boolean>(false);
  const [forceSendChecked, setForceSendChecked] = useState<boolean>(false);

  useEffect(() => {
    if (step !== 3 || !recipient) {
      setSimResult(null);
      setIsSimulating(false);
      setForceSendChecked(false);
      return;
    }

    let alive = true;
    setIsSimulating(true);
    setForceSendChecked(false);

    const adapter = getAdapter(targetChainId);
    const evmProvider = adapter instanceof EvmChainAdapter ? adapter : undefined;
    const chainIdNum = chain.evmChainId ?? (typeof chain.id === 'string' && !isNaN(Number(chain.id)) ? Number(chain.id) : undefined);

    simulateSendTransaction({
      family: family as 'evm' | 'solana' | 'bitcoin',
      from: senderAddress,
      to: recipient,
      amount: amountRaw,
      tokenSymbol: symbol,
      tokenDecimals: decimals,
      provider: evmProvider,
      chainId: chainIdNum,
    })
      .then((res) => {
        if (alive) {
          setSimResult(res);
          setIsSimulating(false);
        }
      })
      .catch((err) => {
        technicalLogger.logTx('step_3_simulation_error', { error: String(err) }, true);
        if (alive) {
          setIsSimulating(false);
        }
      });

    return () => {
      alive = false;
    };
  }, [step, recipient, amountRaw, symbol, decimals, family, senderAddress, targetChainId, chain.evmChainId, chain.id]);

  /*
   * Une diffusion partie ne s'annule pas : fermer la feuille pendant l'envoi
   * laissait l'écran sur l'étape 3, et un nouvel appui long renvoyait le même
   * montant. Un envoi en cours est donc réutilisé, jamais relancé, et sa
   * réussite mène au suivi même si la feuille a été fermée entre-temps.
   */
  const inFlight = useRef<Promise<void> | null>(null);
  const perform = (unlock: Unlock): Promise<void> => {
    if (inFlight.current) return inFlight.current;
    const run = broadcast(unlock).finally(() => { inFlight.current = null; });
    inFlight.current = run;
    return run;
  };
  const broadcast = async (unlock: Unlock) => {
    // Ni montant ni destinataire : ce journal part dans les tickets et le contexte du Copilot.
    technicalLogger.logTx('step_3_signing_start', { symbol, chain: chain.name, speed });
    try {
      // `speed` accompagne toujours le palier : Bitcoin n'a pas de « prix du
      // gaz », c'est le palier lui-même que l'adapter traduit en sat/vB.
      /*
       * Les champs de frais sont OMIS quand les paliers ne sont pas chargés,
       * jamais mis à zéro : `prepareSend` fait `gas?.maxFeePerGas ?? réseau`, et
       * `0n` n'est pas nullish — il écraserait les frais du réseau par zéro,
       * donc une transaction refusée. Sans palier, l'adapter prend ceux du
       * réseau côté EVM et le palier « normal » côté Bitcoin.
       */
      /*
       * Repères et mémo de Solana Pay, venus du QR ou du lien profond. Ils ne
       * changent rien au transfert mais sans eux le marchand ne retrouve jamais
       * la transaction — son terminal reste sur « en attente ».
       */
      const payExtras = {
        references: params.references ? String(params.references).split(',').filter(Boolean) : undefined,
        memo,
        // Échéance d'une facture TON Pay : inscrite dans le message, refusée par la chaîne au-delà.
        expiresAt: params.exp ? Number(params.exp) : undefined,
      };
      const gas = {
        ...(feeOptions
          ? {
              maxFeePerGas: feeOptions[speed].maxFeePerGas,
              maxPriorityFeePerGas: feeOptions[speed].maxPriorityFeePerGas,
            }
          : {}),
        speed,
        ...payExtras,
      };
      /*
       * Le coffre envoie sur le réseau ACTIF ; l'écran affiche `targetChainId`.
       * Ils sont alignés par un effet — s'ils ne l'étaient pas (bascule refusée,
       * course), un envoi « sur Base » partirait sur Ethereum avec la même
       * adresse. On refuse plutôt que de deviner.
       */
      if (useWallet.getState().activeChain !== targetChainId) throw new Error(t('errNetworkMismatch'));
      const h =
        token?.kind === 'jetton' ? await wallet.sendJetton(recipient, tokenAmountStr, { master: token.master, decimals: token.decimals }, unlock, { memo, expiresAt: payExtras.expiresAt })
        : token?.kind === 'spl' ? await wallet.sendSolToken(recipient, tokenAmountStr, { mint: token.mint, decimals: token.decimals }, unlock, payExtras)
        : token?.kind === 'erc20' ? await wallet.sendToken(recipient, tokenAmountStr, { contract: token.contract, decimals: token.decimals }, unlock, gas)
        : await wallet.signAndSend(recipient, tokenAmountStr, unlock, gas);
      setHash(h);
      setStage('sent');
      setConfirming(false);
      setStep(4);
      // Les soldes et l'activité affichés ne sont plus justes : le prochain écran les redemande.
      pf.invalidate();
      if (senderAddress) useHistoryStore.getState().markStale(chain.id, senderAddress);
      technicalLogger.logTx('step_4_broadcast_success', { txHash: h, symbol, chain: chain.name });
      addRecent(recipient, family);
      const dest = contactName ?? (isEns ? to.trim() : shortAddress(recipient));
      notifyAndLog('tx', t("sendTitle"), fill(t('sendSuccessMsg'), { amount: formatTokenAmount(amountRaw, decimals), symbol: symbol, dest: dest }));
      // Suivi global : continue si on quitte l'écran, notifie l'issue, nourrit la pastille de l'accueil.
      void trackTx({ hash: h, chainId: targetChainId, kind: 'send', short: `${formatTokenAmount(amountRaw, decimals)} ${symbol}`, label: fill(t('confirmSuccessMsg'), { amount: formatTokenAmount(amountRaw, decimals), symbol, dest }) });
      haptic.success();
    } catch (e) {
      technicalLogger.logTx('step_4_broadcast_failed', { error: e instanceof Error ? e.message : String(e), chain: chain.name }, true);
      /*
       * L'ERREUR D'ORIGINE, relayée telle quelle : c'est ConfirmUnlock qui la
       * traduit (avec la langue). La traduire ici puis relancer une Error nue
       * la faisait retraduire à partir de sa phrase — qui ne correspondait plus
       * à rien : « Transaction échouée. Réessaie » à chaque fois, le vrai motif
       * perdu (loyer Solana, solde, mémo…).
       */
      throw e;
    }
  };

  // Suivi : attente de confirmation (EVM 1 bloc ; Solana poll ; BTC = envoyée).
  /*
   * « TOUJOURS EN ATTENTE » n'est ni un succès ni un échec. Le suivi annonçait
   * « confirmé » sur Solana quand la confirmation n'était jamais venue (fin de
   * la boucle d'attente), et « échec » sur EVM quand le délai d'attente
   * expirait alors que la transaction pouvait encore passer — de quoi la
   * renvoyer une seconde fois. On le dit tel quel.
   */
  const [stillPending, setStillPending] = useState(false);
  const trackConfirmation = useEffectEvent((isAlive: () => boolean) => {
    if (step !== 4 || !hash) return;
    setStillPending(false);
    const a = getAdapter(activeChain);
    (async () => {
      try {
        if (a instanceof EvmChainAdapter) {
          // Délai dépassé (réseau encombré) : la transaction peut encore passer — en attente, pas en échec.
          // Un revert, lui, lève une WalletError TX_FAILED et reste un échec.
          const ok = await a.waitForTx(hash).then(
            () => true,
            (e: unknown) => {
              if (isWalletError(e) && e.code === 'TX_FAILED') throw e;
              return false;
            },
          );
          if (!ok) {
            if (isAlive()) setStillPending(true);
            return;
          }
        } else if (a instanceof SolanaChainAdapter) {
          let confirmed = false;
          for (let i = 0; i < 40 && isAlive(); i++) {
            await new Promise((r) => setTimeout(r, 2000));
            const st = await a.rpc<{ value?: ({ err?: unknown; confirmationStatus?: string } | null)[] }>('getSignatureStatuses', [[hash]]).catch(() => null);
            const s = st?.value?.[0];
            if (s?.err) throw new Error('failed');
            if (s?.confirmationStatus) setStage('included');
            if (s?.confirmationStatus === 'confirmed' || s?.confirmationStatus === 'finalized') {
              confirmed = true;
              break;
            }
          }
          if (!confirmed) {
            if (isAlive()) setStillPending(true);
            return;
          }
        } else if (chain.family === 'ton') {
          /*
           * TON : l'adaptateur retrouve la transaction par le hachage normalisé
           * du message et lit ses phases — pas de « diffusé donc réussi ». Un
           * envoi sauté faute de fonds, ou expiré, est un échec.
           */
          const st = await getAdapterV2(activeChain).waitForTx(hash);
          if (st.status !== 'confirmed') throw new Error(st.status === 'failed' ? st.reason ?? 'failed' : st.status);
        } else {
          return; // Bitcoin : pas de suivi in-app (v1)
        }
        if (isAlive()) {
          setStage('confirmed');
          technicalLogger.logTx('step_4_confirmed', { txHash: hash, chain: chain.name });
          haptic.success();
          // La notification « confirmé » vient du suivi global (lib/pendingTx) : une seule, même écran quitté.
        }
      } catch (err) {
        technicalLogger.logTx('step_4_confirmation_failed', { txHash: hash, error: String(err), chain: chain.name }, true);
        if (isAlive()) setStage('failed');
      }
    })();
  });
  useEffect(() => {
    let alive = true;
    trackConfirmation(() => alive);
    return () => {
      alive = false;
    };
  }, [step, hash]);

  /** Destinataire refusé par la liste blanche : on propose de l'y ajouter (utilisable après 24 h). */
  const [wlBlocked, setWlBlocked] = useState(false);
  /**
   * Contrôles du DESTINATAIRE (adresse valide, pas sosie, liste blanche). Rend
   * vrai s'il passe ; sinon l'erreur est affichée à l'étape 1. Appelé par
   * `goStep2` ET par `goStep3` : un lien de paiement prérempli entre à l'étape
   * 2 sans passer par l'étape 1.
   */
  const recipientGate = async (): Promise<boolean> => {
    setAddressError(null);
    setWlBlocked(false);
    if (!recipientOk) {
      technicalLogger.logTx('step_1_address_invalid', { inputLength: to.trim().length, isEns, chain: chain.name }, true);
      const fam = family === 'evm' ? t("errNeedEvmAddress") : family === 'solana' ? t("errNeedSolAddress") : family === 'ton' ? t("errNeedTonAddress") : t("errNeedBtcAddress");
      setAddressError(isEns && ens.status === 'resolving' ? t(tonDomain ? 'resolvingName' : 'errResolvingEns') : isEns ? t(tonDomain ? 'errNameNotFound' : 'errEnsNotFound') : fill(t('errNeedAddressFull'), { symbol: symbol, chain: chain.name, fam: fam }));
      return false;
    }
    if (poisoning) {
      technicalLogger.logTx('step_1_address_poisoning_blocked', { chain: chain.name }, true);
      return false; // bloquant, message déjà affiché
    }
    /*
     * LISTE BLANCHE vérifiée DÈS le destinataire : refusé, on le dit tout de
     * suite (et non après le montant et le code). Le verrou du magasin, avant
     * signature, reste le dernier rempart.
     */
    try {
      await (await import('../lib/whitelistStore')).assertRecipientAllowed(recipient);
    } catch (e) {
      if (isWalletError(e) && (e.code === 'NOT_WHITELISTED' || e.code === 'WHITELIST_PENDING')) {
        setWlBlocked(e.code === 'NOT_WHITELISTED');
        setAddressError(friendlyTxError(e, t as never));
        return false;
      }
      // Liste illisible ou réseau muet : le verrou d'envoi tranchera.
    }
    return true;
  };
  const goStep2 = async () => {
    if (!(await recipientGate())) return;
    technicalLogger.logTx('step_1_address_validated', { isEns, chain: chain.name });
    haptic.light();
    setAmountError(null);
    setStep(2);
    setRecipientOpen(false);
  };
  const goStep3 = async () => {
    if (checking) return; // double appui pendant le contrôle du destinataire
    setAmountError(null);
    // Destinataire contrôlé ici aussi (lien prérempli) : refusé → retour à l'étape 1, où l'erreur s'affiche.
    setChecking(true);
    const recipientOk2 = await recipientGate().finally(() => setChecking(false));
    if (!recipientOk2) {
      openRecipient();
      return;
    }
    if (amountRaw <= 0n) return setAmountError(t("errEnterAmount"));
    if (overBalance) {
      const held = `${formatTokenAmount(balance ?? 0n, decimals)} ${symbol}`;
      return setAmountError(isNativeSend ? t('sendOverBalanceFee').replace('{amount}', held).replace('{fee}', `${formatTokenAmount(feeRaw, chain.nativeDecimals)} ${chain.nativeSymbol}`) : t('sendOverBalance').replace('{amount}', held));
    }
    if (notEnoughGas) {
      technicalLogger.logTx('step_2_not_enough_gas', { chain: chain.name, feeRaw: feeRaw.toString() }, true);
      return; // bloquant, message déjà affiché — même convention que l'empoisonnement
    }
    technicalLogger.logTx('step_2_fee_simulation', {
      amount: tokenAmountStr,
      symbol,
      feeRaw: feeRaw.toString(),
      available: available.toString(),
      chain: chain.name,
    });
    try {
      if (isNativeSend) getAdapter(targetChainId).buildTransfer({ to: recipient, amount: tokenAmountStr });
    } catch (e) {
      technicalLogger.logTx('step_2_buildTransfer_failed', { error: isWalletError(e) ? e.message : String(e), chain: chain.name }, true);
      /*
       * L'ADRESSE, PAS LE MONTANT. Un lien de paiement saute l'étape du
       * destinataire : une adresse au checksum faux arrivait jusqu'ici, et
       * l'écran disait « Montant invalide » — l'utilisateur corrigeait un
       * montant juste. On le ramène au destinataire avec la vraie raison.
       */
      if (isWalletError(e) && e.code === 'INVALID_ADDRESS') {
        openRecipient();
        setAddressError(t('errInvalidAddress'));
        return;
      }
      return setAmountError(isWalletError(e) && /décimales/.test(e.message) ? t('errTooManyDecimals').replace('{max}', String(decimals)) : t("errInvalidAmount"));
    }
    /*
     * LA CHAÎNE EST CONSULTÉE ICI, AVANT LE CODE. Les refus certains — loyer
     * minimal Solana, solde Bitcoin insuffisant une fois les pièces choisies,
     * montant sous le seuil de poussière, commentaire exigé — n'arrivaient
     * qu'APRÈS le PIN et ses secondes de déchiffrement : on tapait son code pour
     * apprendre qu'il fallait changer le montant, encore et encore. La
     * préparation ne demande aucune clé : on la fait maintenant, et le message
     * chiffré s'affiche sous le montant. Un réseau muet ne bloque rien : la
     * vérification se refera à l'envoi.
     */
    const v2 = isNativeSend && (family === 'solana' || family === 'bitcoin' || family === 'ton') ? findAdapterV2(targetChainId) : undefined;
    if (v2?.prepareSend) {
      setChecking(true);
      try {
        const draft = await v2.prepareSend(senderAddress, { to: recipient, amount: amountRaw, token: null, speed, memo });
        if (draft.warnings.some((w) => w.code === 'MEMO_REQUIRED')) return setAmountError(t('errMemoRequired'));
      } catch (e) {
        if (isWalletError(e) && PRECHECK_BLOCKING.has(e.code)) {
          technicalLogger.logTx('step_2_precheck_refused', { code: e.code, chain: chain.name }, true);
          return setAmountError(friendlyTxError(e, t));
        }
        // Réseau indisponible ou erreur inattendue : on laisse l'envoi trancher.
      } finally {
        setChecking(false);
      }
    }
    haptic.light();
    setStep(3);
  };

  /*
   * Avance automatiquement au récapitulatif quand le lien a tout fourni.
   *
   * On attend le SOLDE, sans quoi la validation refuserait un montant
   * parfaitement payable. Et on passe par `goStep3`, donc par les mêmes
   * contrôles que la saisie manuelle : si le montant dépasse le solde ou si les
   * frais sont impayables, l'utilisateur reste sur l'étape du montant avec
   * l'erreur affichée et le montant prérempli — ce qui est précisément
   * l'information utile.
   */
  const autoAdvanced = useRef(false);
  const advance = useEffectEvent(() => {
    void goStep3();
  });
  useEffect(() => {
    if (!isPrefilledPayment || autoAdvanced.current) return;
    if (step !== 2 || balance == null || amountRaw <= 0n) return;
    // Pour un envoi de la pièce native, on attend aussi les frais : les juger
    // avant leur chargement produirait une erreur qui disparaîtrait ensuite.
    if (isNativeSend && !feeOptions) return;
    autoAdvanced.current = true;
    advance();
  }, [isPrefilledPayment, step, balance, amountRaw, isNativeSend, feeOptions]);

  /*
   * PAS DE COURS, PAS D'EUROS. Si le prix devient inconnu (réseau de test, cours
   * illisible) alors que la saisie est en euros, la bascule et les raccourcis
   * disparaissaient : l'utilisateur restait coincé en « € » sans pouvoir
   * convertir, et le montant envoyé valait 0. On repasse en jeton.
   */
  useEffect(() => {
    if (price > 0 || !inFiat) return;
    setInFiat(false);
    setAmount('');
  }, [price, inFiat]);

  useEffect(() => {
    if (fiatFirstDone.current || unitPref === undefined || price <= 0 || isPrefilledPayment || amount) return;
    fiatFirstDone.current = true;
    if (unitPref !== 'token') setInFiat(true);
  }, [price, isPrefilledPayment, amount, unitPref]);

  /** Change l'unité de saisie en CONVERTISSANT le montant tapé, et retient le choix. */
  const switchUnit = (toFiat: boolean) => {
    if (toFiat === inFiat || (toFiat && !(price > 0))) return;
    haptic.selection();
    if (amountNum > 0) setAmount(inFiat ? tokenAmountStr : trimDecimalZeros((amountNum * price).toFixed(2)));
    setInFiat(toFiat);
    setUnitPref(toFiat ? 'fiat' : 'token');
    AsyncStorage.setItem(SEND_UNIT_KEY, toFiat ? 'fiat' : 'token').catch(() => {});
  };

  const paste = async () => {
    try {
      const c = (await Clipboard.getStringAsync()).trim();
      const cleaned = cleanAddressInput(c);
      if (cleaned) {
        setTo(cleaned);
        setAddressError(null);
        haptic.light();
      }
    } catch {
      // silencieux
    }
  };

  /*
   * RETOUR : à l'étape 0, au suivi (4) ou depuis la page d'un token (1), on
   * quitte l'envoi ; sinon on recule d'UNE étape. Le geste retour iOS (bord
   * gauche) et le retour matériel Android faisaient toujours quitter l'écran :
   * destinataire et montant saisis étaient perdus. `usePreventRemove` les fait
   * passer par le même chemin que le bouton.
   */
  const leavesOnBack = step <= 2 || step === 4;
  const stepBack = () => {
    setAddressError(null);
    setAmountError(null);
    setStep((s) => (s > 0 ? ((s - 1) as Step) : s));
  };
  usePreventRemove(!leavesOnBack, ({ data }) => {
    // Seuls le geste / le retour reculent d'une étape. Tout autre retrait
    // (verrouillage auto qui remplace l'écran, `dismissAll`…) doit passer :
    // le bloquer laisserait l'app ouverte sur l'envoi après le verrou.
    if (data.action.type === 'GO_BACK' || (data.action.type === 'POP' && ((data.action.payload as { count?: number } | undefined)?.count ?? 1) === 1)) stepBack();
    else navigation.dispatch(data.action);
  });

  if (!account) return null;
  const destLabel = contactName ?? (isEns ? to.trim() : null);
  const afterBalance = balance != null ? balance - amountRaw - (isNativeSend ? feeRaw : 0n) : null;
  /*
   * Vitesse de frais changée AU RÉCAPITULATIF, après le contrôle de solde de
   * `goStep3` (« Max » puis « rapide ») : montant + frais dépassent le solde.
   * L'aperçu affichait 0 et l'envoi échouait après le code ; c'est dit ici et
   * l'envoi est bloqué.
   */
  const overBalanceAfterFee = (isNativeSend && afterBalance != null && afterBalance < 0n) || (!isNativeSend && notEnoughGas);

  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }}>
      <Stack.Screen options={{ headerShown: false }} />
      {/* En-tête (style A, 2026-12) : rond de retour, titre en gras, réseau, puis la progression. */}
      <View style={{ paddingTop: insets.top + 8, paddingHorizontal: SCREEN_MARGIN }}>
        <View style={{ height: 56, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
          <HeadRound icon="back" label={t("back")} onPress={() => (leavesOnBack ? goBack() : stepBack())} />
          {/* Titre centré (comme Coinbase) ; il rétrécit s'il est long (« Vérifie avant d'envoyer »). */}
          <Text numberOfLines={1} adjustsFontSizeToFit style={{ position: 'absolute', left: 60, right: 60, textAlign: 'center', fontSize: 21, lineHeight: 28, fontFamily: fontFamily.bold, color: colors.text }}>{step <= 2 ? t("aiSend") : step === 4 ? t("headerTracking") : t("verifyBeforeSendTitle")}</Text>
          <View style={{ width: 48 }} />
        </View>
      </View>

      {/* Le clavier ne recouvre plus l'adresse, le montant, le mémo ni « Continuer » (Android bord à bord). */}
      <KeyboardAvoid style={{ flex: 1 }}>
      <ScrollView onLayout={fitPad.onLayout} onContentSizeChange={fitPad.onContentSizeChange} contentContainerStyle={{ padding: SCREEN_MARGIN, paddingBottom: insets.bottom + space[4], gap: space[4], flexGrow: 1 }} keyboardShouldPersistTaps="handled">
        {/*
          CHAQUE ÉTAPE ENTRE EN FONDU. Les étapes s'échangeaient instantanément :
          le contenu changeait du tout au tout sans que rien ne relie l'avant à
          l'après, et c'est ce qui donnait cette sécheresse. `flex: 1` sur
          l'enrobage est obligatoire — l'espaceur qui pousse le bouton en bas
          d'écran s'écraserait sinon, et l'animation changerait la mise en page.
        */}
        {/* ── 2. Montant ── */}
        {step === 2 ? (
          <FadeInUp style={{ flex: 1, gap: space[5] }}>
            {/* Le token, qu'on change d'un appui, et les raccourcis de montant. */}
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, padding: 12, borderRadius: 16, backgroundColor: colors.surface1, borderWidth: 1, borderColor: colors.border }}>
              <KPressable noScale onPress={() => !presetToken && !isPrefilledPayment && setPickToken(true)} disabled={presetToken || isPrefilledPayment} accessibilityRole="button" accessibilityLabel={t('sendChooseToken')} style={{ flex: 1, minWidth: 110, flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                <TokenIcon symbol={symbol} logo={picked ? holdingIcon(picked, chain, chainIconUrl(chain.id)).logo : chainIconUrl(chain.id)} seed={picked?.contract ?? chain.id} size={38} badge={picked ? holdingIcon(picked, chain, chainIconUrl(chain.id)).badge : null} />
                <View style={{ flex: 1, minWidth: 0 }}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
                    <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75} maxFontSizeMultiplier={1.15} style={{ flexShrink: 1, fontSize: 17, fontFamily: fontFamily.bold, color: colors.text }}>{symbol}</Text>
                    {!presetToken && !isPrefilledPayment ? <Icon name="chevron" size={14} color={colors.textSecondary} /> : null}
                  </View>
                  {balance == null ? <Skeleton width={70} height={12} /> : <Text numberOfLines={1} maxFontSizeMultiplier={1.15} tabular style={{ fontSize: 14, color: colors.textSecondary }}><Icon name="wallet" size={13} color={colors.textSecondary} /> {price > 0 ? ((Number(balance) / 10 ** decimals) * price > 0 && (Number(balance) / 10 ** decimals) * price < 0.01 ? `<${formatFiat(0.01)} ${sym}` : `${formatFiat((Number(balance) / 10 ** decimals) * price)} ${sym}`) : `${formatTokenAmount(balance, decimals)} ${symbol}`}</Text>}
                </View>
              </KPressable>
              {price > 0 ? ['10', '25'].map((v) => (
                <KPressable key={v} onPress={() => { setInFiat(true); setAmount(v); setAmountError(null); }} haptic="light" accessibilityRole="button" accessibilityLabel={`${v} ${sym}`} style={{ height: 36, paddingHorizontal: 9, borderRadius: 18, backgroundColor: colors.surface2, alignItems: 'center', justifyContent: 'center' }}>
                  <Text numberOfLines={1} maxFontSizeMultiplier={1.1} style={{ fontSize: 13.5, fontFamily: fontFamily.bold, color: colors.text }}>{v} {sym}</Text>
                </KPressable>
              )) : null}
              <KPressable onPress={setMax} haptic="light" accessibilityRole="button" accessibilityLabel={t("chipMax")} style={{ height: 36, paddingHorizontal: 9, borderRadius: 18, backgroundColor: colors.surface2, alignItems: 'center', justifyContent: 'center' }}>
                <Text numberOfLines={1} maxFontSizeMultiplier={1.1} style={{ fontSize: 13.5, fontFamily: fontFamily.bold, color: colors.text }}>{t("chipMax")}</Text>
              </KPressable>
            </View>
            <View style={{ flex: 1, justifyContent: 'center', gap: space[3], minHeight: 150 }}>
            {/* Montant en très grand, centré ; un appui bascule token ⇄ devise. */}
            <KPressable onPress={() => switchUnit(!inFiat)} accessibilityLabel={t("a11yToggleCurrency")} style={{ paddingVertical: space[3], alignItems: 'center', gap: 10 }}>
              {/* Taille selon la longueur : un montant en jeton (0,0069077) tient en entier au lieu d'être coupé. */}
              <Text tabular numberOfLines={1} adjustsFontSizeToFit style={{ textAlign: 'center', fontSize: (amount || '0').length > 9 ? 44 : (amount || '0').length > 6 ? 58 : 76, lineHeight: (amount || '0').length > 9 ? 54 : (amount || '0').length > 6 ? 68 : 86, fontFamily: fontFamily.bold, letterSpacing: -2.5, color: overBalance ? colors.danger : colors.text }}>
                {(amount || '0').replace('.', decimalSeparator())}<Text style={{ fontSize: 30, fontFamily: fontFamily.semibold, color: colors.textSecondary }}> {inFiat ? sym : symbol}</Text>
              </Text>
              {price > 0 ? (
                <Text tabular style={{ fontSize: 15, fontFamily: fontFamily.semibold, color: colors.textSecondary }}>
                  {inFiat ? `≈ ${(tokenAmountStr || '0').replace('.', decimalSeparator())} ${symbol}` : `≈ ${formatFiat(fiatOfAmount)} ${sym}`}
                </Text>
              ) : null}
            </KPressable>
            {/* Saisir en euros OU directement en jeton (0,001 SOL) : deux choix visibles, pas un geste caché. */}
            {price > 0 ? (
              <View accessibilityRole="radiogroup" style={{ flexDirection: 'row', alignSelf: 'center', padding: 3, borderRadius: 20, backgroundColor: colors.surface2 }}>
                {([[true, `${sym} ${fiat.toUpperCase()}`], [false, symbol]] as const).map(([f, label]) => (
                  <KPressable key={String(f)} onPress={() => switchUnit(f)} accessibilityRole="radio" accessibilityState={{ selected: inFiat === f }}
                    style={{ minWidth: 76, height: 34, paddingHorizontal: 14, borderRadius: 17, alignItems: 'center', justifyContent: 'center', backgroundColor: inFiat === f ? colors.text : 'transparent' }}>
                    <Text numberOfLines={1} style={{ fontSize: 14, fontFamily: fontFamily.bold, color: inFiat === f ? colors.bg : colors.textSecondary }}>{label}</Text>
                  </KPressable>
                ))}
              </View>
            ) : null}

            {/*
              MANQUE DE GAZ : un seul message, et il BLOQUE.
              Il s'affichait deux fois — en orange ici, et en rouge juste
              dessous parce que `goStep3` remettait le texte identique dans
              `amountError`. Deux tonalités pour le même fait laissaient croire
              à deux problèmes distincts. Le message est dérivé de l'état, donc
              vivant sous la frappe, là où `amountError` est effacé à chaque
              touche ; et il est en rouge, parce que l'envoi est impossible.
            */}
            {notEnoughGas ? <Text variant="caption" tone="danger">{t('notEnoughGasForFee').replace('{symbol}', chain.nativeSymbol).replace('{details}', missingFeeText)}</Text> : null}
            {amountError && hasEnteredAmount ? <Text variant="caption" tone="danger">{amountError}</Text> : null}
            </View>
            {/* Le destinataire, rappelé ; un appui ramène à son choix. */}
            <KPressable noScale onPress={() => !isPrefilledPayment && openRecipient()} disabled={isPrefilledPayment} accessibilityRole="button" accessibilityLabel={t("labelTo")} style={{ flexDirection: 'row', alignItems: 'center', gap: 12, padding: 14, borderRadius: 16, backgroundColor: colors.surface1, borderWidth: 1, borderColor: recipientOk ? colors.border : colors.text, borderStyle: recipientOk ? 'solid' : 'dashed' }}>
              {recipientOk ? <AddressGlyph address={recipient} size={52} /> : (
                <View style={{ width: 52, height: 52, borderRadius: 26, backgroundColor: colors.surface2, alignItems: 'center', justifyContent: 'center' }}>
                  <Icon name="profile" size={22} color={colors.text} />
                </View>
              )}
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text numberOfLines={1} style={{ fontSize: 16.5, fontFamily: fontFamily.bold, color: colors.text }}>{recipientOk ? destLabel ?? t("unknownAddress") : t("labelTo")}</Text>
                <Text numberOfLines={1} style={{ fontSize: 13.5, color: colors.textSecondary }}>{recipientOk ? shortAddress(recipient) : t("placeholderAddress")}</Text>
              </View>
              {!isPrefilledPayment ? <Icon name="chevron" size={16} color={colors.textSecondary} /> : null}
            </KPressable>
            <AmountKeypad value={amount} onChange={(v) => { setAmount(v); setAmountError(null); }} maxDecimals={inFiat ? 2 : Math.min(decimals, 8)} keyHeight={fitPad.keyHeight} />
            {feeRaw > 0n && nativePrice > 0 ? (
              <View style={{ flexDirection: 'row', justifyContent: 'space-between', paddingHorizontal: 4 }}>
                {/* Total = montant + frais (en devise), comme Coinbase ; les frais seuls si le prix du token manque. */}
                <Text style={{ fontSize: 16, color: colors.textSecondary }}>{price > 0 && fiatOfAmount > 0 ? t("sendTotal") : t("labelNetworkFee")}</Text>
                <Text tabular style={{ fontSize: 16, fontFamily: fontFamily.bold, color: colors.text }}>≈ {formatFiat(price > 0 && fiatOfAmount > 0 ? fiatOfAmount + feeFiat : feeFiat)} {sym}</Text>
              </View>
            ) : null}
            <Button label={t("verify")} onPress={() => void goStep3()} loading={checking} disabled={amountRaw <= 0n || checking || !recipientOk} />
          </FadeInUp>
        ) : null}

        {/*
          ── 3. Récapitulatif, plein écran (Nova) ──
          C'était une feuille : le montant s'y lisait en petit, au milieu de la
          liste. Le récapitulatif est le dernier regard avant que l'argent parte,
          il mérite l'écran entier — le montant en grand, le destinataire avec
          ses quatre derniers caractères en clair, puis l'anneau à maintenir.
        */}
        {step === 3 ? (
          <FadeInUp style={{ flex: 1, gap: space[4] }}>
            <View style={{ alignItems: 'center', gap: 6, paddingTop: space[2] }}>
              <Text variant="caption" tone="secondary" style={{ fontFamily: fontFamily.semibold }}>{t('sendYouSend')}</Text>
              <Text variant="balance" tabular numberOfLines={1} adjustsFontSizeToFit style={{ textAlign: 'center' }}>
                {formatTokenAmount(amountRaw, decimals)} <Text variant="title2" tone="secondary">{symbol}</Text>
              </Text>
              {price > 0 ? <Text variant="bodySecondary" tone="secondary" tabular>≈ {formatFiat(fiatOfAmount)} {sym}</Text> : null}
            </View>
            {/* Ce qu'on sait du destinataire, en clair, avant de signer. */}
            <RecipientFacts
              to={recipient}
              chainId={targetChainId}
              from={senderAddress}
              facts={{ contactName, ownAccount: isOwnRecipient, paidBefore, lookalikeOf: poisoning?.lookalike, isContract }}
            />
            <Card padded={false}>
              {/*
                CE QUE LE LIEN ANNONCE, en tête et non dans un toast qui disparaît.
                Bénéficiaire et motif sont écrits par l'émetteur du lien : affichés,
                jamais vérifiés — mais c'est la seule chose qui permet à
                l'utilisateur de reconnaître ce qu'il paie.
              */}
              {payeeLabel ? (
                <>
                  <ListRow title={t('payRequestFrom')} right={<Text variant="body">{payeeLabel}</Text>} />
                  <Divider inset={16} />
                </>
              ) : null}
              {noteLabel ? (
                <>
                  <ListRow title={t('labelReason')} right={<Text variant="body">{noteLabel}</Text>} />
                  <Divider inset={16} />
                </>
              ) : null}
              {memoLabel ? (
                <>
                  {/* Le mémo part ON-CHAIN, contrairement aux deux précédents. */}
                  <ListRow title={t('labelOnChainMemo')} right={<Text variant="body">{memoLabel}</Text>} />
                  <Divider inset={16} />
                </>
              ) : null}
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: space[3], padding: space[4] }}>
                <View style={{ width: 48, height: 48, borderRadius: radii.full, backgroundColor: colors.surface2, alignItems: 'center', justifyContent: 'center' }}>
                  <AddressGlyph address={recipient} size={34} />
                </View>
                <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
                  <Text variant="body" numberOfLines={1}>{destLabel ?? t("labelRecipient")}</Text>
                  <Text variant="caption" tone="secondary" numberOfLines={1} style={{ fontFamily: monoFont }}>
                    {recipient.slice(0, 6)}…<Text variant="caption" style={{ fontFamily: monoFont, color: colors.text }}>{recipient.slice(-4)}</Text>
                  </Text>
                </View>
                {/* Le badge « Premier envoi / Contact connu » faisait doublon avec la fiche Destinataire au-dessus. */}
              </View>
              <Divider inset={76} />
              <ListRow title={t("labelNetwork")} right={<Text variant="body">{chain.name}</Text>} />
              <Divider inset={16} />
              <ListRow title={t("labelNetworkFee")} subtitle={feeOptions ? `${speed === 'slow' ? t("feeSlow") : speed === 'fast' ? t("feeFast") : t("feeNormal")} · ${formatTokenAmount(feeRaw, chain.nativeDecimals)} ${chain.nativeSymbol}` : `${formatTokenAmount(feeRaw, chain.nativeDecimals)} ${chain.nativeSymbol}`} right={<Text variant="body" tabular>{nativePrice > 0 ? t('aboutApprox').replace('{amount}', `${formatFiat(feeFiat)} ${sym}`) : '—'}</Text>} />
              {/*
                Le jeton lui-même prélève : on montre ce qui ARRIVERA, pas seulement
                ce qui part. C'est le seul endroit où l'utilisateur peut encore
                renoncer en connaissance de cause.
              */}
              {transferFeeRaw > 0n ? (
                <ListRow
                  title={t('tokenTransferFee')}
                  subtitle={`${formatTokenAmount(transferFeeRaw, decimals)} ${symbol}`}
                  right={<Text variant="body" tabular>{`${t('recipientGets')} ${formatTokenAmount(amountAfterTransferFee(amountRaw, tokenFee), decimals)} ${symbol}`}</Text>}
                />
              ) : null}
            </Card>
            {feeOptions ? (
              <View style={{ flexDirection: 'row', gap: space[2] }}>
                {(['slow', 'normal', 'fast'] as FeeSpeed[]).map((s) => <Chip key={s} label={s === 'slow' ? t("feeSlow") : s === 'normal' ? t("feeNormal") : t("feeFast")} selected={speed === s} onPress={() => setSpeed(s)} />)}
              </View>
            ) : null}
            {overBalanceAfterFee ? (
              <Text variant="caption" tone="danger">
                {isNativeSend ? t('errInsufficientFunds') : t('notEnoughGasForFee').replace('{symbol}', chain.nativeSymbol).replace('{details}', missingFeeText)}
              </Text>
            ) : null}
            {afterBalance != null ? (
              <Text variant="bodySecondary" tone="secondary">{fill(t('balanceUpdatePreview'), { symbol: symbol, before: formatTokenAmount(balance!, decimals), after: formatTokenAmount(afterBalance < 0n ? 0n : afterBalance, decimals) })}</Text>
            ) : null}
            {/* Frais qui écrasent le montant (2 € envoyés, 5 € de frais) : le dire avant la signature. */}
            {feeFiat > 0 && fiatOfAmount > 0 && feeFiat > fiatOfAmount * 0.5 ? (
              <Text variant="caption" tone="warning">{t('sendHighFee').replace('{pct}', String(Math.round((feeFiat / fiatOfAmount) * 100)))}</Text>
            ) : null}
            {family === 'evm' ? <Text variant="caption" tone="warning">{fill(t('checkNetworkWarning'), { chain: chain.name })}</Text> : null}
            {!isKnown ? <Text variant="caption" tone="warning">{fill(t('firstTimeWarning'), { end: recipient.slice(-4) })}</Text> : null}

            {/*
              LES DEUX GARDE-FOUS QUI MANQUAIENT ICI.
          
              L'empoisonnement d'adresse et la PDA Solana n'étaient signalés qu'à
              l'étape 1, et `goStep2` en était le SEUL blocage. Or un lien de paiement
              prérempli démarre à l'étape 2 et rejoint directement le récapitulatif :
              il ne passait donc par aucun des deux. Un QR menant à une adresse
              sosie, ou à un compte de jeton Solana, arrivait ici sans un mot.
          
              Le récapitulatif est le seul point que TOUS les chemins traversent.
              C'est donc ici que le garde-fou doit vivre, en plus de l'étape 1.
            */}
            {poisoning ? (
              <Card style={{ borderColor: colors.danger, gap: space[2] }}>
                <Text variant="body" tone="danger">{t("suspiciousAddressTitle")}</Text>
                <Text variant="caption" tone="secondary">{t("suspiciousAddressBody")}</Text>
                <View style={{ flexDirection: 'row', gap: space[2], alignItems: 'center' }}>
                  <AddressGlyph address={poisoning.lookalike} size={28} />
                  <Text variant="caption" tone="secondary" style={{ flex: 1 }}>{groupAddress(poisoning.lookalike)}</Text>
                </View>
              </Card>
            ) : null}
            {isSolanaPda ? <Text variant="caption" tone="danger">{t('solanaPdaWarning')}</Text> : null}
            <AntiDrainerBanner loading={isSimulating} simulation={simResult} />
            {simResult?.warningLevel === 'critical' ? (
              <View style={{ paddingVertical: space[1] }}>
                <Checkbox
                  tone="danger"
                  size={20}
                  checked={forceSendChecked}
                  onChange={setForceSendChecked}
                  label={<Text variant="caption" tone="danger">{t('antiDrainerForceSendConfirm')}</Text>}
                />
              </View>
            ) : null}
          </FadeInUp>
        ) : null}

        {/* ── 4. Suivi ── */}
        {step === 4 ? (
          <>
            {/* Le moment de l'envoi : orbite, comète d'or, puis célébration à la confirmation. */}
            <SendResult stage={stage} amount={`${formatTokenAmount(amountRaw, decimals)} ${symbol}`} dest={`${t('towards')} ${destLabel ?? shortAddress(recipient)} · ${chain.name}`} />
            <Card style={{ gap: space[4] }}>
              <TxSteps stage={stage} />
              {stage === 'failed' ? <Text variant="caption" tone="danger">{t("txFailedMsg")}</Text> : null}
              {stillPending && stage !== 'failed' && stage !== 'confirmed' ? <Text variant="caption" tone="secondary">{t('txStillPending')}</Text> : null}
            </Card>
            <Text variant="caption" tone="tertiary" style={{ textAlign: 'center' }}>{t("canLeaveScreenInfo")}</Text>
            {hash ? <Button label={t('trackTransaction')} variant="secondary" size="md" onPress={() => router.push({ pathname: '/tracking', params: { hash, chainId: chain.id } })} /> : null}
            <View style={{ flex: 1 }} />
            <Button label={t("actionDone")} onPress={() => router.dismissTo('/home')} />
          </>
        ) : null}
      </ScrollView>
      {/*
        L'ANNEAU « MAINTENIR POUR ENVOYER » EST FIXÉ EN BAS, hors du défilement :
        au bout du récapitulatif, il passait sous la barre système dès que le
        contenu dépassait l'écran (« Maintenir pour envoyer » coupé). Seul le
        récapitulatif défile au-dessus — comme Phantom et Rainbow.
      */}
      {step === 3 ? (
        <View style={{ paddingHorizontal: SCREEN_MARGIN, paddingTop: space[2], paddingBottom: insets.bottom + space[3], backgroundColor: colors.bg }}>
          {/* Comme les autres étapes, un bouton ; le code ou l'empreinte confirment ensuite (ConfirmUnlock). */}
          <Button
            label={t("send")}
            variant={simResult?.warningLevel === 'critical' ? 'destructive' : 'primary'}
            onPress={() => setConfirming(true)}
            /*
              ET ILS BLOQUENT. Les afficher sans empêcher l'envoi ne servirait à
              rien pour une PDA : les fonds y sont définitivement perdus, il n'y a
              pas de cas légitime à couvrir. L'adresse sosie bloque aussi, par
              cohérence avec l'étape 1 qui la bloquait déjà.
            */
            disabled={
              isSimulating ||
              overBalanceAfterFee ||
              !!poisoning ||
              isSolanaPda ||
              (simResult?.warningLevel === 'critical' && !forceSendChecked)
            }
          />
        </View>
      ) : null}
      </KeyboardAvoid>

      {/* Le destinataire, en feuille au-dessus de l'écran du montant (comme Coinbase). */}
      <Sheet visible={recipientOpen} onClose={() => setRecipientOpen(false)}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
          <Text style={{ flex: 1, fontSize: 24, lineHeight: 30, fontFamily: fontFamily.bold, color: colors.text }}>{t("aiSend")}</Text>
          <HeadRound icon="close" label={t('close')} onPress={() => setRecipientOpen(false)} />
        </View>
        {/* ── 1. Destinataire (comme Coinbase : « Vers », Coller, Scanner, Contacts, mes comptes, récents) ── */}
          <View style={{ gap: space[4] }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 60, paddingLeft: 18, paddingRight: 8, borderRadius: 30, backgroundColor: colors.surface1, borderWidth: 1, borderColor: recipientOk ? colors.text : colors.border }}>
              <Text style={{ fontSize: 17, fontFamily: fontFamily.bold, color: colors.text }}>{t("labelTo")}</Text>
              <TextInput
                value={to}
                onChangeText={(v) => { setTo(v); setAddressError(null); }}
                autoFocus={!to}
                returnKeyType="next"
                onSubmitEditing={() => recipientOk && !poisoning && void goStep2()}
                placeholder={t("placeholderAddress")}
                placeholderTextColor={colors.textTertiary}
                autoCapitalize="none"
                autoCorrect={false}
                spellCheck={false}
                accessibilityLabel={t("placeholderAddress")}
                style={[{ flex: 1, minWidth: 0, fontSize: 16, fontFamily: fontFamily.medium, color: colors.text, paddingVertical: 12 }, Platform.OS === 'web' ? ({ outlineStyle: 'none' } as object) : null]}
              />
              {to ? (
                <IconButton icon="close" label={t("keypadErase")} tone="ghost" onPress={() => setTo('')} />
              ) : (
                <KPressable onPress={paste} haptic="light" accessibilityRole="button" accessibilityLabel={t("a11yPasteAddress")} style={{ height: 44, paddingHorizontal: 16, borderRadius: 22, backgroundColor: colors.surface3, alignItems: 'center', justifyContent: 'center' }}>
                  <Text style={{ fontSize: 14.5, fontFamily: fontFamily.bold, color: colors.text }}>{t("chipPaste")}</Text>
                </KPressable>
              )}
            </View>

            {recipientOk ? (
              /* Ce qu'on reconnaît de l'adresse : contact, ENS, ou « adresse inconnue » et l'adresse groupée. */
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 14 }}>
                <AddressGlyph address={recipient} size={48} />
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Text numberOfLines={1} style={{ fontSize: 16.5, fontFamily: fontFamily.bold, color: colors.text }}>{contactName ?? (isEns ? to.trim() : t("unknownAddress"))}</Text>
                  <Text numberOfLines={2} style={{ fontSize: 13.5, color: colors.textSecondary }}>{groupAddress(recipient)}</Text>
                </View>
              </View>
            ) : (
              <View style={{ gap: 4 }}>
                {([['scan', t("chipScan"), () => { setRecipientOpen(false); router.push('/scan'); }], ['contacts', t("chipContacts"), () => { setRecipientOpen(false); setPickContact(true); }]] as const).map(([icon, title, onPress]) => (
                  <KPressable key={icon} noScale onPress={onPress} accessibilityRole="button" accessibilityLabel={title} style={{ flexDirection: 'row', alignItems: 'center', gap: 14, minHeight: 60 }}>
                    <View style={{ width: 44, height: 44, borderRadius: 22, backgroundColor: colors.surface2, alignItems: 'center', justifyContent: 'center' }}>
                      <Icon name={icon} size={20} color={colors.text} />
                    </View>
                    <Text style={{ flex: 1, fontSize: 17, fontFamily: fontFamily.bold, color: colors.text }}>{title}</Text>
                    <Icon name="chevron" size={16} color={colors.textTertiary} />
                  </KPressable>
                ))}
              </View>
            )}

            {isEns && ens.status === 'resolving' ? <Text variant="caption" tone="secondary">{t(tonDomain ? 'resolvingName' : 'resolvingEns')}</Text> : null}

            {poisoning ? (
              <Card style={{ borderColor: colors.danger, gap: space[2] }}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: space[2] }}><Icon name="alert" size={18} color={colors.danger} /><Text variant="body" tone="danger">{t("suspiciousAddressTitle")}</Text></View>
                <Text variant="bodySecondary" tone="secondary">{t("suspiciousAddressBody")}</Text>
                <View style={{ flexDirection: 'row', gap: space[2] }}><AddressGlyph address={poisoning.lookalike} size={28} /><Text variant="caption" tone="secondary" style={{ flex: 1 }}>{groupAddress(poisoning.lookalike)}</Text></View>
                <View style={{ flexDirection: 'row', gap: space[2] }}><AddressGlyph address={recipient} size={28} /><Text variant="caption" tone="danger" style={{ flex: 1 }}>{groupAddress(recipient)}</Text></View>
              </Card>
            ) : recipientOk && !isKnown ? (
              <Card style={{ borderColor: colors.warning, gap: space[1] }}>
                <Text variant="body" tone="warning">{t("neverSentWarning")}</Text>
                <Text variant="bodySecondary" tone="secondary">{t("checkEndWarning")}<Text variant="body">…{recipient.slice(-4)}</Text></Text>
              </Card>
            ) : null}
            {isContract ? <Text variant="caption" tone="warning">{t("contractAddressWarning")}</Text> : null}
            {/*
              Adresse Solana hors-courbe : c'est une PDA — compte de jeton ou
              compte de programme — que personne ne peut signer. Y envoyer du
              SOL, c'est le perdre définitivement, et l'adresse d'un compte de
              jeton se copie aussi facilement que celle d'un portefeuille.
            */}
            {isSolanaPda ? <Text variant="caption" tone="warning">{t('solanaPdaWarning')}</Text> : null}
            {contactName ? <Text variant="caption" tone="secondary">{fill(t('contactLabel'), { contact: contactName })}</Text> : null}

            {memoCapable && !params.memo ? (
              <View style={{ gap: space[1] }}>
                <Text variant="caption" tone="secondary">{t('commentLabel')}</Text>
                <Input placeholder={t('commentPlaceholder')} value={comment} onChangeText={setComment} autoCapitalize="none" maxLength={120} />
                {family === 'ton' ? <Text variant="caption" tone="tertiary">{t('commentHint')}</Text> : null}
              </View>
            ) : null}

            {/* Mes autres comptes : s'envoyer à soi-même en un appui (adresses de la famille en cours). */}
            {!recipientOk && ownTargets.length > 0 ? (
              <View style={{ gap: 2 }}>
                <Text style={{ fontSize: 15, fontFamily: fontFamily.bold, color: colors.textSecondary, marginBottom: 4 }}>{t("accounts")}</Text>
                {ownTargets.map((o) => (
                  <KPressable key={o.address} noScale onPress={() => { haptic.light(); setTo(o.address); }} accessibilityRole="button" accessibilityLabel={o.label} style={{ flexDirection: 'row', alignItems: 'center', gap: 14, minHeight: 72 }}>
                    <AddressGlyph address={o.address} size={52} />
                    <View style={{ flex: 1, minWidth: 0 }}>
                      <Text numberOfLines={1} style={{ fontSize: 16.5, fontFamily: fontFamily.bold, color: colors.text }}>{o.label}</Text>
                      <Text numberOfLines={1} style={{ fontSize: 14, color: colors.textSecondary }}>{shortAddress(o.address)} · {o.chain}</Text>
                    </View>
                  </KPressable>
                ))}
              </View>
            ) : null}

            {!recipientOk && allRecents.length === 0 && ownTargets.length === 0 ? (
              /* Rien à proposer : un état vide qui occupe le bas de l'écran, au lieu d'un trou. */
              <View style={{ alignItems: 'center', justifyContent: 'center', gap: 8, paddingVertical: space[3] }}>
                <Text style={{ fontSize: 15, color: colors.textSecondary, textAlign: 'center' }}>{t('sendNoRecents')}</Text>
              </View>
            ) : !recipientOk && allRecents.length > 0 ? (
              <View style={{ gap: 2 }}>
                <Text style={{ fontSize: 15, fontFamily: fontFamily.bold, color: colors.textSecondary, marginBottom: 4 }}>{t("recents")}</Text>
                {(
                  allRecents.slice(0, 6).map((rc) => (
                    <KPressable key={rc.address} noScale onPress={() => { haptic.light(); setTo(rc.address); }} accessibilityRole="button" accessibilityLabel={rc.address} style={{ flexDirection: 'row', alignItems: 'center', gap: 14, minHeight: 72 }}>
                      <AddressGlyph address={rc.address} size={52} />
                      <View style={{ flex: 1, minWidth: 0 }}>
                        <Text numberOfLines={1} style={{ fontSize: 16.5, fontFamily: fontFamily.bold, color: colors.text }}>{contacts.find((c) => sameAddress(c.address, rc.address))?.name ?? shortAddress(rc.address)}</Text>
                        <Text numberOfLines={1} style={{ fontSize: 14, color: colors.textSecondary }}>{groupAddress(rc.address)}</Text>
                      </View>
                    </KPressable>
                  ))
                )}
              </View>
            ) : null}
            {addressError ? <Text variant="caption" tone="danger">{addressError}</Text> : null}
            {wlBlocked ? (
              <Button label={t('wlAddFromSend')} variant="secondary" icon="security" onPress={() => router.push({ pathname: '/whitelist', params: { address: recipient } })} />
            ) : null}
            {/* « Continuer » n'apparaît qu'avec une adresse valide, juste sous elle (comme Coinbase : pas de bouton mort en bas d'écran). */}
            {recipientOk ? <Button label={t("actionContinue")} onPress={() => void goStep2()} disabled={!!poisoning} /> : null}
          </View>
      </Sheet>

      {/* Choisir le token à envoyer (ouvert depuis l'écran du montant), comme Coinbase. */}
      <Sheet visible={pickToken} onClose={() => { setPickToken(false); setNetMenu(false); }}>
        {(() => {
          const q = search.trim().toLowerCase();
          const { main, small } = splitHoldings(sendable);
          const base = [...main, ...small].filter((h) => {
            const isTestnet = getAdapter(h.chainId).config.testnet === true;
            return h.raw > 0n && isTestnet === (environment === 'testnet') && (!recipientOk || getAdapter(h.chainId).config.family === family);
          });
          const nets = [...new Set(base.map((h) => h.chainId))];
          const list = base.filter((h) => (!netFilter || h.chainId === netFilter) && (!q || h.symbol.toLowerCase().includes(q) || h.name.toLowerCase().includes(q) || getAdapter(h.chainId).config.name.toLowerCase().includes(q)));
          const close = () => { setPickToken(false); setNetMenu(false); };
          const head = (title: string, back?: () => void) => (
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingBottom: 12, borderBottomWidth: 1, borderBottomColor: colors.border }}>
              {back ? <HeadRound icon="back" label={t('back')} onPress={back} /> : null}
              <Text numberOfLines={1} style={{ flex: 1, fontSize: 24, lineHeight: 30, fontFamily: fontFamily.bold, color: colors.text }}>{title}</Text>
              <HeadRound icon="close" label={t('close')} onPress={close} />
            </View>
          );
          if (netMenu) {
            // Choix du réseau : « Tous les réseaux », puis ceux où l'on détient quelque chose.
            const Opt = ({ id, label, logo }: { id: string | null; label: string; logo?: string }) => (
              <KPressable noScale onPress={() => { haptic.selection(); setNetFilter(id); setNetMenu(false); }} accessibilityRole="radio" accessibilityState={{ selected: netFilter === id }} accessibilityLabel={label} style={{ flexDirection: 'row', alignItems: 'center', gap: 14, minHeight: 64, paddingHorizontal: 16, borderRadius: 14, backgroundColor: colors.surface2 }}>
                {logo ? <LogoImage uri={logo} size={34} /> : <Icon name="networks" size={24} color={colors.text} />}
                <Text style={{ flex: 1, fontSize: 17, fontFamily: fontFamily.bold, color: colors.text }}>{label}</Text>
                {netFilter === id ? <Icon name="check" size={24} color={colors.text} /> : null}
              </KPressable>
            );
            return (
              <>
                {head(t('network'), () => setNetMenu(false))}
                <View style={{ gap: 10 }}>
                  <Opt id={null} label={t('sendAllNetworks')} />
                  {nets.map((id) => <Opt key={id} id={id} label={getAdapter(id).config.name} logo={chainIconUrl(id) ?? undefined} />)}
                </View>
              </>
            );
          }
          return (
            <>
              {head(t('sendChooseToken'))}
              <View style={{ flexDirection: 'row', gap: 10 }}>
                <View style={{ flex: 1 }}><Input icon="search" placeholder={t('searchCrypto')} value={search} onChangeText={setSearch} autoCapitalize="none" /></View>
                <KPressable onPress={() => setNetMenu(true)} haptic="light" accessibilityRole="button" accessibilityLabel={t('network')} style={{ height: 52, paddingHorizontal: 12, borderRadius: 26, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface1, flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                  {netFilter && chainIconUrl(netFilter) ? <LogoImage uri={chainIconUrl(netFilter)!} size={28} /> : <Icon name="networks" size={22} color={colors.text} />}
                  <Icon name="caretDown" size={16} color={colors.text} />
                </KPressable>
              </View>
              {showTestnets ? <SegmentedControl items={[{ key: 'mainnet', label: t("tabMainnet") }, { key: 'testnet', label: t("tabTestnet") }]} value={environment} onChange={setEnvironment} /> : null}
              {pf.loading && pf.holdings.length === 0 ? (
                <View style={{ gap: 10 }}>{[0, 1, 2].map((i) => <Skeleton key={i} height={56} />)}</View>
              ) : list.length === 0 ? (
                <EmptyState icon="send" title={q ? t("emptySearchTitle") : t("emptySendTitle")} body={q ? undefined : t("emptySendBody")} actionLabel={q ? undefined : t("receive")} onAction={q ? undefined : () => router.replace('/receive')} />
              ) : (
                <View>
                  {list.map((h) => {
                    const cfg = getAdapter(h.chainId).config;
                    const ic = holdingIcon(h, cfg, chainIconUrl(h.chainId));
                    return (
                      <KPressable
                        key={h.id}
                        noScale
                        onPress={() => {
                          haptic.light();
                          setPicked(h);
                          setActiveChain(h.chainId);
                          setAmount('');
                          setAmountError(null);
                          close();
                        }}
                        accessibilityRole="button"
                        accessibilityLabel={`${h.symbol} ${cfg.name}`}
                        style={{ flexDirection: 'row', alignItems: 'center', gap: 14, minHeight: 70 }}
                      >
                        <TokenIcon symbol={h.symbol} logo={ic.logo} seed={h.contract ?? h.chainId} size={48} badge={ic.badge} />
                        <View style={{ flex: 1, minWidth: 0 }}>
                          <Text numberOfLines={1} style={{ fontSize: 17, fontFamily: fontFamily.bold, color: colors.text }}>{h.symbol}</Text>
                          <Text numberOfLines={1} style={{ fontSize: 13.5, color: colors.textSecondary }}>{cfg.name}</Text>
                        </View>
                        <View style={{ alignItems: 'flex-end' }}>
                          <Text tabular style={{ fontSize: 16, fontFamily: fontFamily.semibold, color: colors.text }}>{h.price > 0 ? `${formatFiat(h.fiat)} ${sym}` : cfg.testnet ? t('testnetNoValue') : '—'}</Text>
                          <Text tabular style={{ fontSize: 14, color: colors.textSecondary }}>{formatTokenAmount(h.raw, h.decimals)} {h.symbol}</Text>
                        </View>
                      </KPressable>
                    );
                  })}
                </View>
              )}
            </>
          );
        })()}
      </Sheet>

      {/*
        Filtré sur la famille de la chaîne active : proposer un contact Bitcoin
        pendant un envoi Solana ne produirait qu'un refus incompréhensible.
      */}
      <ContactPicker
        visible={pickContact}
        family={family}
        onClose={() => setPickContact(false)}
        onPick={(address) => {
          setTo(address);
          setAddressError(null);
        }}
      />

      <ConfirmUnlock
        visible={confirming}
        title={fill(t('sendConfirmUnlockTitle'), { amount: formatTokenAmount(amountRaw, decimals), symbol: symbol })}
        subtitle={fill(t('sendConfirmUnlockSubtitle'), { dest: destLabel ?? shortAddress(recipient), chain: chain.name })}
        perform={perform}
        onDone={() => { setConfirming(false); setStep(4); }}
        onCancel={() => setConfirming(false)}
        aiContext={{
          to: recipient,
          value: `${formatTokenAmount(amountRaw, decimals)} ${symbol}`,
          method: 'transfer',
          network: chain.name,
          chainId: targetChainId,
          from: senderAddress,
          fiatValue: price > 0 ? `${formatFiat(fiatOfAmount)} ${sym}` : undefined,
          memo,
          recipient: {
            contactName,
            ownAccount: isOwnRecipient,
            paidBefore: paidBefore,
            lookalikeOf: poisoning?.lookalike,
            isContract,
          },
        }}
      />
    </View>
  );
}

// Lecture seule : rien à signer ici (ui/WatchOnlyGate).
export default withWatchOnlyGate(SendInner);
