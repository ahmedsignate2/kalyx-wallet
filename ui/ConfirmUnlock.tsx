import { AI_AUDIT_TIMEOUT_MS } from '../lib/aiToolBudget';
import { Pressable as KPressable } from './kit';
/**
 * Feuille de confirmation d'une action sensible, avec déverrouillage unifié :
 * biométrie AUTO à l'ouverture (si activée) + repli sur le pavé PIN.
 *
 * Contrat : le parent fournit `perform(unlock)` qui exécute l'action (signer,
 * envoyer, révéler…) et LÈVE en cas d'échec. La feuille :
 *  - à l'ouverture, si la biométrie est activée, appelle `perform({biometric:true})`
 *    → le prompt OS s'affiche (lecture de la seed gated). Succès = terminé ;
 *    annulation / non configurée = bascule silencieuse vers le PIN ;
 *  - sinon (ou après bascule), affiche le PinPad ; à la validation, appelle
 *    `perform({pin})`. Un `WRONG_PIN` fait vibrer + réessayer ; toute autre
 *    erreur est affichée.
 *
 * IMPORTANT (piège historique) : on NE fait PAS `authenticate()` puis lecture
 * gated (= double prompt). Le prompt unique EST la lecture gated déclenchée par
 * `perform({biometric:true})`.
 */
import { SafeModal } from './kit/SafeModal';
import { useEffect, useEffectEvent, useRef, useState } from 'react';
import { ActivityIndicator, Platform, ScrollView, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { KalyxLogo } from './KalyxLogo';
import { PinPad } from './PinPad';
import { Icon } from './icon';
import { fonts, radii, spacing, useTheme, fontSize } from './theme';
import { useSettings, useT } from '../lib/settingsStore';
import { friendlyTxError } from '../lib/txError';
import { useWallet, type Unlock } from '../lib/walletStore';
import { auditFacts, auditTransaction, type TxAuditContext, type TxAuditResult } from "../lib/aiTxAudit";
import { probeRecipient } from "../lib/txAuditProbe";
import { factLabel } from "./auditFactLabel";
import { useAiStore } from "../lib/aiStore";
import { isWalletError } from '../src';
import { useShallow } from 'zustand/react/shallow';

export function ConfirmUnlock({
  visible,
  title,
  subtitle,
  statusText,
  perform,
  onDone,
  onCancel,
  aiContext,
}: {
  visible: boolean;
  title: string;
  subtitle?: string;
  /** Progression réseau pilotée par le parent (ex. « Envoi du swap… »). */
  statusText?: string | null;
  /** Exécute l'action ; DOIT lever en cas d'échec (WRONG_PIN pour un PIN faux). */
  perform: (unlock: Unlock) => Promise<void>;
  onDone: () => void;
  onCancel: () => void;
  aiContext?: TxAuditContext;
}) {
  const { colors, typography } = useTheme();
  const t = useT();
  const insets = useSafeAreaInsets();
  const bioEnabled = useSettings((s) => s.biometricEnabled);
  const { language } = useSettings(useShallow((s) => ({ language: s.language })));
  const pinLength = useSettings((s) => s.pinLength);
  const [phase, setPhase] = useState<'working' | 'pin' | 'error'>('working');
  const [committed, setCommitted] = useState(false);
  const [pin, setPin] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [errSignal, setErrSignal] = useState(0);
  const attemptRef = useRef(0);

  const aiStore = useAiStore(useShallow((s) => ({ isEnabled: s.isEnabled, provider: s.provider })));
  const [aiAnalysis, setAiAnalysis] = useState<TxAuditResult | null>(null);
  const [aiError, setAiError] = useState<string | null>(null);
  const [analyzing, setAnalyzing] = useState(false);
  /*
   * ANALYSE IA À LA DEMANDE. Elle partait d'office à chaque confirmation :
   * destination, montant et action envoyés au fournisseur d'IA sans que
   * l'utilisateur l'ait demandé. Désormais un bouton, qui dit ce qui part.
   */
  const [aiRequested, setAiRequested] = useState(false);
  // Contexte ENRICHI des données publiques relues au lancement de l'analyse.
  const [auditedCtx, setAuditedCtx] = useState<TxAuditContext | null>(null);
  const facts = auditedCtx ? auditFacts(auditedCtx) : [];
  const [probing, setProbing] = useState(false);
  const auditRun = useRef(0);
  useEffect(() => {
    if (!visible) {
      auditRun.current += 1; // une réponse tardive n'atterrit pas sur la fenêtre suivante
      setAiRequested(false);
      setAiAnalysis(null);
      setAiError(null);
      setAnalyzing(false);
      setAuditedCtx(null);
      setProbing(false);
    }
  }, [visible]);

  /*
   * Lancée par le bouton, et non plus par un effet : l'effet ne surveillait pas
   * le bouton, se relançait à chaque rendu, et la saisie du PIN effaçait le
   * résultat. Voir lib/aiTxAudit.ts pour ce qui faisait échouer la requête.
   */
  const startAudit = async () => {
    if (!aiContext || analyzing) return;
    const runId = ++auditRun.current;
    setAiRequested(true);
    setAiAnalysis(null);
    setAiError(null);
    setAnalyzing(true);
    console.log('[AI Audit] start', { provider: aiStore.provider });
    /*
     * Données PUBLIQUES d'abord : ton historique relu à l'instant, le profil
     * de l'adresse, les listes noires. L'IA juge ensuite sur des faits, et
     * l'utilisateur voit lesquels (« Analysé avec : … »).
     */
    let ctx = aiContext;
    if (aiContext.recipient && aiContext.chainId) {
      setProbing(true);
      const probe = await probeRecipient(aiContext.chainId, aiContext.from, aiContext.to);
      if (runId !== auditRun.current) return;
      setProbing(false);
      ctx = { ...aiContext, recipient: { ...aiContext.recipient, probe } };
    }
    setAuditedCtx(ctx);
    const out = await auditTransaction(ctx, language || 'en', { timeout: t('aiAuditTimeout'), unreadable: t('aiAuditUnreadable') }, AI_AUDIT_TIMEOUT_MS);
    if (runId !== auditRun.current) return;
    console.log('[AI Audit] done', out.ok ? { riskLevel: out.result.riskLevel } : { error: out.error.slice(0, 120) });
    if (out.ok) setAiAnalysis(out.result);
    else setAiError(out.error);
    setAnalyzing(false);
  };


  // Feuille fermée (Annuler, fond) : plus aucune action ne part, même déclenchée juste avant.
  const visibleRef = useRef(visible);
  visibleRef.current = visible;
  const run = async (unlock: Unlock) => {
    if (!visibleRef.current) return;
    const viaBio = 'biometric' in unlock;
    const attempt = ++attemptRef.current;
    const startedAt = Date.now();
    const unlockMode = viaBio ? 'biometric' : 'pin';
    console.log('[KALYX-AUTH][ConfirmUnlock] attempt:start', { attempt, unlockMode, title });
    setPhase('working');
    // Code saisi : le secret est lu tout de suite. Geste : à la lecture (onUnlocked).
    setCommitted(!viaBio);
    setError(null);
    try {
      if (viaBio) {
        let timer: ReturnType<typeof setTimeout> | undefined;
        /*
         * Tentative ABANDONNÉE (délai de garde écoulé, feuille fermée, nouvelle
         * tentative) : l'invite système, elle, reste ouverte. Sans ce drapeau, un
         * Face ID réussi après coup signait et diffusait en silence — et
         * l'utilisateur, qui voyait une erreur, pouvait relancer par code :
         * double envoi. Le coffre le consulte juste après la lecture biométrique
         * (lib/walletStore.ts, `isCancelled`) et ne rend alors aucun secret.
         */
        let abandoned = false;
        /*
         * Clé lue POUR CETTE demande (et elle seule) : le délai de garde de
         * l'invite s'arrête — signature et diffusion qui suivent ne sont pas bornées.
         */
        const tracked: Unlock = {
          ...unlock,
          onUnlocked: () => {
            if (timer) clearTimeout(timer);
            timer = undefined;
            setCommitted(true);
          },
          isCancelled: () => abandoned || attempt !== attemptRef.current || !visibleRef.current,
        } as Unlock;
        const operation = perform(tracked)
          .then(() => {
            console.log('[KALYX-AUTH][ConfirmUnlock] perform:resolved', {
              attempt,
              unlockMode,
              elapsedMs: Date.now() - startedAt,
            });
          })
          .catch((error) => {
            console.warn('[KALYX-AUTH][ConfirmUnlock] perform:rejected', {
              attempt,
              unlockMode,
              elapsedMs: Date.now() - startedAt,
              error: error instanceof Error ? error.message : String(error),
            });
            throw error;
          });
        try {
          await Promise.race([
            operation,
            new Promise<never>((_, reject) => {
              timer = setTimeout(() => {
                console.warn('[KALYX-AUTH][ConfirmUnlock] perform:timeout', {
                  attempt,
                  unlockMode,
                  elapsedMs: Date.now() - startedAt,
                  timeoutMs: 15_000,
                });
                abandoned = true; // avant le message : un geste tardif ne rendra plus rien
                reject(new Error(t("authBiometricExpired")));
              }, 15_000);
            }),
          ]);
        } finally {
          if (timer) clearTimeout(timer);
        }
      } else {
        await perform(unlock);
      }
      if (attempt !== attemptRef.current) return;
      console.log('[KALYX-AUTH][ConfirmUnlock] attempt:success', {
        attempt,
        unlockMode,
        elapsedMs: Date.now() - startedAt,
      });
      /*
       * Code juste + biométrie activée : PIN biométrique réécrit s'il manque
       * (ancien schéma, code changé) — sinon le prochain geste échouerait.
       * iOS seulement : l'écriture y est silencieuse ; sur Android elle exige un
       * geste, laissé à l'écran de déverrouillage plutôt qu'après une opération.
       */
      if ('pin' in unlock && bioEnabled && Platform.OS === 'ios') {
        void useWallet.getState().healBiometric(unlock.pin).catch(() => {});
      }
      onDone();
    } catch (e) {
      if (attempt !== attemptRef.current) return;
      console.warn('[KALYX-AUTH][ConfirmUnlock] attempt:failure', {
        attempt,
        unlockMode,
        elapsedMs: Date.now() - startedAt,
        error: e instanceof Error ? e.message : String(e),
      });
      // console.warn('[ConfirmUnlock] Perform catch:', (e as Error).message || e);
      if (isWalletError(e) && e.code === 'WRONG_PIN') {
        setPin('');
        setErrSignal((x) => x + 1);
        setError(t('incorrectCode'));
        setPhase('pin');
      } else if (viaBio && e instanceof Error && e.message === t("authBiometricExpired")) {
        setPin('');
        setError(t("authBiometricTimeout"));
        setPhase('error');
      } else if (viaBio && isWalletError(e) && (e.code === 'BIOMETRIC_REFUSED' || e.code === 'BIOMETRIC_NOT_SET')) {
        // Biométrie annulée ou non configurée → repli silencieux sur le PIN.
        setPin('');
        setPhase('pin');
      } else {
        setPin('');
        setError(friendlyTxError(e, t));
        setPhase('error');
      }
    }
  };

  // À l'ouverture : biométrie auto si activée, sinon PIN d'emblée.
  const onOpen = useEffectEvent(() => {
    attemptRef.current += 1;
    console.log('[KALYX-AUTH][ConfirmUnlock] visible', { title, bioEnabled });
    setPin('');
    setError(null);
    if (bioEnabled) {
      void run({ biometric: true });
    } else {
      setPhase('pin');
    }
  });
  useEffect(() => {
    if (visible) onOpen();
  }, [visible]);

  /*
   * Secret LU, signature et diffusion en cours : « Annuler » fermait la feuille
   * mais l'envoi partait quand même (puis « envoyé » s'affichait). Une fois le
   * coffre ouvert, l'opération va à son terme : on ne propose plus d'annuler.
   */
  const signing = phase === 'working' && committed;
  const cancel = () => {
    if (signing) return;
    attemptRef.current += 1;
    onCancel();
  };

  if (!visible) return null;

  const canValidateManually = !pinLength && pin.length >= 6;

  return (
    <SafeModal transparent animationType="slide" onRequestClose={cancel}>
      <View style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.6)', justifyContent: 'flex-end' }}>
        <KPressable noScale haptic="none" style={{ position: 'absolute', top: 0, bottom: 0, left: 0, right: 0 }} onPress={cancel} />
        {/* Feuille : padding bas = inset système (barre de navigation Android /
            home indicator iOS) pour que la rangée « 0 » du pavé reste visible ;
            défilable pour ne jamais tronquer le pavé sur un petit écran. */}
        <ScrollView
          style={{ maxHeight: '92%', backgroundColor: colors.bg, borderTopLeftRadius: radii.xxl, borderTopRightRadius: radii.xxl }}
          contentContainerStyle={{
            paddingTop: spacing(3),
            paddingBottom: insets.bottom + spacing(3),
            alignItems: 'center',
            gap: spacing(2.5),
          }}
          bounces={false}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
        >
          <View style={{ width: 72, height: 72, borderRadius: 36, backgroundColor: colors.surface1, borderWidth: 1, borderColor: colors.border, alignItems: 'center', justifyContent: 'center' }}>
            <KalyxLogo size={38} color={colors.text} />
          </View>
          <View style={{ alignItems: 'center', gap: 4, paddingHorizontal: spacing(3) }}>
            <Text style={[typography.title, { textAlign: 'center' }]}>{title}</Text>
            {subtitle ? <Text style={[typography.muted, { textAlign: 'center' }]}>{subtitle}</Text> : null}
          </View>

          {phase === 'working' ? (
            <View style={{ alignItems: 'center', gap: spacing(1.5), paddingVertical: spacing(2) }}>
              <ActivityIndicator color={colors.primary} />
              <Text style={{ color: colors.textSecondary, fontFamily: fonts.medium }}>
                {statusText ?? t('authenticating')}
              </Text>
            </View>
          ) : phase === 'error' ? (
            <View style={{ alignItems: 'center', gap: spacing(2), paddingVertical: spacing(2), paddingHorizontal: spacing(2) }}>
              <Icon name="warning" size={32} color={colors.danger} />
              <Text style={{ color: colors.danger, fontFamily: fonts.medium, textAlign: 'center', marginBottom: spacing(1) }}>
                {error}
              </Text>
              <KPressable onPress={onCancel} hitSlop={8} style={{ paddingVertical: 10, paddingHorizontal: 24, borderRadius: radii.full, backgroundColor: colors.surface1, borderWidth: 1, borderColor: colors.border }}>
                <Text style={{ color: colors.text, fontSize: fontSize.base, fontFamily: fonts.semibold }}>{t('closeWord') || t("aiClose")}</Text>
              </KPressable>
            </View>
          ) : (
            <>

              {aiStore.isEnabled && aiContext && !aiRequested ? (
                <KPressable onPress={() => void startAudit()} style={{ width: '90%', padding: 10, borderRadius: radii.md, borderWidth: 1, borderColor: colors.border, marginBottom: 8 }}>
                  <Text style={{ color: colors.text, fontFamily: fonts.semibold, fontSize: fontSize.sm }}>{t('aiAuditRun')}</Text>
                  <Text style={{ color: colors.textSecondary, fontSize: fontSize.xxs, fontFamily: fonts.medium, marginTop: 2 }}>{t('aiAuditRunNote')}</Text>
                </KPressable>
              ) : null}
              {aiStore.isEnabled && aiContext && aiRequested && (
                // « Sûr » n'est JAMAIS affiché en vert : l'IA n'a vu qu'une adresse et un montant.
                <View style={{ width: '90%', backgroundColor: colors.surface2, padding: 12, borderRadius: radii.md, borderWidth: 1, borderColor: aiAnalysis ? (aiAnalysis.riskLevel === 'DANGER' ? colors.danger : aiAnalysis.riskLevel === 'WARNING' ? colors.warning : colors.border) : colors.border, marginBottom: 8 }}>
                  <Text style={{ color: colors.text, fontFamily: fonts.semibold, fontSize: fontSize.sm, marginBottom: 4 }}>
                    {analyzing ? (probing ? t('aiAuditProbing') : t("aiAuditInProgress")) : (aiAnalysis ? `${t('aiAuditLabel')} ${t(`aiRisk${aiAnalysis.riskLevel}` as const)}` : t("aiAuditUndetermined"))}
                  </Text>
                  {/* Échec : la raison, puis de quoi réessayer — jamais un encadré muet. */}
                  {!analyzing && aiError ? (
                    <>
                      <Text style={{ color: colors.textSecondary, fontSize: fontSize.xs, fontFamily: fonts.medium }}>{aiError}</Text>
                      <KPressable onPress={() => void startAudit()} hitSlop={8} style={{ marginTop: 6 }}>
                        <Text style={{ color: colors.primary, fontSize: fontSize.xs, fontFamily: fonts.semibold }}>{t('aiAuditRun')}</Text>
                      </KPressable>
                    </>
                  ) : null}
                  {!analyzing && aiAnalysis && (
                    <>
                      <Text style={{ color: colors.textSecondary, fontSize: fontSize.xs, fontFamily: fonts.medium }}>{aiAnalysis.explanation}</Text>
                      {aiAnalysis.threats && aiAnalysis.threats.length > 0 && (
                        <Text style={{ color: colors.danger, fontSize: fontSize.xs, marginTop: 4, fontFamily: fonts.semibold }}>{aiAnalysis.threats.join(', ')}</Text>
                      )}
                      {/* Ce que l'analyse a reçu : l'utilisateur voit sur quoi repose l'avis. */}
                      {facts.length > 0 ? (
                        <Text style={{ color: colors.textTertiary, fontSize: fontSize.xxs, marginTop: 6, fontFamily: fonts.medium }}>
                          {t('aiFactsTitle')} {facts.map((f) => factLabel(f, t, language)).join(' · ')}
                        </Text>
                      ) : null}
                    </>
                  )}
                </View>
              )}
              <PinPad

                value={pin}
                onChange={(v) => {
                  setError(null);
                  setPin(v);
                }}
                expectedLength={pinLength || undefined}
                errorSignal={errSignal}
                onComplete={(p) => run({ pin: p })}
              />

              {error ? (
                <Text style={{ color: colors.danger, fontFamily: fonts.medium }}>{error}</Text>
              ) : null}

              {canValidateManually ? (
                <KPressable onPress={() => run({ pin })} hitSlop={8}>
                  <Text style={{ color: colors.primary, fontSize: fontSize.lg, fontFamily: fonts.semibold }}>{t('validate')}</Text>
                </KPressable>
              ) : null}

              {bioEnabled ? (
                <KPressable
                  onPress={() => run({ biometric: true })}
                  hitSlop={8}
                  style={{ flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 6, paddingHorizontal: 14, borderRadius: radii.full, backgroundColor: colors.surface1, borderWidth: 1, borderColor: colors.border }}
                >
                  <Icon name="security" size={18} color={colors.primary} />
                  <Text style={{ color: colors.primary, fontSize: fontSize.sm, fontFamily: fonts.semibold }}>{t('useBiometry')}</Text>
                </KPressable>
              ) : null}
            </>
          )}

          {phase !== 'error' && !signing ? (
            <KPressable onPress={cancel} hitSlop={8}>
              <Text style={{ color: colors.textSecondary, fontSize: fontSize.base }}>{t('cancel')}</Text>
            </KPressable>
          ) : null}
        </ScrollView>
      </View>
    </SafeModal>
  );
}
