import AsyncStorage from '@react-native-async-storage/async-storage';
import { attachPriceCacheStorage } from '../src';
import { useEffect, useRef, useState } from 'react';
import { JournalProbe } from '../ui/JournalProbe';
import { Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import { Stack, router, usePathname } from 'expo-router';
import type { ErrorBoundaryProps } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { OfflineBanner } from '../ui/OfflineBanner';
import { FloatingAiAssistant } from '../components/ai/FloatingAiAssistant';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { useWallet } from '../lib/walletStore';
import { useAuraBinding } from '../lib/auraBinding';
import { useAiStore } from '../lib/aiStore';
import { useSettings, useT } from '../lib/settingsStore';
import { useCustomTokens } from '../lib/customTokensStore';
import { useContacts } from '../lib/contactsStore';
import { useNotifCenter } from '../lib/notificationCenter';
import { syncPushIfEnabled } from '../lib/pushRegister';
import { useCustomChains } from '../lib/customChainsStore';
import { usePendingBtc } from '../lib/pendingBtc';
import { usePendingTx } from '../lib/pendingTx';
import { devAuditEnabled } from '../lib/devAudit/gate';
import { installNetWatch } from '../lib/devAudit/netWatch';
import { noteRoute } from '../lib/devAudit/routeLog';
import { walletAddresses } from '../lib/devAudit/checks';
import { useWalletConnect } from '../lib/walletconnect';
import { useFonts } from 'expo-font';
import { RootErrorBoundary, ErrorScreen } from '../ui/ErrorBoundary';
import { WalletConnectHost } from '../ui/WalletConnectHost';
import { TonConnectHost } from '../ui/TonConnectHost';
import { ClipboardConnectHost } from '../ui/ClipboardConnectHost';
import { ConnectOfferSheet } from '../ui/ConnectOfferSheet';
import { WebDashboard } from '../ui/web/WebDashboard';
import { ToastHost } from '../ui/ToastHost';
import { AutoLock } from '../ui/AutoLock';
import { PrivacyScreen } from '../ui/PrivacyScreen';
import { useDriveFlow } from '../lib/googleDrive';
import { PriceAlertWatcher } from '../ui/PriceAlertWatcher';
import { usePriceAlerts } from '../lib/priceAlertsStore';
import { useRecentRecipients } from '../lib/recentRecipientsStore';
import { useTokenPrefs } from '../lib/tokenPrefsStore';
import { DeepLinks } from '../ui/DeepLinks';
import { Splash } from '../ui/Splash';
import { useTheme, fontSize, radii } from '../ui/theme';
import { installNativeKdf } from '../lib/nativeKdf';

/*
 * Calcul natif de scrypt / PBKDF2 (déverrouillage, sauvegardes, graines) :
 * installé AVANT tout rendu, pour que le premier déverrouillage en profite.
 * Auto-testé contre @noble ; sans module natif, rien ne change (lib/nativeKdf).
 */
installNativeKdf();

console.log('[Kalyx] _layout.tsx chargé');

/** ErrorBoundary d'Expo Router (capture les erreurs des routes). */
export function ErrorBoundary({ error, retry }: ErrorBoundaryProps) {
  console.error('[Kalyx] Expo Router ErrorBoundary :', error?.message, error?.stack);
  return <ErrorScreen error={error} onRetry={retry} />;
}

/** Écrans de la barre d'onglets : entre eux, un fondu (voir plus bas). */

/** Écrans ouverts app verrouillée : le code, et des pages sans aucune donnée du portefeuille. */
// `/journal` n'y est PAS : il montre l'activité de l'app (écrans, URL de dApps, erreurs) et se partage ;
// il ne s'ouvre qu'une fois le coffre déverrouillé.
const LOCKED_ALLOWED = new Set(['/', '/unlock', '/legal', '/faq', '/about', '/licenses']);

export default function RootLayout() {
  const { mode, colors } = useTheme();
  const t = useT();
  // L'Aura lit les états réels de l'app (réseau, synchronisation) et pilote le
  // halo. Monté ici, une seule fois, pour toute la durée de vie de l'app.
  useAuraBinding();
  /*
   * Ouverture de l'app — deux chemins, un seul moment de marque dans chacun.
   *
   * Utilisateur qui revient : le splash joue (particules, allumage, KALYX),
   * puis l'app apparaît dessous.
   *
   * TOUT PREMIER LANCEMENT : pas de splash. L'écran de bienvenue EST
   * l'ouverture — il allume le logo, fait naître le halo, puis déroule nom,
   * baseline, arguments et boutons d'un seul tenant. Avant, on jouait le
   * splash PUIS la bienvenue : deux entrées de marque à la suite, la seconde
   * annulant l'effet de la première. C'était ça, la sensation de « deux phases
   * séparées ».
   *
   * On attend `ready` pour trancher (quelques images : bootstrap ne fait que
   * lire le stockage local), en n'affichant rien d'autre que le fond du thème.
   */
  const storeReady = useWallet((s) => s.ready);
  const hasWallet = useWallet((s) => s.hasWallet);
  const isUnlocked = useWallet((s) => s.isUnlocked);
  const pathname = usePathname();
  // AUDIT IA (version test seulement) : observateur réseau et parcours d'écrans, en mémoire.
  useEffect(() => {
    if (!devAuditEnabled()) return;
    installNetWatch(walletAddresses);
  }, []);
  useEffect(() => {
    if (devAuditEnabled() && pathname) noteRoute(pathname);
  }, [pathname]);
  /*
   * GARDE GLOBALE DU VERROUILLAGE. Elle ne vivait que dans `app/index.tsx` : un
   * lien profond (`kalyx://history`, `kalyx://wallets`…) ouvrait l'écran
   * directement, SANS passer par l'index — historique et soldes lisibles, et
   * suppression d'un portefeuille possible, app verrouillée. Tant qu'un
   * portefeuille existe et n'est pas déverrouillé, seuls l'écran de code et
   * des pages sans donnée restent accessibles.
   */
  useEffect(() => {
    if (!storeReady || !hasWallet || isUnlocked) return;
    if (!LOCKED_ALLOWED.has(pathname)) router.replace('/unlock');
  }, [storeReady, hasWallet, isUnlocked, pathname]);
  const [opening, setOpening] = useState<'wait' | 'splash' | 'done'>('wait');
  const [bootError, setBootError] = useState(false);
  /** Session demandée au lancement (leurre ou réelle) : un nouvel essai rouvre LA MÊME. */
  const bootDecoyId = useRef<string | null>(null);
  const retrying = useRef(false);
  /*
   * Chargements de démarrage en ÉCHEC (réglages, contacts…, WalletConnect),
   * rejoués par « Réessayer ». Seul le coffre l'était : un stockage illisible
   * au lancement fait souvent échouer les autres en même temps, et l'app
   * repartait ensuite sans réglages ni contacts jusqu'au prochain lancement.
   * Ceux qui ont réussi ne sont PAS rejoués (WalletConnect s'initialiserait deux fois).
   */
  const failedLoads = useRef<Map<string, () => Promise<unknown> | unknown>>(new Map());
  const runLoads = async (loads: [string, () => Promise<unknown> | unknown][]) => {
    for (const [name, load] of loads) {
      try {
        await load();
        failedLoads.current.delete(name);
      } catch (e) {
        failedLoads.current.set(name, load);
        console.error(`[Kalyx] chargement « ${name} » a échoué :`, e);
      }
    }
  };
  const retryBoot = () => {
    if (retrying.current) return; // double appui : un seul démarrage à la fois
    retrying.current = true;
    setBootError(false);
    const id = bootDecoyId.current;
    const run = id ? useWallet.getState().bootDecoy(id) : useWallet.getState().bootstrap();
    void run
      .catch((e) => {
        console.error('[Kalyx] démarrage a échoué (nouvel essai) :', e);
        setBootError(true);
      })
      // Après le coffre, comme au lancement : la session (leurre ou réelle) est fixée.
      .then(() => runLoads([...failedLoads.current]))
      .finally(() => {
        retrying.current = false;
      });
  };
  useEffect(() => {
    if (!storeReady || opening !== 'wait') return;
    /*
     * Session LEURRE : l'app vient de redémarrer pour y entrer, juste après le
     * code. Rejouer l'animation d'ouverture trahirait ce redémarrage — un vrai
     * déverrouillage mène droit à l'accueil, celui-ci aussi.
     */
    setOpening(hasWallet && !bootDecoyId.current ? 'splash' : 'done');
  }, [storeReady, hasWallet, opening]);
  // Typo du design system (Inter). On attend le chargement avant de
  // rendre, sinon RN plante sur une fontFamily inconnue.
  const [fontsLoaded] = useFonts({
    // Inter (SIL OFL), la plus proche libre de Coinbase Sans. Mêmes clés de graisse qu'avant.
    'Kalyx-Regular': require('@expo-google-fonts/inter/400Regular/Inter_400Regular.ttf'),
    'Kalyx-Medium': require('@expo-google-fonts/inter/500Medium/Inter_500Medium.ttf'),
    'Kalyx-Semibold': require('@expo-google-fonts/inter/600SemiBold/Inter_600SemiBold.ttf'),
    // Le « gras » de Coinbase Sans correspond au SemiBold d'Inter.
    'Kalyx-Bold': require('@expo-google-fonts/inter/600SemiBold/Inter_600SemiBold.ttf'),
  });
  const bootstrap = useWallet((s) => s.bootstrap);
  const loadSettings = useSettings((s) => s.load);
  const loadCustomTokens = useCustomTokens((s) => s.load);
  const loadContacts = useContacts((s) => s.load);
  const loadNotifs = useNotifCenter((s) => s.load);
  const loadCustomChains = useCustomChains((s) => s.load);
  const loadPendingBtc = usePendingBtc((s) => s.load);
  const loadPendingTx = usePendingTx((s) => s.load);
  const loadPriceAlerts = usePriceAlerts((s) => s.load);
  const loadRecents = useRecentRecipients((s) => s.load);
  const loadTokenPrefs = useTokenPrefs((s) => s.load);
  const initWalletConnect = useWalletConnect((s) => s.init);
  const loadAiState = useAiStore((s) => s.loadInitialState);
  const loadDriveFlow = useDriveFlow((s) => s.load);

  // Notifications de réception : remet la surveillance à jour à chaque ouverture déverrouillée (si activée).
  useEffect(() => {
    if (storeReady && hasWallet && isUnlocked) void syncPushIfEnabled();
  }, [storeReady, hasWallet, isUnlocked]);

  // Web : fond de page sombre garanti (au cas où +html.tsx ne serait pas honoré)
  // + on empêche la bande blanche autour de la colonne centrée.
  useEffect(() => {
    if (Platform.OS !== 'web') return;
    // document n'est pas typé sans la lib DOM (tsconfig ciblé mobile) : accès gardé.
    const doc = (globalThis as any).document;
    if (!doc) return;
    doc.documentElement.style.backgroundColor = colors.bg;
    doc.body.style.backgroundColor = colors.bg;
    // Empêche la traduction auto du navigateur (Google Traduction réécrit les
    // nœuds texte et casse React : « Failed to execute removeChild »).
    const el = doc.documentElement as unknown as { setAttribute: (k: string, v: string) => void; lang: string };
    el.lang = useSettings.getState().language || 'en';
    el.setAttribute('translate', 'no');
    // Le CSS de +html.tsx est ignoré par l'export web (`output: 'single'`) : on
    // l'injecte donc au runtime. Objectifs : (1) plus AUCUN débordement/scroll
    // horizontal ni tremblement sur mobile ; (2) un repli de police universel
    // pour que TOUT glyphe (accents, ponctuation) s'affiche même hors Inter.
    const d2 = doc as unknown as {
      getElementById: (id: string) => unknown;
      createElement: (t: string) => { id: string; textContent: string };
      head: { appendChild: (n: unknown) => void };
    };
    if (!d2.getElementById('kalyx-web-css')) {
      const style = d2.createElement('style');
      style.id = 'kalyx-web-css';
      style.textContent = `
        html, body { overflow-x: hidden; max-width: 100%; }
        #root { overflow-x: hidden; max-width: 100vw; }
        * { -webkit-tap-highlight-color: transparent; }
        body, button, input, textarea {
          font-family: Kalyx-Regular, Inter, -apple-system, BlinkMacSystemFont,
            "Segoe UI", Roboto, "Helvetica Neue", Arial, "Noto Sans",
            "Apple Color Emoji", "Segoe UI Emoji", sans-serif;
        }
        img { max-width: 100%; }
      `;
      d2.head.appendChild(style);
    }
  }, [colors.bg]);

  useEffect(() => {
    // Sur web (tableau de bord WalletConnect), pas de coffre local ni de wallet-side :
    // on ne bootstrap pas les stores du wallet mobile.
    if (Platform.OS === 'web') return;
    console.log('[Kalyx] _layout: démarrage bootstrap');
    // Cache des prix, marchés et courbes relu du disque : l'app ne rouvre plus sur du vide.
    void attachPriceCacheStorage(AsyncStorage);
    (async () => {
      try {
        /*
         * Démarrage EN SESSION LEURRE (code de contrainte) : marqueur lu AVANT
         * tout chargement — le pare-feu est actif, et les chargements qui
         * suivent ne lisent rien des vraies données.
         */
        const decoyId = await (await import('../lib/decoyCurtain')).consumeDecoyBoot();
        bootDecoyId.current = decoyId ?? null;
        if (decoyId) await useWallet.getState().bootDecoy(decoyId);
        else await bootstrap();
        console.log('[Kalyx] bootstrap OK');
      } catch (e) {
        /*
         * Stockage illisible au lancement : sans cela `ready` ne passait jamais
         * à vrai et l'app restait sur un fond vide, sans message ni issue.
         */
        console.error('[Kalyx] bootstrap a échoué :', e);
        setBootError(true);
      }
      /*
       * Chargements INDÉPENDANTS : un seul en échec (fichier corrompu) n'empêche
       * plus les autres — contacts, réseaux, alertes… — de se charger.
       */
      const loads: [string, () => Promise<unknown> | unknown][] = [
        ['settings', loadSettings], ['customTokens', loadCustomTokens], ['contacts', loadContacts],
        ['notifs', loadNotifs], ['customChains', loadCustomChains], ['pendingBtc', loadPendingBtc], ['pendingTx', loadPendingTx],
        ['priceAlerts', loadPriceAlerts], ['recents', loadRecents], ['tokenPrefs', loadTokenPrefs],
        ['ai', loadAiState], ['driveFlow', loadDriveFlow],
      ];
      await runLoads([...loads, ['walletConnect', initWalletConnect]]);
    })();
  }, [bootstrap, loadSettings, loadCustomTokens, loadContacts, loadNotifs, loadCustomChains, loadPriceAlerts, loadRecents, loadTokenPrefs, initWalletConnect, loadAiState, loadPendingBtc, loadPendingTx, loadDriveFlow]);

  if (!fontsLoaded) return null;

  // WEB = tableau de bord desktop (le téléphone est le coffre-fort, le web est
  // une fenêtre WalletConnect en lecture seule). MOBILE = l'app wallet complète.
  if (Platform.OS === 'web') {
    return (
      <RootErrorBoundary>
        <GestureHandlerRootView style={{ flex: 1 }}>
          <SafeAreaProvider>
            <StatusBar style="light" />
            <WebDashboard />
            <ToastHost />
          </SafeAreaProvider>
        </GestureHandlerRootView>
      </RootErrorBoundary>
    );
  }

  return (
    <RootErrorBoundary>
      <GestureHandlerRootView style={{ flex: 1 }}>
      <SafeAreaProvider>
        {/* Icônes de statut claires sur thème sombre, et inversement. */}
        <StatusBar style={mode === 'dark' ? 'light' : 'dark'} />
        {/*
          FOND EXPLICITE — c'est la cause de l'écran noir entre deux pages.
          Ce conteneur n'avait pas de `backgroundColor`, et le fond de FENÊTRE
          natif est `#06070D` (app.config.ts). Pendant la transition de pile,
          l'écran sortant glisse et l'entrant n'a pas encore tout couvert :
          chaque pixel non peint laissait voir ce presque-noir. En thème clair,
          c'est un flash brutal ; en thème sombre, un clignotement de teinte.
        */}
        <View
          style={{ flex: 1, backgroundColor: colors.bg }}
        >
          <JournalProbe />
          <OfflineBanner />
        <Stack
          screenOptions={{
            headerShown: false, // chaque écran dessine son en-tête (ui/kit/ScreenHeader)
            /*
               PAS DE `freezeOnBlur` (il était activé). Il gelait le rendu React
               des écrans quittés, mais sur iOS un écran restait parfois GELÉ en
               revenant dessus — retour rapide, ou retour pendant la transition :
               écran tout blanc jusqu'à un nouvel aller-retour. Il n'apportait
               presque rien : les boucles d'animation (halo, paysage, éclats)
               tournent sur le fil UI de Reanimated, que le gel n'arrête pas.
            */
            headerStyle: { backgroundColor: colors.bg },
            headerTintColor: colors.text,
            headerShadowVisible: false,
            contentStyle: { backgroundColor: colors.bg },
            headerTitle: '',
            /*
               `ios_from_right` plutôt que `slide_from_right` : sur Android, il
               reproduit la poussée iOS — l'écran sortant recule ET s'assombrit
               légèrement pendant que l'entrant arrive, ce qui donne une
               profondeur que le glissement plat n'a pas. Sur iOS il retombe sur
               la transition système, qui est déjà celle-là.
            */
            animation: 'ios_from_right',
            // 220 ms était sec ; 280 laisse le geste se terminer, en cohérence
            // avec l'ouverture de l'app qu'on vient d'allonger.
            animationDuration: 240,
          }}
        >
          {/*
            ONGLETS : un seul écran de pile, `(tabs)`, qui contient les quatre
            onglets (voir `app/(tabs)/_layout.tsx`). On y arrive en fondu —
            depuis le déverrouillage ou la création du wallet — et non en
            poussée latérale, qui découvrait le fond sur le bord.
          */}
          <Stack.Screen name="(tabs)" options={{ animation: 'fade', animationDuration: 220, gestureEnabled: false }} />
          {/*
            LES GESTES DE L'ARGENT montent du bas, comme une feuille posée sur
            l'accueil (et y redescendent au retour) : on sent qu'on ouvre une
            action, pas qu'on change de page. Le balayage vers le bas les ferme.
          */}
          <Stack.Screen name="send" options={{ animation: 'slide_from_bottom', animationDuration: 280, gestureDirection: 'vertical' }} />
          <Stack.Screen name="receive" options={{ animation: 'slide_from_bottom', animationDuration: 280, gestureDirection: 'vertical' }} />
          <Stack.Screen name="swap" options={{ animation: 'slide_from_bottom', animationDuration: 280, gestureDirection: 'vertical' }} />
          <Stack.Screen name="buy" options={{ animation: 'slide_from_bottom', animationDuration: 280, gestureDirection: 'vertical' }} />
        </Stack>
        <WalletConnectHost />
        <TonConnectHost />
        <ClipboardConnectHost />
        <ConnectOfferSheet />
        <ToastHost />
        <AutoLock />
        <PrivacyScreen />
        <PriceAlertWatcher />
        <DeepLinks />
        <FloatingAiAssistant />
        {bootError && !storeReady ? (
          <View style={[StyleSheet.absoluteFill, { backgroundColor: colors.bg, zIndex: 101, alignItems: 'center', justifyContent: 'center', padding: 32, gap: 16 }]}>
            <Text style={{ color: colors.text, fontSize: fontSize.lg, textAlign: 'center' }}>{t('bootFailed')}</Text>
            <Pressable onPress={retryBoot} accessibilityRole="button" style={{ paddingVertical: 12, paddingHorizontal: 24, borderRadius: radii.full, backgroundColor: colors.primary }}>
              <Text style={{ color: colors.onPrimary, fontSize: fontSize.base }}>{t('retry')}</Text>
            </Pressable>
          </View>
        ) : opening === 'wait' ? (
          // Simple fond du thème : le temps de savoir s'il existe un wallet.
          // Surtout pas de roue de chargement — elle ferait exactement le trou
          // qu'on vient de supprimer.
          <View style={[StyleSheet.absoluteFill, { backgroundColor: colors.bg, zIndex: 100 }]} pointerEvents="none" />
        ) : opening === 'splash' ? (
          <Splash onFinish={() => setOpening('done')} />
        ) : null}
        {/*
          RIDEAU DE VERROUILLAGE, dans le MÊME rendu que l'écran visé. La
          redirection vers l'écran de code (effet plus haut) n'arrive qu'après
          un premier affichage : sans ce rideau, un écran protégé ouvert par un
          lien ou par le bouton retour se dessinait une fraction de seconde, avec
          les données restées en mémoire. Il bloque aussi les appuis.
        */}
        {storeReady && hasWallet && !isUnlocked && !LOCKED_ALLOWED.has(pathname) ? (
          <View style={[StyleSheet.absoluteFill, { backgroundColor: colors.bg, zIndex: 1000 }]} pointerEvents="auto" />
        ) : null}
        </View>
      </SafeAreaProvider>
      </GestureHandlerRootView>
    </RootErrorBoundary>
  );
}
