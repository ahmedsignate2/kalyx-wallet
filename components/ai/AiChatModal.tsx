import { APP_ROUTES_MAP } from '../../lib/aiAppMap';
import { settingsForAi } from '../../lib/aiSettingsGuide';
import { diagnosticsForAi, type Diagnostics } from '../../lib/aiDiagnostics';
import { collectDiagnostics } from '../../lib/aiDiagnosticsCollect';

/**
 * DONNÉES À LA DEMANDE : rien n'est chargé « au cas où ». L'assistant écrit une de ces balises quand la question l'exige ;
 * l'app charge seulement ça (une fois par message), puis lui repose la question avec les données.
 */
const NEED = { diagnostic: '<DIAGNOSTIC/>', history: '<HISTORIQUE/>', performance: '<PERFORMANCE/>' } as const;
type Need = keyof typeof NEED;
import { useWhitelist } from '../../lib/whitelistStore';
import { useRpcOverrides } from '../../lib/rpcOverridesStore';
import { SafeModal } from '../../ui/kit/SafeModal';
import { parseProposedActions } from '../../lib/aiActions';
import { formatDiagnosticContext } from '../../lib/diagnosticContext';
import { useState, useEffect, useEffectEvent, useRef } from 'react';
import { KeyboardAvoidingView, Platform, View, TextInput, ScrollView, FlatList } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Text, Chip, Pressable as KPressable } from '../../ui/kit';
import { space, radius, fontSize, radii } from '../../ui/tokens';
import { prettyModel } from '../../lib/aiModelName';
import { GOLD, IconDisc, Pulse, Rise, TypingDots } from '../../ui/nova';
import { useTheme } from '../../ui/theme';
import { useAiStore } from '../../lib/aiStore';
import { useSettings, useT, fiatSymbol } from '../../lib/settingsStore';
import { fill } from '../../lib/i18n';
import { formatFiat } from '../../src/domain/validation/format';
import { usePortfolioStore } from '../../lib/portfolio';
import { computeInsights, feesForAi, insightsForAi, periodsForAi, periodsMissingForAi } from '../../lib/portfolioInsights';
import { STANDARD_FEE_BPS, kalyxFeeBps } from '../../src/domain/swap/feeRate';
import { GOLD_TARGET_BPS, PREMIUM_FEE_BPS } from '../../src/domain/swap/premium';
import { lastPeriods, loadPeriods } from '../../lib/portfolioInsightsLoad';
import { pickSuggestions, type Suggestion, type SuggestionFacts } from '../../lib/aiSuggestions';
import { ANTHROPIC_WEB_SEARCH, buildAiRequestParams, anthropicBodyExtras, anthropicMaxTokens, anthropicText, aiErrorFromHttp, aiLanguageDirective, aiLanguageName, formatAiError, withAiLanguage } from '../../lib/aiConfig';
import { useAiChatHistoryStore, isUntitledSession } from '../../lib/aiChatHistoryStore';
import { useGasTracker } from '../../lib/gasTrackerStore';
import { Icon, type IconName } from '../../ui/icon';
import { RichText } from '../../ui/RichText';
import { plainText } from '../../lib/richText';
import { PROVIDER_DEFAULTS } from '../../lib/aiConfig';
import { router } from 'expo-router';
import { serializeCopilotContext } from '../../lib/copilotContext';
import { fetchAddressTransactions } from '../../lib/explorerApi';
import { useHistoryStore } from '../../lib/historyStore';
import { useWallet, backupStaleNow } from '../../lib/walletStore';
import { getAdapter } from '../../src';
import { FETCH_WALLET_HISTORY_TOOL, WEB_SEARCH_TOOL } from '../../lib/copilotTools';
import { startTurn } from '../../lib/aiToolBudget';
import { liveToolsGuide, parseLiveRequests, runLiveTools, stripLiveTags, type FeeChain } from '../../lib/aiLiveTools';
import { estimateTransferFee } from '../../lib/aiFees';
import { copilotError, copilotLog, newCopilotTraceId } from '../../lib/copilotLogger';
import * as Clipboard from 'expo-clipboard';
import { toast } from '../../lib/toast';
import { haptic } from '../../lib/haptics';
import { openTelegramTicket, normalizeSupportTicket, getClientEnvironmentInfo, generateTicketId } from '../../lib/telegramSupport';
import { useTicketHistoryStore } from '../../lib/ticketHistoryStore';
import { detectSensitiveSecrets, sanitizeSecrets } from '../../lib/secretDetector';
import { knownTxHashes } from '../../lib/knownTxHashes';
import { kalyxDocsPrompt } from '../../lib/kalyxDocs';
import { technicalLogger } from '../../lib/technicalLogger';
import { useShallow } from 'zustand/react/shallow';

function TicketSupportCard({ ticketContent }: { ticketContent: string }) {
  const { colors } = useTheme();
  const t = useT();
  const activeChain = useWallet((s) => s.activeChain);
  const activeChainName = getAdapter(activeChain)?.config?.name;
  const [normalizedTicket] = useState(() => normalizeSupportTicket(ticketContent, activeChainName));
  const [errorWarning, setErrorWarning] = useState<string | null>(null);
  const [isOpening, setIsOpening] = useState(false);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (normalizedTicket) {
      try {
        useTicketHistoryStore.getState().addTicket({ content: normalizedTicket });
      } catch {}
    }
  }, [normalizedTicket]);

  const secretCheck = detectSensitiveSecrets(normalizedTicket, knownTxHashes());

  const ticketIdMatch = normalizedTicket.match(/• ID\s*:\s*([^\n]+)/i);
  const ticketId = ticketIdMatch ? ticketIdMatch[1].trim() : null;

  const handleExport = async () => {
    setErrorWarning(null);
    const check = detectSensitiveSecrets(normalizedTicket, knownTxHashes());
    if (check.hasSecret) {
      setErrorWarning(t('secretTicketWarning'));
      return;
    }
    setIsOpening(true);
    try {
      await openTelegramTicket(normalizedTicket);
    } catch (e) {
      setErrorWarning(t('aiSupportOpenTelegramError'));
    } finally {
      setIsOpening(false);
    }
  };

  const handleCopy = async () => {
    setErrorWarning(null);
    const check = detectSensitiveSecrets(normalizedTicket, knownTxHashes());
    if (check.hasSecret) {
      setErrorWarning(t('secretTicketWarning'));
      return;
    }
    try {
      await Clipboard.setStringAsync(normalizedTicket);
      haptic.selection();
      setCopied(true);
      toast.success(t('aiSupportCopied'), t('aiSupportCopiedBody'));
      setTimeout(() => setCopied(false), 2500);
    } catch {
      setErrorWarning(t('aiSupportCopyError'));
    }
  };

  return (
    <View
      style={{
        marginTop: space[2],
        width: '100%',
        backgroundColor: colors.surface1,
        borderRadius: radius.container,
        borderWidth: 1,
        borderColor: colors.border,
        padding: space[3],
        gap: space[3],
      }}
    >
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: space[2] }}>
          <View style={{ width: 28, height: 28, borderRadius: radii.full, backgroundColor: colors.surface2, alignItems: 'center', justifyContent: 'center' }}>
            <Icon name="telegramLogo" size={16} color={colors.primary} />
          </View>
          <View>
            <Text variant="body" style={{ fontWeight: '600' }}>{t('aiSupportCardTitle')}</Text>
            {ticketId ? (
              <Text variant="micro" tone="tertiary" style={{ fontFamily: Platform.OS === 'ios' ? 'Courier' : 'monospace' }}>
                {ticketId}
              </Text>
            ) : null}
          </View>
        </View>
        <Chip label="@kalyxntw" />
      </View>

      <View
        style={{
          backgroundColor: colors.surface2,
          padding: space[3],
          borderRadius: radius.input,
          borderWidth: 1,
          borderColor: colors.border,
        }}
      >
        <Text variant="caption" tone="secondary" selectable style={{ fontFamily: Platform.OS === 'ios' ? 'Courier' : 'monospace', fontSize: fontSize.xs, lineHeight: 18 }}>
          {normalizedTicket}
        </Text>
      </View>

      {secretCheck.hasSecret || errorWarning ? (
        <View
          style={{
            flexDirection: 'row',
            alignItems: 'center',
            gap: space[2],
            padding: space[2],
            backgroundColor: 'rgba(255, 77, 94, 0.12)',
            borderRadius: radius.chip,
            borderWidth: 1,
            borderColor: colors.danger,
          }}
        >
          <Icon name="alert" size={16} color={colors.danger} />
          <Text variant="caption" tone="danger" style={{ flex: 1 }}>
            {errorWarning || t('secretTicketWarning')}
          </Text>
        </View>
      ) : null}

      <View style={{ flexDirection: 'row', gap: space[2] }}>
        <KPressable
          onPress={handleCopy}
          disabled={secretCheck.hasSecret}
          style={{
            flex: 1,
            flexDirection: 'row',
            alignItems: 'center',
            justifyContent: 'center',
            gap: space[1],
            height: 44,
            borderRadius: radius.round,
            backgroundColor: colors.surface2,
            borderWidth: 1,
            borderColor: colors.border,
            opacity: secretCheck.hasSecret ? 0.4 : 1,
          }}
        >
          <Icon name={copied ? 'checkmark' : 'copy'} size={16} color={copied ? colors.up : colors.text} />
          <Text variant="body" style={{ fontWeight: '600', color: copied ? colors.up : colors.text, fontSize: fontSize.sm }}>
            {copied ? t('aiSupportCopied') : t('aiSupportCopy')}
          </Text>
        </KPressable>

        <KPressable
          onPress={handleExport}
          disabled={secretCheck.hasSecret || isOpening}
          style={{
            flex: 1.2,
            flexDirection: 'row',
            alignItems: 'center',
            justifyContent: 'center',
            gap: space[1],
            height: 44,
            borderRadius: radius.round,
            backgroundColor: secretCheck.hasSecret ? colors.surface3 : colors.primary,
            opacity: secretCheck.hasSecret ? 0.4 : 1,
          }}
        >
          <Icon name="telegramLogo" size={16} color={secretCheck.hasSecret ? colors.textTertiary : colors.onPrimary} />
          <Text variant="body" style={{ fontWeight: '600', color: secretCheck.hasSecret ? colors.textTertiary : colors.onPrimary, fontSize: fontSize.sm }}>
            {t('aiSupportSendTelegram')}
          </Text>
        </KPressable>
      </View>
    </View>
  );
}

/** Nom affiché de chaque fournisseur (en-tête du chat). */
const PROVIDER_NAMES: Record<string, string> = { deepseek: 'DeepSeek', openai: 'OpenAI', anthropic: 'Anthropic', gemini: 'Gemini', groq: 'Groq', openrouter: 'OpenRouter', together: 'Together', huggingface: 'Hugging Face', custom: 'Custom' };

export function AiChatModal({ visible, onClose, context }: { visible: boolean, onClose: () => void, context: any }) {
  const { colors } = useTheme();
  const t = useT();
  const insets = useSafeAreaInsets();
  const { provider, apiKey, customUrl, customModel, copilotStatus, currentSearchQuery, setCopilotStatus } = useAiStore(useShallow((s) => ({ provider: s.provider, apiKey: s.apiKey, customUrl: s.customUrl, customModel: s.customModel, copilotStatus: s.copilotStatus, currentSearchQuery: s.currentSearchQuery, setCopilotStatus: s.setCopilotStatus })));
  const { profileName, language, fiat, aiToolsEnabled } = useSettings(useShallow((s) => ({ profileName: s.profileName, language: s.language, fiat: s.fiat, aiToolsEnabled: s.aiToolsEnabled })));
  const activeChain = useWallet((s) => s.activeChain);
  const accounts = useWallet((s) => s.accounts);
  const activeAccountIndex = useWallet((s) => s.activeAccountIndex);
  // Abonné : l'accueil se met à jour quand les soldes arrivent (avant : lu une fois, la carte manquait souvent).
  const pfHoldings = usePortfolioStore((s) => s.holdings);
  const pfKey = usePortfolioStore((s) => s.key);
  const { ethGas, fetchGas } = useGasTracker(useShallow((s) => ({ ethGas: s.ethGas, fetchGas: s.fetchGas })));
  // Les frais sont exprimés dans la devise de l'utilisateur, pas en dollars.
  useEffect(() => { if (visible) fetchGas(fiat); }, [visible, fiat, fetchGas]);
  
  const { sessions, activeSessionId, createNewSession, setActiveSession, addMessageToActive, deleteSession } = useAiChatHistoryStore(useShallow((s) => ({ sessions: s.sessions, activeSessionId: s.activeSessionId, createNewSession: s.createNewSession, setActiveSession: s.setActiveSession, addMessageToActive: s.addMessageToActive, deleteSession: s.deleteSession })));
  
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const initialPrompt = useAiStore((s) => s.initialPrompt);
  const sendInitialPrompt = useEffectEvent((prompt: string) => sendMessage(prompt));
  useEffect(() => {
    if (visible && initialPrompt) {
       setInput(initialPrompt);
       setTimeout(() => sendInitialPrompt(initialPrompt), 200);
       useAiStore.getState().closeChat();
       useAiStore.setState({ initialPrompt: null });
    }
  }, [visible, initialPrompt]);
  
  const [showHistory, setShowHistory] = useState(false);
  
  const activeSession = sessions.find(s => s.id === activeSessionId);
  const messages = activeSession?.messages || [];
  const scrollViewRef = useRef<ScrollView>(null);

  const requestAi = async (url: string, headers: Record<string, string>, body: unknown) => {
    const traceId = newCopilotTraceId();
    copilotLog(traceId, 'http.start', { url, provider, model: (body as { model?: string })?.model });
    const startedAt = Date.now();
    let response = await fetch(url, { method: 'POST', headers, body: JSON.stringify(body) });
    copilotLog(traceId, 'http.response', { status: response.status, ok: response.ok, elapsedMs: Date.now() - startedAt });
    if (response.status === 429) {
      copilotLog(traceId, 'http.rate_limit.retry', { delayMs: 1500 });
      await new Promise((resolve) => setTimeout(resolve, 1500));
      response = await fetch(url, { method: 'POST', headers, body: JSON.stringify(body) });
      copilotLog(traceId, 'http.retry.response', { status: response.status, ok: response.ok, elapsedMs: Date.now() - startedAt });
    }
    return response;
  };

  // Initialiser une nouvelle session si aucune n'est active à l'ouverture
  useEffect(() => {
    if (visible && !activeSessionId) {
      createNewSession();
    }
  }, [visible, activeSessionId, createNewSession]);

  // Accueil (session vide) : rendu au CENTRE, pas de bulle injectée dans l'historique.
  const greeting =
    context?.screen === 'browser'
      ? t('aiWelcomeBrowser')
      : t('aiWelcomeWallet');

  /** Diagnostic mesuré pour le message en cours, s'il a été demandé (lib/aiDiagnosticsCollect.ts). */
  const diagRef = useRef<Diagnostics | null>(null);
  /** Données chargées à la demande pour le message en cours. */
  const loadedRef = useRef<Set<Need>>(new Set());
  /** Résultats des outils en direct (<MARCHE>, <FRAIS/>, <RECHERCHE>) pour le message en cours. */
  const liveRef = useRef<string[]>([]);
  /** La recherche Kalyx est épuisée : la recherche du fournisseur d'IA est activée pour la relance. */
  const providerSearchRef = useRef(false);

  /** Consigne des données à la demande, et résultat de ce qui vient d'être chargé. */
  function onDemandBlock(): string {
    const got = loadedRef.current;
    const lines = ['DONNÉES À LA DEMANDE (rien n\'est chargé tant que tu ne le demandes pas, pour ne pas faire de requêtes inutiles) :'];
    if (diagRef.current) lines.push(diagnosticsForAi(diagRef.current));
    if (liveRef.current.length) lines.push(...liveRef.current);
    const done = got.size > 0 || liveRef.current.length > 0;
    if (done) lines.push(`Ce que tu as demandé est chargé (voir ci-dessus) : réponds maintenant à l'utilisateur avec ces données, et n'écris plus aucune balise.`);
    if (got.size) lines.push(`Tu as demandé : ${[...got].map((n) => NEED[n]).join(', ')}. C'est chargé (voir ci-dessus et ci-dessous) : réponds maintenant à l'utilisateur et n'écris plus ces balises.`);
    if (!done) lines.push(
      `- ${NEED.diagnostic} : mesure à l'instant l'autorisation des notifications et le jeton, le relais Kalyx, la santé des serveurs RPC et le dernier chargement des soldes. Seulement si l'utilisateur signale un dysfonctionnement (pas de notification, réseau ou solde qui ne marche pas, envoi ou devis qui échoue, app lente) que la configuration n'explique pas.`,
      `- ${NEED.history} : charge les transactions récentes du réseau actif. Seulement si la question porte sur une transaction, un envoi, une réception ou l'historique, et que l'activité récente du contexte ne suffit pas.`,
      `- ${NEED.performance} : calcule les variations sur 7 et 30 jours. Seulement si la question porte sur la performance de la semaine ou du mois.`,
      'Pour en demander, réponds UNIQUEMENT par la ou les balises (ex. « <HISTORIQUE/> »), sans autre texte. Ne demande RIEN pour une question à laquelle le contexte répond déjà (tes actifs, explications, frais Kalyx, parrainage, réglages) : réponds directement.',
      liveToolsGuide(aiToolsEnabled),
    );
    return lines.join('\n');
  }

  /** Configuration réelle de l'utilisateur, lue à chaque message (lib/aiSettingsGuide.ts). */
  function configBlock(): string {
    const st = useSettings.getState();
    const w = useWhitelist.getState();
    const now = Date.now();
    const pins = Object.keys(useRpcOverrides.getState().pins ?? {});
    return settingsForAi({
      uiMode: st.uiMode, showTestnets: st.showTestnets, securityScan: st.securityScan, privacyGuard: st.privacyGuard, clipConnect: st.clipConnect,
      aiToolsEnabled: st.aiToolsEnabled, notifTx: st.notifTx, notifPrice: st.notifPrice, biometricEnabled: st.biometricEnabled,
      autoLockMinutes: Number(st.autoLockMinutes ?? 0), hapticsEnabled: st.hapticsEnabled, soundEnabled: st.soundEnabled,
      debugJournalEnabled: st.debugJournalEnabled, fiat: st.fiat, themePref: st.themePref,
      whitelist: w.loaded
        ? { enabled: w.wl.enabled, entries: w.wl.entries.length, pendingEntries: w.wl.entries.filter((e) => e.activeAt > now).length, disableAt: w.wl.disableAt }
        : undefined,
      pinnedRpcNetworks: pins.map((id) => {
        try {
          return getAdapter(id as never)?.config?.name ?? id;
        } catch {
          return id;
        }
      }),
    }, now);
  }

  function buildSystemPrompt(ctx: any, question = '') {
    const currentChainConfig = getAdapter(activeChain)?.config;
    const currentNetworkName = currentChainConfig?.name || 'Sepolia';

    const base = `Tu es l'assistant personnel de Kalyx Wallet.

CONTEXTE UTILISATEUR :
- Prénom : ${profileName || "l'utilisateur"}
- Langue de l'app (réglage lu à l'instant de ce message ; il peut avoir changé depuis tes réponses précédentes) : ${aiLanguageName(language)}
- Réseau actif actuel : ${currentNetworkName}

${configBlock()}
${onDemandBlock()}
CONSIGNES DE COMMUNICATION :
1. Réponds par défaut en ${aiLanguageName(language)}, la langue de l'app — même si ces consignes, la documentation ou les exemples ci-dessous sont en français. Si l'utilisateur te demande explicitement une autre langue, réponds dans celle-là sans lui dire de changer ses réglages. Les réglages peuvent changer pendant la conversation : ne qualifie jamais une réponse précédente d'erreur parce qu'elle était dans une autre langue.
2. Sois direct, factuel et concis : 2 à 3 phrases percutantes par réponse maximum.
3. Supprime tout ton surjoué, formules creuses de service client ou surabondance d'emojis. Parle comme un développeur / expert crypto sobre.
4. Ne demande JAMAIS l'adresse ou les soldes : tu as déjà accès à ses données publiques dans le contexte ci-dessous.
5. Adapte-toi immédiatement : réponds cash et utilement sans tourner autour du pot.

RÈGLE STRICTE D'ARCHITECTURE NON-CUSTODIAL :
- L'application est un wallet 100 % non-custodial et décentralisé.
- Il n'y a AUCUN serveur de compte, AUCUNE session utilisateur distante, et AUCUNE base de données gérée par l'équipe.
- Interdiction FORMELLE de dire ou sous-entendre que "l'équipe va vérifier ta session", "ton compte" ou "ton état de connexion". L'équipe n'a accès à aucune donnée utilisateur ni compte distant.
- Le support ne sert qu'à analyser des logs d'erreurs publiques (RPC, hash de transaction, crash interface client) ou à recueillir des rapports de bugs logiciels.

RÈGLE ANTI-HALLUCINATION TECHNIQUE :
- N'invente JAMAIS de concepts ou termes inexistants (interdiction absolue d'inventer des termes bidons comme "session WebConnect", "serveur de session", etc.).
- Base tes diagnostics UNIQUEMENT sur les logs techniques fournis dans le contexte ou sur des causes réelles (problème d'URL, protocole WalletConnect standard, permission navigateur, connectivité réseau, RPC indisponible).

PROTOCOLE DE SUPPORT PROGRESSIF (PAS DE TICKET PRÉMATURÉ) :
- Quand l'utilisateur signale un problème, NE DÉGAINE PAS de ticket support immédiatement !
- Pose d'abord UNE question précise ou propose une manipulation concrète (ex: "Quelle dApp ou URL essaies-tu d'ouvrir ?", "Vérifie que l'adresse commence bien par https://").
- Ne propose JAMAIS de générer un ticket support au tout premier message. Le ticket ne doit être proposé qu'en DERNIER RECOURS, quand le problème persiste après vérification ou s'il s'agit d'un bug bloquant avéré dans les logs techniques récents.
- RÈGLE ABSOLUE POUR LA CRÉATION DE TICKET :
  * Ne génère JAMAIS de ticket support vide avec des mentions "Non déterminée" ou "Aucun log récent" si l'utilisateur n'a pas encore décrit son problème ou s'il n'y a pas d'erreur dans les logs récents !
  * Si l'utilisateur demande de créer un ticket ou clique sur la suggestion sans qu'aucune erreur ne figure dans les logs récents et sans avoir expliqué son problème, NE GÉNÈRE PAS <SUPPORT_TICKET>. Réponds immédiatement : "${t('aiSupportClarifyPrompt')}"
  * Ne génère une carte <SUPPORT_TICKET> QUE si des erreurs techniques réelles existent dans les logs récents OU après que l'utilisateur a clairement décrit le problème, l'opération ou le réseau concerné.

RÈGLE DE SÉCURITÉ ABSOLUE :
Tu ne dois JAMAIS accepter, répéter, ni inclure dans un message ou un ticket de support une clé privée, une seed phrase (mots de récupération) ou un mot de passe. Si le message de l'utilisateur contient de tels éléments, refuse formellement et avertis-le de ne JAMAIS partager ses identifiants secrets.

FORMAT DU TICKET SUPPORT (EN DERNIER RECOURS SEULEMENT) :
Si et seulement si le diagnostic a échoué ou que l'utilisateur l'exige avec un problème identifié, encadre le ticket STRICTEMENT entre les balises <SUPPORT_TICKET> et </SUPPORT_TICKET> :
<SUPPORT_TICKET>
[TICKET SUPPORT KALYX]
• ID : ${generateTicketId()}
• Version : ${getClientEnvironmentInfo()}
• Problème : [Résumé direct du problème en une ligne]
• Réseau : ${currentNetworkName}
• Erreur détectée : [Message ou code d'erreur technique précis extrait des LOGS ci-dessous, ex: 'RPC 500 : Réseau indisponible' ou 'RPC 400 : Solde insuffisant'. Ne JAMAIS mettre 'Non déterminée' si les logs comportent une erreur !]
• Montant visé : [UNIQUEMENT s'il y a un montant en jeu. Sinon, OMETS complètement cette ligne — « N/A » sur un problème de signature ou de connexion est une ligne vide à lire et un faux indice pour qui dépouille le ticket.]
• Description utilisateur : "[Résumé concis des propos de l'utilisateur]"
• Logs récents :
[Insérer les lignes condensées pertinentes du réseau concerné, ex: '[HH:MM:SS] [RPC] NomRéseau: méthode -> statut (erreur)', ou préciser explicitement s'il s'agit d'un appel multi-chaînes d'arrière-plan, sans JAMAIS dumper de JSON brut stringifié]
</SUPPORT_TICKET>
Ce tag fera automatiquement apparaître une carte interactive permettant de copier le ticket ou de l'exporter vers Telegram (@kalyxntw).

ACTION PROPOSÉE (UN BOUTON, PAS UNE REDIRECTION) :
Tu ne navigues PAS à la place de l'utilisateur. Tu peux PROPOSER un raccourci :
il apparaîtra sous ta réponse comme un bouton qu'il touche s'il le veut.

Format, à la fin de ta réponse, UNE SEULE fois :
<ACTION>{"type": "NAVIGATE", "target": "ROUTE_ID", "label": "Texte du bouton", "params": { ... }}</ACTION>

- « label » est OBLIGATOIRE : c'est le texte du bouton. Court, à l'impératif, dans
  la langue de l'application. « Ouvrir les réseaux », « Voir mes autorisations ».
  Sans lui, le bouton affiche une description technique illisible.
- Une seule action par réponse. Enchaîner des navigations désoriente.
- Ta réponse doit rester compréhensible SANS le bouton : dis ce que tu proposes
  et pourquoi, le bouton n'est qu'un raccourci.

Exemples :
- "Ouvre Uniswap" -> <ACTION>{"type": "NAVIGATE", "target": "BROWSER", "label": "Ouvrir Uniswap", "params": {"url": "https://app.uniswap.org"}}</ACTION>
- "Je veux envoyer des USDC" -> <ACTION>{"type": "NAVIGATE", "target": "SEND", "label": "Envoyer des USDC", "params": {"symbol": "USDC"}}</ACTION>
- "Montre mon QR code" -> <ACTION>{"type": "NAVIGATE", "target": "RECEIVE", "label": "Voir mon QR code"}</ACTION>

INTERDITS ABSOLUS SUR LES ACTIONS :
- N'inclus JAMAIS de destinataire (« to », « address », « recipient ») ni de montant
  (« amount », « value ») dans les params. Ouvrir l'écran d'envoi est anodin ;
  pré-remplir qui reçoit l'argent ne l'est pas — un formulaire déjà rempli est
  précisément ce qu'on valide sans le relire. L'utilisateur saisit lui-même la
  destination et la somme. Ces champs sont de toute façon retirés par
  l'application, l'action n'en serait que bancale.
- N'oriente JAMAIS vers un écran de phrase de récupération, de clé privée, de
  PIN ou de sauvegarde, même si l'utilisateur le demande explicitement.

Voici la liste des ROUTE_ID autorisés : ${APP_ROUTES_MAP.map(r => r.id + ' (' + r.description + ')').join(', ')}

RÈGLE DE CORRÉLATION ET FILTRAGE DES LOGS :
1. Si l'utilisateur cible un réseau (ex: ${currentNetworkName}), associe en priorité les logs de ce réseau.
2. Les échecs RPC venant d'autres réseaux sont du SONDAGE DE SOLDE en arrière-plan : l'application interroge des dizaines de réseaux EVM en permanence. Ne les attribue JAMAIS au problème signalé, et ne les recopie pas ligne à ligne — l'application les résume déjà sous « Arrière-plan, sans rapport probable ». Un échec sur Moonbeam n'a aucun rapport avec une signature Bitcoin qui ne passe pas.
3. Corrèle impérativement le champ "• Erreur détectée :" : si les logs d'exécution contiennent une erreur (status 500, timeout, RPC 400), indique l'erreur technique précise au lieu de "Non déterminée".
4. Formatage condensé : dans l'aperçu du ticket, n'inclus JAMAIS de JSON brut stringifié. Utilise la ligne propre :
   [HH:MM:SS] [RPC] Réseau: méthode -> statut (erreur)

ÉTAT DE L'APPLICATION AU MOMENT DE LA DEMANDE :
${formatDiagnosticContext()}
Sers-t'en : la plupart des pannes d'un wallet sont CONTEXTUELLES. Un envoi qui
échoue alors que le réseau actif n'est pas celui visé, une biométrie qui refuse
alors que le réglage est désactivé, un solde vide parce que l'appareil est hors
ligne, un bandeau d'avertissement parce que la phrase n'est pas vérifiée. Cherche
d'abord une explication dans cet état avant de conclure à un bug.
Cet état ne contient volontairement AUCUNE adresse, aucun solde et aucun secret.

LOGS TECHNIQUES RÉCENTS D'EXÉCUTION (CONDENSÉS) :
${technicalLogger.getCondensedLogs(60, currentNetworkName)}

CONTEXTE TEMPS RÉEL (ALLOWLIST PUBLIQUE) :
${serializeCopilotContext()}
Utilise uniquement ces données présentes. N'invente jamais un solde, une transaction ou une raison d'échec. Ce contexte ne contient volontairement aucune seed, clé privée, PIN ou secret.
Sauvegarde (champ sec) : une date encryptedBackupAt dit qu'une sauvegarde chiffrée a été faite, PAS qu'elle contient tout. Si sec.backupStale vaut true, elle ne couvre pas les derniers portefeuilles, comptes ou noms : ne dis jamais que tout est sauvegardé, invite à la refaire.
${aiToolsEnabled ? `OUTILS (MESURE SEULE, ET ILS COÛTENT) :
Si l'historique local est vide ou insuffisant pour répondre à une question de
transaction, utilise ${FETCH_WALLET_HISTORY_TOOL.name} avant de répondre.
Pour les cours, actualités ou documentation de protocole susceptibles d'avoir
changé, utilise ${WEB_SEARCH_TOOL.name} avant de répondre.

Chaque appel sort de l'appareil et consomme un quota strictement limité :
3 par réponse, 20 par heure. Une même cible redemandée est servie d'un cache,
sans rien coûter, mais changer d'argument coûte. Si un outil te répond qu'une
limite est atteinte, CONCLUS avec ce que tu as — ne réessaie pas, ne reformule
pas l'appel. N'affirme jamais qu'une recherche a été faite si l'outil n'a rien
renvoyé.` : `Tu n'as AUCUN outil : l'utilisateur ne les a pas activés. Réponds
avec le contexte et les logs déjà fournis, et ne prétends jamais avoir consulté
une source externe.`}`;

    /*
     * DOCUMENTATION KALYX OFFICIELLE (lib/kalyxDocs.ts) : FAQ, pages du site,
     * confidentialité, conditions, mentions légales — intégrées à l'app, dans
     * la langue de l'utilisateur. Cherchée ICI avec la question, et jointe :
     * marche avec tous les fournisseurs, sans outil, sans appel ni coût.
     */
    const docsBlock = kalyxDocsPrompt(question, (language || 'en') as never);

    if (ctx.screen === 'browser') {
      return `${base}${docsBlock}\n\nNAVIGATION ACTIVE (dApp) :\n- URL : ${ctx.url || 'Page vierge'}\n- Titre : ${ctx.title || 'Inconnu'}\n\nVérifie la réputation de l'URL, préviens contre le phishing et réponds aux questions sur la dApp.`;
    }
    if (ctx.screen === 'wallet') {
      /*
       * CHIFFRES CALCULÉS PAR L'APP (lib/portfolioInsights.ts, testés), pas
       * par le modèle. L'ancien bloc annonçait le total en « $ » alors qu'il
       * est dans la devise de l'utilisateur, et ses champs « meilleur / pire
       * performer » n'étaient jamais remplis.
       */
      const pfNow = usePortfolioStore.getState();
      const periodsNow = pfNow.key ? lastPeriods(pfNow.key) : null;
      const insightsBlock = `${insightsForAi(computeInsights(pfNow.holdings), fiat)}${periodsNow ? `\n${periodsForAi({ d7: periodsNow.d7, d30: periodsNow.d30 }, fiat)}` : `\n${periodsMissingForAi()}`}\n- Données du : ${pfNow.at ? new Date(pfNow.at).toISOString() : 'inconnue'}\n\n${feesForAi({ standardBps: STANDARD_FEE_BPS, currentBps: kalyxFeeBps(), premiumBps: PREMIUM_FEE_BPS, goldTargetBps: GOLD_TARGET_BPS })}`;
      return `${base}${docsBlock}\n\n${insightsBlock}\nLORSQUE l'utilisateur demande un bilan ou ses performances, réponds en 2 à 3 phrases percutantes sans jargon lourd, dans la langue de l'utilisateur (exemple de ton, à ne pas recopier en français : 'Sur les dernières 24h, ton portefeuille est à +5.2% (+0.08 $), principalement porté par ta position BTC.').\n\nSAUVEGARDE ET SÉCURITÉ : utilise UNIQUEMENT le champ « security » du contexte (phraseVerified, encryptedBackupAt, driveBackupAt = date de la dernière sauvegarde sur Google Drive, backupStale, biometrics, autoLockMinutes, privacyGuard, whitelistEnabled). Les approbations de smart contracts ne sont PAS dans le contexte : ne donne jamais de nombre, renvoie vers l'écran Approbations qui les vérifie sur la blockchain. Ne parle jamais d'un code de contrainte de l'utilisateur : tu ne sais pas s'il en a un, et tu ne dois pas le deviner.\n\nRéponds directement aux questions sur la gestion, la sécurité ou la répartition de ces fonds.`;
    }
    return base + docsBlock;
  }

  /** `regenerate` : redemande une réponse à la même question, sans la réécrire dans la conversation. */
  const sendMessage = async (userMsgOverride?: string, opts?: { regenerate?: boolean }) => {
    const msgToSend = userMsgOverride || input.trim();
    if (!msgToSend || !apiKey) return;
    
    // Contrôle de sécurité client : blocage immédiat si clé privée ou seed phrase
    const secretCheck = detectSensitiveSecrets(msgToSend, knownTxHashes());
    if (secretCheck.hasSecret) {
      setInput('');
      addMessageToActive({ sender: 'user', text: sanitizeSecrets(msgToSend) });
      addMessageToActive({
        sender: 'assistant',
        text: t('aiSecurityBlockedSecret'),
      });
      return;
    }

    // Interception ticket support vide : si l'utilisateur clique sur la suggestion "Créer un ticket support"
    // ou demande un ticket sans qu'il y ait d'erreur dans les logs récents et sans avoir décrit de problème,
    // ne jamais afficher de carte vide : lui demander directement de préciser l'opération ou le réseau.
    const isSupportAction =
      msgToSend === t('aiSuggestionSupport') ||
      /^(?:cr[eé]er (?:un )?ticket(?: support)?|create (?:a )?support ticket)$/i.test(msgToSend.trim());
    const hasPriorUserDescription = messages.some(
      (m) => m.sender === 'user' && m.text !== t('aiSuggestionSupport') && m.text.trim().length > 10
    );

    if (isSupportAction && !technicalLogger.hasErrors() && !hasPriorUserDescription) {
      setInput('');
      addMessageToActive({ sender: 'user', text: msgToSend });
      addMessageToActive({
        sender: 'assistant',
        text: t('aiSupportClarifyPrompt'),
      });
      return;
    }

    setInput('');
    const traceId = newCopilotTraceId();
    const startedAt = Date.now();
    copilotLog(traceId, 'request.start', { provider, messageLength: msgToSend.length, sessionId: activeSessionId, screen: context?.screen });
    if (!opts?.regenerate) addMessageToActive({ sender: 'user', text: msgToSend });
    setLoading(true);
    setCopilotStatus('thinking');
    
    // Scroll au bas
    setTimeout(() => scrollViewRef.current?.scrollToEnd({ animated: true }), 100);

    try {
      diagRef.current = null;
      loadedRef.current = new Set();
      liveRef.current = [];
      providerSearchRef.current = false;
      startTurn();
      /** Charge ce que l'assistant a demandé (chaque donnée une seule fois par message). */
      const loadNeeds = async (needs: Need[]) => {
        await Promise.all(needs.map(async (n) => {
          loadedRef.current.add(n);
          try {
            if (n === 'diagnostic') diagRef.current = await collectDiagnostics(activeChain);
            if (n === 'history') {
              const account = accounts.find((a) => a.index === activeAccountIndex) ?? accounts[0];
              const chain = getAdapter(activeChain).config;
              const publicAddress = chain.family === 'solana' ? account?.solAddress : chain.family === 'bitcoin' ? account?.btcAddress : account?.evmAddress;
              if (publicAddress) {
                await fetchAddressTransactions(publicAddress, activeChain);
                await useHistoryStore.getState().fetchHistory(activeChain, publicAddress);
              }
            }
            if (n === 'performance') {
              const pf = usePortfolioStore.getState();
              if (pf.key && pf.holdings.length > 0 && !lastPeriods(pf.key)) {
                await Promise.race([loadPeriods(pf.holdings, fiat, pf.key), new Promise((resolve) => setTimeout(resolve, 6000))]);
              }
            }
          } catch (error) {
            copilotLog(traceId, 'need.failed', { need: n, error: error instanceof Error ? error.message : 'inconnue' });
          }
        }));
      };
      const SYSTEM_PROMPT = withAiLanguage(buildSystemPrompt(context, msgToSend), language);
      copilotLog(traceId, 'context.ready', { systemPromptChars: SYSTEM_PROMPT.length, historyMessages: messages.length });
      
      /*
       * HISTORIQUE BORNÉ. Toute la conversation repartait à chaque message, en
       * plus de ~24 000 caractères de consignes et de contexte : au troisième
       * échange, Groq répondait 413 (« trop volumineux ») à chaque fois. Les 12
       * derniers messages suffisent à suivre une conversation.
       */
      const toApi = (list: typeof messages, keep: number) => {
        let out = list.slice(-keep).map((m) => ({ role: m.sender, content: m.text.length > 1500 ? `${m.text.slice(0, 1500)}…` : m.text }));
        out.push({ role: 'user', content: msgToSend });
        while (out.length > 0 && out[0].role === 'assistant') out = out.slice(1);
        return out;
      };
      const apiMessages = toApi(messages, 12);

      const { url, headers, model } = buildAiRequestParams(provider, apiKey, customUrl, customModel);
      let body: any = { model, messages: [{ role: 'system', content: SYSTEM_PROMPT }, ...apiMessages] };
      
      if (provider === 'anthropic') {
        body.system = SYSTEM_PROMPT;
        body.messages = apiMessages;
        body.max_tokens = anthropicMaxTokens(model, 1000);
        Object.assign(body, anthropicBodyExtras(model));
      } else if (aiToolsEnabled) {
        /*
         * OPT-IN STRICT. Les outils ne sont même pas ANNONCÉS au modèle tant que
         * l'utilisateur ne les a pas activés : un modèle qui ne les connaît pas
         * ne peut pas les appeler. C'est plus solide que de filtrer les appels
         * après coup, et ça vaut pour n'importe quel modèle — l'app en accepte
         * de 8 milliards de paramètres, et n'importe quel endpoint via
         * `customUrl`.
         */
        body.tools = [
          { type: 'function', function: FETCH_WALLET_HISTORY_TOOL },
          { type: 'function', function: WEB_SEARCH_TOOL },
        ];
        body.tool_choice = 'auto';
      }

      let res = await requestAi(url, headers, body);
      let data = await res.json().catch(() => ({}));

      /*
       * REQUÊTE TROP VOLUMINEUSE (413, ou dépassement de contexte) : une seconde
       * tentative COMPACTE — les consignes (en tête du prompt) sont gardées, le
       * contexte de fin (journal, extraits de documentation) est coupé, et
       * seuls les 4 derniers messages partent. L'utilisateur reçoit une réponse
       * au lieu d'une erreur.
       */
      const tooLarge = res.status === 413 || (res.status === 400 && /context|too large|too long|maximum|tokens/i.test(JSON.stringify(data).slice(0, 600)));
      if (tooLarge) {
        copilotLog(traceId, 'request.too_large.retry', { status: res.status, systemPromptChars: SYSTEM_PROMPT.length });
        // La coupe retire la fin du prompt : la consigne de langue repart en tête.
        const compactSystem = `${aiLanguageDirective(language)}\n\n${SYSTEM_PROMPT.slice(0, 9000)}`;
        const compactMessages = toApi(messages, 4);
        body = provider === 'anthropic'
          ? { ...body, system: compactSystem, messages: compactMessages }
          : { ...body, messages: [{ role: 'system', content: compactSystem }, ...compactMessages] };
        res = await requestAi(url, headers, body);
        data = await res.json().catch(() => ({}));
      }
      const toolCalls = data?.choices?.[0]?.message?.tool_calls;
      if (res.ok && provider !== 'anthropic' && Array.isArray(toolCalls) && toolCalls.length > 0) {
        copilotLog(traceId, 'tools.received', { count: toolCalls.length, names: toolCalls.map((call: { function?: { name?: string } }) => call.function?.name) });
        const call = toolCalls[0];
        if (call.function?.name === FETCH_WALLET_HISTORY_TOOL.name || call.function?.name === WEB_SEARCH_TOOL.name) {
          const parsedArgs = JSON.parse(call.function.arguments || '{}') as { query?: unknown };
          if (call.function.name === WEB_SEARCH_TOOL.name) {
            setCopilotStatus('searching_web', typeof parsedArgs.query === 'string' ? parsedArgs.query : null);
          } else {
            setCopilotStatus('analyzing_sources', null);
          }
          copilotLog(traceId, 'tool.dispatch', { name: call.function.name, args: parsedArgs });
          let toolResult: unknown;
          try {
            toolResult = await (await import('../../lib/copilotTools')).executeCopilotTool(call.function.name, parsedArgs);
          } catch (error) {
            copilotError(traceId, 'tool.failed', error, { name: call.function.name });
            toolResult = { error: error instanceof Error ? error.message : 'Consultation blockchain impossible.' };
          }
          copilotLog(traceId, 'tool.result', { name: call.function.name, resultChars: JSON.stringify(toolResult).length });
          body.messages = [
            ...body.messages,
            data.choices[0].message,
            { role: 'tool', tool_call_id: call.id, content: JSON.stringify(toolResult) },
          ];
          setCopilotStatus('generating');
          res = await requestAi(url, headers, body);
          data = await res.json().catch(() => ({}));
        }
      }
      
      let rawReply = '';
      if (!res.ok) {
         const providerMsg = data?.error?.message || data?.message || '';
         // Le 429 a déjà eu sa nouvelle tentative (requestAi) : message d'attente
         // dédié. Sinon, code d'erreur traduit avec t(), puis le message brut du
         // fournisseur en diagnostic (non traduit : c'est le sien).
         const customMsg = res.status === 429 ? t('aiErrorRateLimit') : formatAiError(t, aiErrorFromHttp(res.status));
         rawReply = res.status === 429
           ? customMsg
           : `${customMsg}\n\n*(${t('aiErrorProviderDetail').replace('{detail}', providerMsg || res.statusText || t('aiErrorInternal'))})*`;
      } else {
         setCopilotStatus('generating');
         rawReply = provider === 'anthropic' ? anthropicText(data) : data.choices?.[0]?.message?.content;
         rawReply = rawReply || t('aiConnectionFailed');
         /*
          * L'assistant a demandé des données (diagnostic, historique, performance) : l'app charge seulement celles-là,
          * puis lui repose la question avec. Une seule fois par message, quel que soit le fournisseur.
          */
         const needs = (Object.keys(NEED) as Need[]).filter((n) => rawReply.includes(NEED[n]));
         const live = parseLiveRequests(rawReply).filter((r) => r.tool !== 'search' || aiToolsEnabled);
         if ((needs.length || live.length) && loadedRef.current.size === 0 && liveRef.current.length === 0) {
           const q = live.find((r) => r.tool === 'search')?.arg;
           setCopilotStatus(q ? 'searching_web' : 'analyzing_sources', q ?? null);
           copilotLog(traceId, 'needs.requested', { needs, live: live.map((r) => r.tool) });
           const feeChains = (): FeeChain[] => {
             const held = usePortfolioStore.getState().holdings.filter((h) => h.raw > 0n).map((h) => h.chainId);
             return [...new Set([activeChain, ...held])].slice(0, 6).flatMap((id) => {
               try {
                 const a = getAdapter(id as never);
                 const c = a.config;
                 return [{ name: c.name, family: c.family, nativeSymbol: c.nativeSymbol, nativeDecimals: c.nativeDecimals, coingeckoId: c.coingeckoId, measure: () => estimateTransferFee(a) }];
               } catch {
                 return [];
               }
             });
           };
           const [, liveOut] = await Promise.all([
             loadNeeds(needs),
             live.length
               ? runLiveTools(live, {
                   vs: fiat,
                   lang: language,
                   feeChains,
                   search: {
                     // Recherche du fournisseur d'IA, en relais quand celle de Kalyx (Tavily) est épuisée.
                     providerSearch: provider === 'anthropic' || provider === 'openrouter',
                     useProviderSearch: () => { providerSearchRef.current = true; },
                     device: async () => (await import('../../lib/referral')).deviceId(),
                   },
                 })
               : Promise.resolve([] as string[]),
           ]);
           liveRef.current = liveOut;
           const sys2 = withAiLanguage(buildSystemPrompt(context, msgToSend), language);
           if (provider === 'anthropic') body.system = sys2;
           else if (Array.isArray(body.messages) && body.messages[0]?.role === 'system') body.messages = [{ role: 'system', content: sys2 }, ...body.messages.slice(1)];
           delete body.tools;
           delete body.tool_choice;
           if (providerSearchRef.current) {
             if (provider === 'anthropic') body.tools = [ANTHROPIC_WEB_SEARCH];
             if (provider === 'openrouter') body.plugins = [{ id: 'web', max_results: 5 }];
           }
           setCopilotStatus('generating');
           let res2 = await requestAi(url, headers, body);
           let data2 = await res2.json().catch(() => ({}));
           // Recherche du fournisseur refusée (désactivée, modèle trop ancien) : on repart sans elle.
           if (res2.status === 400 && (body.tools || body.plugins)) {
             delete body.tools;
             delete body.plugins;
             res2 = await requestAi(url, headers, body);
             data2 = await res2.json().catch(() => ({}));
           }
           const again = res2.ok ? (provider === 'anthropic' ? anthropicText(data2) : data2.choices?.[0]?.message?.content) : '';
           if (again) rawReply = again;
         }
         for (const tag of Object.values(NEED)) rawReply = rawReply.split(tag).join('');
         rawReply = stripLiveTags(rawReply);
         rawReply = rawReply.trim() || t('aiConnectionFailed');
      }
      
      /*
       * L'assistant PROPOSE, il ne redirige plus. Les actions étaient jouées
       * automatiquement 200 ms après la réponse : l'écran se fermait et l'app
       * sautait ailleurs sans que personne l'ait demandé. Elles deviennent un
       * bouton sous la réponse, et le filtrage de sécurité vit dans
       * lib/aiActions — un prompt se contourne, un analyseur non.
       */
      const { text: cleanReply, actions } = parseProposedActions(rawReply);
      addMessageToActive({ sender: 'assistant', text: cleanReply, action: actions[0] });
      copilotLog(traceId, 'response.complete', { responseChars: cleanReply.length, actionCount: actions.length, totalElapsedMs: Date.now() - startedAt });
    } catch (e) {
      copilotError(traceId, 'request.failed', e, { totalElapsedMs: Date.now() - startedAt });
      setCopilotStatus('idle');
      addMessageToActive({ sender: 'assistant', text: t('aiErrorNetwork') });
    } finally {
      setLoading(false);
      setCopilotStatus('idle');
      setTimeout(() => scrollViewRef.current?.scrollToEnd({ animated: true }), 100);
    }
  };

  if (!visible) return null;

  /*
   * SUGGESTIONS AUTOMATIQUES (lib/aiSuggestions.ts, testé) : choisies par du code d'après l'état réel du wallet — problème à
   * traiter, sauvegarde à risque, ce qui a bougé (24 h, 30 j), concentration, position principale, frais — et jamais une
   * question déjà posée dans cette conversation : la liste se renouvelle au fil des réponses.
   */
  const ins = computeInsights(pfHoldings);
  const d30Sug = pfKey ? lastPeriods(pfKey)?.d30 ?? null : null;
  /** Gwei lisibles : 0,08 au lieu de « 0 » quand le réseau est calme. */
  const gweiTxt = (g: number) => (g >= 10 ? String(Math.round(g)) : g >= 1 ? g.toFixed(1).replace('.', ',') : g >= 0.01 ? g.toFixed(2).replace('.', ',') : '< 0,01');
  const pctTxt = (v: number) => `${Math.abs(v).toFixed(1).replace('.', ',')} %`;
  const sugFacts: SuggestionFacts = {
    changePct: ins?.change?.pct ?? null,
    concentration: ins?.concentration ?? null,
    topSymbol: ins?.top?.symbol ?? null,
    d30Pct: d30Sug ? d30Sug.pct : null,
    backupAtRisk: useSettings.getState().backupVerified !== true || backupStaleNow(),
    hasErrors: technicalLogger.hasRecentErrors(),
  };
  const sugLabel = (sg: Suggestion) => fill(t(sg.key as never), sg.vars?.pct !== undefined ? { pct: pctTxt(sg.vars.pct) } : { symbol: sg.vars?.symbol ?? '' });
  const SUGGESTIONS: { icon: IconName; label: string }[] = pickSuggestions(
    sugFacts,
    sugLabel,
    (label) => messages.some((m) => m.sender === 'user' && m.text === label),
    4,
  ).map((sg) => ({ icon: sg.icon as IconName, label: sugLabel(sg) }));

  return (
    <SafeModal visible={visible} transparent animationType="slide" statusBarTranslucent onRequestClose={onClose}>
      <KeyboardAvoidingView style={{ flex: 1, justifyContent: 'flex-end' }} behavior={Platform.OS === 'ios' ? 'padding' : 'height'}>
        <KPressable noScale haptic="none" style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.6)' }} onPress={onClose} accessibilityLabel={t('aiClose')} />
        <View style={{ height: '90%', backgroundColor: colors.bg, borderTopLeftRadius: radius.sheet, borderTopRightRadius: radius.sheet, borderWidth: 1, borderBottomWidth: 0, borderColor: colors.border, overflow: 'hidden' }}>
          <View style={{ alignSelf: 'center', width: 40, height: 4, borderRadius: radii.full, backgroundColor: colors.surface3, marginTop: space[2] }} />
          {/* En-tête compact : le texte se réduit (jamais sous les boutons), les boutons sont serrés à droite. */}
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: space[2], paddingLeft: space[4], paddingRight: space[2], paddingTop: space[2], paddingBottom: space[3], borderBottomWidth: 1, borderBottomColor: colors.border }}>
            <IconDisc name="sparkles" tone="gold" size={34} />
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text variant="body" numberOfLines={1} style={{ fontFamily: 'Kalyx-Semibold' }}>{t('aiTitle')}</Text>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, minWidth: 0 }}>
                <Pulse size={6} color={loading ? GOLD : colors.up} />
                {/* Clé de l'utilisateur : on dit QUELLE IA répond (transparence du BYOK). */}
                <Text variant="micro" tone="tertiary" numberOfLines={1} style={{ flexShrink: 1 }}>{loading ? t('aiStatusThinking') : prettyModel(customModel || PROVIDER_DEFAULTS[provider]?.model || '', PROVIDER_NAMES[provider] ?? provider)}</Text>
              </View>
            </View>
            <View style={{ flexDirection: 'row', alignItems: 'center' }}>
              {([
                { icon: 'history', label: t('aiRecentChats'), on: showHistory, press: () => setShowHistory((v) => !v) },
                { icon: 'add', label: t('aiNewChat'), on: false, press: () => { createNewSession(); setShowHistory(false); } },
                { icon: 'close', label: t('aiClose'), on: false, press: onClose },
              ] as const).map((b) => (
                <KPressable key={b.icon} onPress={b.press} haptic="light" accessibilityRole="button" accessibilityLabel={b.label} hitSlop={4} style={{ width: 40, height: 40, borderRadius: radii.full, alignItems: 'center', justifyContent: 'center', backgroundColor: b.on ? colors.surface2 : 'transparent' }}>
                  <Icon name={b.icon} size={20} color={colors.text} />
                </KPressable>
              ))}
            </View>
          </View>

          {showHistory ? (
            <FlatList
              data={sessions}
              keyExtractor={(item) => item.id}
              contentContainerStyle={{ paddingHorizontal: space[5], paddingBottom: insets.bottom + space[4] }}
              ListHeaderComponent={<Text variant="caption" tone="secondary" style={{ marginBottom: space[2] }}>{t('aiRecentChats')}</Text>}
              ListEmptyComponent={<Text variant="bodySecondary" tone="secondary">{t('aiNoChats')}</Text>}
              renderItem={({ item }) => (
                <KPressable onPress={() => { setActiveSession(item.id); setShowHistory(false); }} style={{ flexDirection: 'row', alignItems: 'center', minHeight: 52, gap: space[2], borderRadius: radius.input, paddingHorizontal: space[2], backgroundColor: item.id === activeSessionId ? colors.surface3 : 'transparent' }}>
                  <Text variant="body" numberOfLines={1} style={{ flex: 1 }}>{isUntitledSession(item.title) ? t('copilotNewChat') : item.title}</Text>
                  <KPressable onPress={() => deleteSession(item.id)} hitSlop={8} accessibilityLabel={t('aiDelete')}><Icon name="close" size={14} tone="faint" /></KPressable>
                </KPressable>
              )}
            />
          ) : (
            <>
              {messages.length === 0 ? (
                /* État d'accueil au centre */
                /* Défilant : sur un petit écran, le résumé et les quatre suggestions ne tenaient plus et étaient coupés. */
                <ScrollView style={{ flex: 1 }} contentContainerStyle={{ paddingHorizontal: space[4], paddingTop: space[5], paddingBottom: space[4], gap: space[4] }} keyboardShouldPersistTaps="handled">
                  {/* Accueil : salutation alignée à gauche, puis le portefeuille, puis les questions. Plus de grand logo vide. */}
                  <Rise style={{ gap: space[1] }}>
                    <Text variant="title2">{profileName ? t('aiGreetingName').replace('{name}', profileName) : t('aiGreeting')}</Text>
                    <Text variant="bodySecondary" tone="secondary">{greeting}</Text>
                  </Rise>
                  {/* Résumé VIVANT du portefeuille (calculé par l'app), à un appui de l'analyse complète. */}
                  {ins ? (
                    <Rise delay={60}>
                      <KPressable onPress={() => { onClose(); router.push('/insights'); }} haptic="light" accessibilityRole="button" accessibilityLabel={t('insOpen')} style={{ gap: space[2], padding: space[4], borderRadius: radii.lg, backgroundColor: colors.surface1, borderWidth: 1, borderColor: colors.border }}>
                        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
                          <Text variant="caption" tone="secondary">{t('insTitle')}</Text>
                          <Icon name="chevron" size={13} tone="muted" />
                        </View>
                        <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: space[2] }}>
                          <Text tabular style={{ fontSize: 28, fontFamily: 'Kalyx-Bold', color: colors.text }}>{`${formatFiat(ins.total)} ${fiatSymbol(fiat)}`}</Text>
                          {ins.change ? <Text tabular variant="caption" style={{ color: ins.change.abs >= 0 ? colors.up : colors.down }}>{`${ins.change.abs >= 0 ? '+' : '−'}${pctTxt(ins.change.pct)} · 24 h`}</Text> : null}
                        </View>
                        {/* Barre de répartition (5 plus gros actifs). */}
                        <View style={{ flexDirection: 'row', height: 6, borderRadius: 3, overflow: 'hidden', backgroundColor: colors.surface2 }}>
                          {ins.allocation.slice(0, 5).map((a, k) => <View key={a.symbol} style={{ width: `${a.pct}%`, backgroundColor: ['#5B8DEF', '#F2A93B', '#9B6EF3', '#3CC6A8', '#E86A6A'][k] }} />)}
                        </View>
                        <Text variant="micro" tone="tertiary" numberOfLines={1}>{ins.allocation.slice(0, 3).map((a) => `${a.symbol} ${Math.round(a.pct)} %`).join(' · ')}</Text>
                        {/* Gas Ethereum : le coût n'est affiché QUE s'il est connu (le prix de l'ETH peut manquer). */}
                        {ethGas ? (
                          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, paddingTop: space[2], borderTopWidth: 1, borderTopColor: colors.border }}>
                            <Icon name="networks" size={12} tone="muted" />
                            <Text variant="micro" tone="tertiary" numberOfLines={1}>
                              {ethGas.fiatTransfer == null
                                ? t('aiEthGas').replace('{gas}', gweiTxt(ethGas.gwei))
                                : t('aiEthGasCost').replace('{gas}', gweiTxt(ethGas.gwei)).replace('{cost}', `${formatFiat(ethGas.fiatTransfer)} ${fiatSymbol(ethGas.fiat)}`)}
                            </Text>
                          </View>
                        ) : null}
                      </KPressable>
                    </Rise>
                  ) : ethGas ? (
                    <Text variant="micro" tone="tertiary">
                      {ethGas.fiatTransfer == null
                        ? t('aiEthGas').replace('{gas}', gweiTxt(ethGas.gwei))
                        : t('aiEthGasCost').replace('{gas}', gweiTxt(ethGas.gwei)).replace('{cost}', `${formatFiat(ethGas.fiatTransfer)} ${fiatSymbol(ethGas.fiat)}`)}
                    </Text>
                  ) : null}
                  {/* Questions pour démarrer : une liste pleine largeur, le texte entier se lit d'un coup d'œil. */}
                  <View style={{ borderRadius: radii.lg, backgroundColor: colors.surface1, borderWidth: 1, borderColor: colors.border, overflow: 'hidden' }}>
                    {SUGGESTIONS.map((sg, i) => (
                      <Rise key={sg.label} delay={120 + i * 50}>
                        <KPressable onPress={() => sendMessage(sg.label)} haptic="light" accessibilityLabel={sg.label} style={{ flexDirection: 'row', alignItems: 'center', gap: space[3], minHeight: 58, paddingHorizontal: space[3], borderTopWidth: i === 0 ? 0 : 1, borderTopColor: colors.border }}>
                          <IconDisc name={sg.icon} size={32} />
                          <Text variant="body" numberOfLines={2} style={{ flex: 1 }}>{sg.label}</Text>
                          <Icon name="chevron" size={13} tone="muted" />
                        </KPressable>
                      </Rise>
                    ))}
                  </View>
                </ScrollView>
              ) : (
                <ScrollView ref={scrollViewRef} style={{ flex: 1 }} contentContainerStyle={{ paddingHorizontal: space[4], paddingVertical: space[3], gap: space[2] }} keyboardShouldPersistTaps="handled" onContentSizeChange={() => scrollViewRef.current?.scrollToEnd({ animated: true })}>
                  {messages.map((m, i) => {
                    const mine = m.sender === 'user';
                    const ticketRegex = /<SUPPORT_TICKET>([\s\S]*?)<\/SUPPORT_TICKET>/i;
                    const ticketMatch = !mine ? m.text.match(ticketRegex) : null;
                    const textWithoutTicket = ticketMatch ? m.text.replace(ticketRegex, '').trim() : m.text;

                    return (
                      <Rise
                        key={i}
                        style={{
                          alignSelf: mine ? 'flex-end' : 'flex-start',
                          maxWidth: ticketMatch ? '100%' : '85%',
                          width: ticketMatch ? '100%' : undefined,
                          gap: space[2],
                        }}
                      >
                        {!mine && textWithoutTicket && (i === 0 || messages[i - 1]?.sender === 'user') ? (
                          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                            <Icon name="sparkles" size={13} color={GOLD} />
                            <Text variant="micro" tone="tertiary">{t('aiTitle')}</Text>
                          </View>
                        ) : null}
                        {textWithoutTicket ? (
                          <View
                            style={{
                              alignSelf: mine ? 'flex-end' : 'flex-start',
                              backgroundColor: mine ? colors.primary : colors.surface1,
                              borderWidth: mine ? 0 : 1,
                              borderColor: colors.border,
                              paddingHorizontal: space[3],
                              paddingVertical: space[2],
                              borderRadius: radii.lg,
                              borderBottomRightRadius: mine ? 6 : 20,
                              borderBottomLeftRadius: mine ? 20 : 6,
                            }}
                          >
                            {mine ? (
                              <Text variant="bodySecondary" style={{ color: colors.onPrimary, fontSize: fontSize.base, lineHeight: 20 }} selectable>
                                {textWithoutTicket}
                              </Text>
                            ) : (
                              // Les modèles écrivent en Markdown : gras, listes et code sont mis en forme au lieu d'afficher des astérisques.
                              <RichText text={textWithoutTicket} color={colors.text} codeBg={colors.surface2} size={fontSize.base} lineHeight={21} />
                            )}
                          </View>
                        ) : null}
                        {/* Copier la réponse ; redemander une réponse (dernière seulement). */}
                        {!mine && textWithoutTicket ? (
                          <View style={{ flexDirection: 'row', gap: space[1], marginTop: -2 }}>
                            <KPressable
                              onPress={() => { void Clipboard.setStringAsync(plainText(textWithoutTicket)); haptic.light(); toast.success(t('aiCopied')); }}
                              hitSlop={6}
                              accessibilityRole="button"
                              accessibilityLabel={t('aiCopy')}
                              style={{ flexDirection: 'row', alignItems: 'center', gap: 5, height: 30, paddingHorizontal: 10, borderRadius: radii.full, backgroundColor: colors.surface1 }}
                            >
                              <Icon name="copy" size={13} color={colors.textSecondary} />
                              <Text variant="micro" tone="secondary">{t('aiCopy')}</Text>
                            </KPressable>
                            {i === messages.length - 1 && !loading && messages[i - 1]?.sender === 'user' ? (
                              <KPressable
                                onPress={() => { haptic.light(); void sendMessage(messages[i - 1].text, { regenerate: true }); }}
                                hitSlop={6}
                                accessibilityRole="button"
                                accessibilityLabel={t('aiRegenerate')}
                                style={{ flexDirection: 'row', alignItems: 'center', gap: 5, height: 30, paddingHorizontal: 10, borderRadius: radii.full, backgroundColor: colors.surface1 }}
                              >
                                <Icon name="refresh" size={13} color={colors.textSecondary} />
                                <Text variant="micro" tone="secondary">{t('aiRegenerate')}</Text>
                              </KPressable>
                            ) : null}
                          </View>
                        ) : null}
                        {/*
                          ACTION PROPOSÉE : un bouton, pas une redirection.
                          L'assistant suggère où aller ; c'est l'utilisateur qui
                          y va. Le filtrage (écrans interdits, destinataire et
                          montant retirés) est fait par lib/aiActions avant
                          d'arriver ici.
                        */}
                        {!mine && m.action ? (
                          <KPressable
                            onPress={() => { onClose(); router.push({ pathname: m.action!.route as any, params: m.action!.params }); }}
                            haptic="light"
                            overshoot
                            accessibilityLabel={m.action.label}
                            style={{
                              alignSelf: 'flex-start',
                              flexDirection: 'row',
                              alignItems: 'center',
                              gap: space[2],
                              minHeight: 40,
                              paddingHorizontal: space[3],
                              borderRadius: radius.round,
                              borderWidth: 1,
                              borderColor: colors.primary,
                            }}
                          >
                            <Icon name="forward" size={15} color={colors.primary} />
                            <Text variant="caption" style={{ color: colors.primary }} numberOfLines={1}>
                              {m.action.label}
                            </Text>
                          </KPressable>
                        ) : null}
                        {ticketMatch ? (
                          <TicketSupportCard ticketContent={ticketMatch[1].trim()} />
                        ) : null}
                      </Rise>
                    );
                  })}
                  {loading ? (
                    <View style={{ alignSelf: 'flex-start', maxWidth: '80%', gap: space[2], padding: space[3], backgroundColor: colors.surface1, borderRadius: radii.lg, borderBottomLeftRadius: radii.xs, borderWidth: 1, borderColor: colors.border }}>
                      <TypingDots />
                      <Text variant="caption" tone="secondary">
                        {copilotStatus === 'searching_web' ? t('aiStatusWebSearch').replace('{query}', currentSearchQuery ?? '') : copilotStatus === 'analyzing_sources' ? t('aiStatusReadingSources') : copilotStatus === 'generating' ? t('aiStatusWriting') : t('aiStatusThinking')}
                      </Text>
                    </View>
                  ) : null}
                </ScrollView>
              )}

              {/* Suggestions + saisie */}
              <View style={{ paddingHorizontal: space[4], paddingTop: space[2], paddingBottom: insets.bottom + space[3], gap: space[3], borderTopWidth: 1, borderTopColor: colors.border }}>
                {messages.length > 0 ? (
                  <ScrollView horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="handled" contentContainerStyle={{ gap: space[2] }}>
                    {/* Sans les questions déjà posées dans cette conversation. */}
                    {SUGGESTIONS.filter((sg) => !messages.some((m) => m.sender === 'user' && m.text === sg.label)).map((sg) => <Chip key={sg.label} label={sg.label} icon={sg.icon} onPress={() => sendMessage(sg.label)} />)}
                  </ScrollView>
                ) : null}
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: space[2] }}>
                  <View style={{ flex: 1, minHeight: 50, borderRadius: radii.xl, backgroundColor: colors.surface1, borderWidth: 1, borderColor: colors.border, paddingHorizontal: space[4], justifyContent: 'center' }}>
                    <TextInput
                      value={input}
                      onChangeText={setInput}
                      onSubmitEditing={() => sendMessage()}
                      placeholder={t('aiInputPlaceholder')}
                      placeholderTextColor={colors.textTertiary}
                      returnKeyType="send"
                      multiline
                      style={{ color: colors.text, fontSize: fontSize.base, lineHeight: 20, fontFamily: 'Kalyx-Medium', paddingVertical: 12, maxHeight: 100 }}
                    />
                  </View>
                  <KPressable onPress={() => sendMessage()} disabled={!input.trim() || loading} accessibilityLabel={t('aiSend')} style={{ width: 50, height: 50, borderRadius: radii.full, backgroundColor: colors.primary, alignItems: 'center', justifyContent: 'center', opacity: !input.trim() || loading ? 0.4 : 1 }}>
                    <Icon name="send" size={20} color={colors.onPrimary} />
                  </KPressable>
                </View>
              </View>
            </>
          )}
        </View>
      </KeyboardAvoidingView>
    </SafeModal>
  );
}
