/**
 * Mes tickets (2026-12) : créer un ticket, suivre ceux envoyés, exporter le
 * diagnostic. Le support répond dans la conversation Telegram @kalyxntw : le
 * suivi affiché est celui que l'app connaît (créé, envoyé), la réponse se lit
 * dans Telegram. Aucune adresse ni secret ne part (contrôle dans telegramSupport).
 */
import { useState } from 'react';
import { View, Text, Alert, ActivityIndicator, TextInput, Platform, Linking } from 'react-native';
import { Stack, router } from 'expo-router';
import * as Clipboard from 'expo-clipboard';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Pressable as KPressable, Screen, Sheet, Button } from '../ui/kit';
import { HeadRound } from '../ui/TabHeader';
import { Icon, type IconName } from '../ui/icon';
import { fonts, useTheme } from '../ui/theme';
import { useT } from '../lib/settingsStore';
import { toast } from '../lib/toast';
import { haptic } from '../lib/haptics';
import { useTicketHistoryStore, type StoredTicket } from '../lib/ticketHistoryStore';
import { buildSupportTicketContent, openTelegramTicket } from '../lib/telegramSupport';
import { PRIORITY_FRIENDS, useReferral } from '../lib/referral';
import { exportDiagnosticReport } from '../src/services/support/diagnosticService';

const fmtDate = (ts: number) => {
  try {
    const d = new Date(ts);
    return `${d.toLocaleDateString(undefined, { day: 'numeric', month: 'short' })} · ${d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`;
  } catch {
    return '';
  }
};

export default function SupportHistoryScreen() {
  const { colors } = useTheme();
  const t = useT();
  const insets = useSafeAreaInsets();
  const tickets = useTicketHistoryStore((s) => s.tickets);
  const clearTickets = useTicketHistoryStore((s) => s.clearTickets);

  const [exporting, setExporting] = useState(false);
  const [compose, setCompose] = useState(false);
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const [open, setOpen] = useState<StoredTicket | null>(null);

  const card = { borderRadius: 16, backgroundColor: colors.surface1, borderWidth: 1, borderColor: colors.border } as const;

  const exportDiag = async () => {
    if (exporting) return;
    setExporting(true);
    try {
      const r = await exportDiagnosticReport();
      if (r.success) {
        haptic.success();
        toast.success(t('diagnosticSuccess'), r.method === 'clipboard' ? t('supportDiagnosticCopied') : undefined);
      } else toast.error(t('diagnosticError'), r.error);
    } catch (e) {
      toast.error(t('diagnosticError'), e instanceof Error ? e.message : undefined);
    } finally {
      setExporting(false);
    }
  };

  const send = async () => {
    const body = text.trim();
    if (body.length < 4 || sending) return;
    setSending(true);
    try {
      // Parrainage : 25 amis actifs → ticket marqué prioritaire.
      const priority = (useReferral.getState().status?.activeFriends ?? 0) >= PRIORITY_FRIENDS ? '[PRIORITY] ' : '';
      const content = buildSupportTicketContent({ problem: `${priority}${body.split('\n')[0].slice(0, 80)}`, userDescription: body });
      await openTelegramTicket(content);
      haptic.success();
      setCompose(false);
      setText('');
    } catch (e) {
      toast.error(t('tkBlocked'), e instanceof Error ? e.message : undefined);
    } finally {
      setSending(false);
    }
  };

  const resend = async (tk: StoredTicket) => {
    try {
      await openTelegramTicket(tk.content);
    } catch (e) {
      toast.error(t('tkBlocked'), e instanceof Error ? e.message : undefined);
    }
  };

  const clear = () =>
    Alert.alert(t('supportHistoryClear'), t('tkClearBody'), [
      { text: t('cancelButton'), style: 'cancel' },
      { text: t('supportHistoryClear'), style: 'destructive', onPress: () => { clearTickets(); haptic.success(); } },
    ]);

  const Row = ({ icon, title, sub, onPress, right }: { icon: IconName; title: string; sub: string; onPress: () => void; right?: React.ReactNode }) => (
    <KPressable onPress={onPress} noScale haptic="light" accessibilityRole="button" accessibilityLabel={title} style={{ flexDirection: 'row', alignItems: 'center', gap: 14, minHeight: 72, paddingHorizontal: 16 }}>
      <View style={{ width: 44, height: 44, borderRadius: 22, backgroundColor: colors.surface2, alignItems: 'center', justifyContent: 'center' }}>
        <Icon name={icon} size={20} color={colors.text} />
      </View>
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text numberOfLines={1} style={{ fontSize: 16, fontFamily: fonts.semibold, color: colors.text }}>{title}</Text>
        <Text numberOfLines={2} style={{ fontSize: 13.5, lineHeight: 18, color: colors.textSecondary }}>{sub}</Text>
      </View>
      {right ?? <Icon name="chevron" size={18} color={colors.textTertiary} />}
    </KPressable>
  );

  return (
    <>
      <Stack.Screen options={{ headerShown: false }} />
      <Screen scene="none" footer={
        <View style={{ paddingHorizontal: 16, paddingTop: 10, paddingBottom: insets.bottom + 12, backgroundColor: colors.bg }}>
          <Button label={t('tkNew')} icon="add" onPress={() => setCompose(true)} />
        </View>
      }>
        <View style={{ height: 56, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
          <HeadRound icon="back" label={t('back')} onPress={() => (router.canGoBack() ? router.back() : router.replace('/menu'))} />
          <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75} style={{ position: 'absolute', left: 60, right: 60, textAlign: 'center', fontSize: 21, lineHeight: 28, fontFamily: fonts.bold, color: colors.text }}>{t('supportHistoryTitle')}</Text>
          {tickets.length ? <HeadRound icon="broom" label={t('supportHistoryClear')} onPress={clear} /> : <View style={{ width: 48 }} />}
        </View>

        {/* Où arrivent les réponses. */}
        <View style={[card, { padding: 18, gap: 14 }]}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 14 }}>
            <View style={{ width: 48, height: 48, borderRadius: 24, backgroundColor: colors.text, alignItems: 'center', justifyContent: 'center' }}>
              <Icon name="telegramLogo" size={22} color={colors.bg} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={{ fontSize: 17, fontFamily: fonts.bold, color: colors.text }}>{t('tkRepliesTitle')}</Text>
              <Text style={{ fontSize: 14, lineHeight: 19, color: colors.textSecondary }}>{t('tkReplies')}</Text>
            </View>
          </View>
          <Button label={t('tkOpenChat')} variant="secondary" icon="forward" onPress={() => Linking.openURL('https://t.me/kalyxntw').catch(() => {})} />
        </View>

        {/* Tickets envoyés, ou état vide. */}
        {tickets.length === 0 ? (
          <View style={{ alignItems: 'center', gap: 10, paddingVertical: 28, paddingHorizontal: 20 }}>
            <View style={{ width: 64, height: 64, borderRadius: 32, backgroundColor: colors.surface1, borderWidth: 1, borderColor: colors.border, alignItems: 'center', justifyContent: 'center' }}>
              <Icon name="support" size={28} color={colors.text} />
            </View>
            <Text style={{ fontSize: 18, fontFamily: fonts.bold, color: colors.text }}>{t('tkEmptyTitle')}</Text>
            <Text style={{ fontSize: 14.5, lineHeight: 20, color: colors.textSecondary, textAlign: 'center' }}>{t('tkEmptyBody')}</Text>
          </View>
        ) : (
          <View style={{ gap: 10 }}>
            <Text style={{ fontSize: 15, fontFamily: fonts.bold, color: colors.textSecondary, paddingHorizontal: 4 }}>{t('tkSentList')}</Text>
            <View style={[card, { paddingVertical: 4 }]}>
              {tickets.map((tk, i) => (
                <KPressable key={tk.id} onPress={() => setOpen(tk)} noScale accessibilityRole="button" accessibilityLabel={tk.problem} style={{ flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 72, paddingHorizontal: 16, borderTopWidth: i ? 1 : 0, borderTopColor: colors.border }}>
                  <View style={{ flex: 1, minWidth: 0, gap: 3 }}>
                    <Text numberOfLines={1} style={{ fontSize: 16, fontFamily: fonts.semibold, color: colors.text }}>{tk.problem}</Text>
                    <Text numberOfLines={1} style={{ fontSize: 13, color: colors.textSecondary }}>{`${tk.id} · ${fmtDate(tk.createdAt)}`}</Text>
                  </View>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, height: 28, paddingHorizontal: 10, borderRadius: 14, backgroundColor: colors.surface2 }}>
                    <View style={{ width: 7, height: 7, borderRadius: 4, backgroundColor: colors.text }} />
                    <Text style={{ fontSize: 12.5, fontFamily: fonts.semibold, color: colors.text }}>{t('tkSent')}</Text>
                  </View>
                </KPressable>
              ))}
            </View>
          </View>
        )}

        {/* Outils. */}
        <View style={[card, { paddingVertical: 4 }]}>
          <Row icon="share" title={t('diagnosticExportButton')} sub={t('tkDiagSub')} onPress={() => void exportDiag()} right={exporting ? <ActivityIndicator color={colors.text} /> : undefined} />
          <View style={{ height: 1, backgroundColor: colors.border, marginLeft: 74 }} />
          <Row icon="faq" title={t('faq')} sub={t('tkFaqSub')} onPress={() => router.push('/faq')} />
        </View>
      </Screen>

      {/* Nouveau ticket. */}
      <Sheet visible={compose} onClose={() => setCompose(false)}>
        <View style={{ paddingHorizontal: 20, gap: 12 }}>
          <Text style={{ fontSize: 22, fontFamily: fonts.bold, color: colors.text }}>{t('tkNew')}</Text>
          <Text style={{ fontSize: 14.5, lineHeight: 20, color: colors.textSecondary }}>{t('tkNewSub')}</Text>
          <TextInput
            value={text}
            onChangeText={setText}
            multiline
            autoFocus
            placeholder={t('tkPlaceholder')}
            placeholderTextColor={colors.textTertiary}
            style={[{ minHeight: 120, maxHeight: 220, borderRadius: 14, backgroundColor: colors.surface2, padding: 16, fontSize: 16, lineHeight: 22, color: colors.text, textAlignVertical: 'top' }, Platform.OS === 'web' ? ({ outlineStyle: 'none' } as object) : null]}
          />
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            <Icon name="security" size={15} color={colors.textSecondary} />
            <Text style={{ flex: 1, fontSize: 12.5, lineHeight: 17, color: colors.textSecondary }}>{t('tkPrivacy')}</Text>
          </View>
          <Button label={t('tkSend')} icon="telegramLogo" onPress={() => void send()} loading={sending} disabled={text.trim().length < 4 || sending} />
        </View>
      </Sheet>

      {/* Détail et suivi d'un ticket. */}
      <Sheet visible={!!open} onClose={() => setOpen(null)}>
        {open ? (
          <View style={{ paddingHorizontal: 20, gap: 14 }}>
            <Text style={{ fontSize: 21, fontFamily: fonts.bold, color: colors.text }} numberOfLines={3}>{open.problem}</Text>
            <KPressable onPress={() => { void Clipboard.setStringAsync(open.id); toast.success(t('supportHistoryCopied'), open.id); }} haptic="light" style={{ alignSelf: 'flex-start', flexDirection: 'row', alignItems: 'center', gap: 8, height: 34, paddingHorizontal: 12, borderRadius: 17, backgroundColor: colors.surface2 }}>
              <Text style={{ fontSize: 13.5, fontFamily: fonts.semibold, color: colors.text }}>{open.id}</Text>
              <Icon name="copy" size={14} color={colors.textSecondary} />
            </KPressable>
            {/* Suivi : ce que l'app sait ; la réponse arrive dans Telegram. */}
            <View style={{ borderRadius: 14, backgroundColor: colors.surface2, padding: 16 }}>
              {[
                { label: t('tkStepCreated'), sub: fmtDate(open.createdAt), done: true },
                { label: t('tkStepSent'), sub: '@kalyxntw', done: true },
                { label: t('tkStepReply'), sub: t('tkStepReplySub'), done: false },
              ].map((s, i, arr) => (
                <View key={s.label} style={{ flexDirection: 'row', gap: 12 }}>
                  <View style={{ alignItems: 'center', width: 18 }}>
                    <View style={{ width: 14, height: 14, borderRadius: 7, marginTop: 3, backgroundColor: s.done ? colors.text : 'transparent', borderWidth: s.done ? 0 : 1.5, borderColor: colors.textTertiary }} />
                    {i < arr.length - 1 ? <View style={{ width: 2, flex: 1, minHeight: 22, backgroundColor: s.done ? colors.text : colors.border }} /> : null}
                  </View>
                  <View style={{ flex: 1, paddingBottom: i < arr.length - 1 ? 14 : 0 }}>
                    <Text style={{ fontSize: 15, fontFamily: fonts.semibold, color: s.done ? colors.text : colors.textSecondary }}>{s.label}</Text>
                    <Text style={{ fontSize: 13, color: colors.textSecondary }}>{s.sub}</Text>
                  </View>
                </View>
              ))}
            </View>
            {open.detectedError && !/^(?:Non déterminée|Inconnue|N\/A|\.\.\.)$/i.test(open.detectedError) ? (
              <Text style={{ fontSize: 13.5, lineHeight: 19, color: colors.danger }}>{open.detectedError}</Text>
            ) : null}
            <View style={{ flexDirection: 'row', gap: 10 }}>
              <Button label={t('tkResend')} variant="secondary" icon="refresh" style={{ flex: 1 }} onPress={() => void resend(open)} />
              <Button label={t('tkOpenChat')} icon="telegramLogo" style={{ flex: 1 }} onPress={() => Linking.openURL('https://t.me/kalyxntw').catch(() => {})} />
            </View>
          </View>
        ) : null}
      </Sheet>
    </>
  );
}
