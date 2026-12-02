/**
 * Suggérer une idée (2026-12) : l'idée s'écrit ici et part dans la conversation
 * Telegram @kalyxntw (même contrôle anti-secret que les tickets). En dessous :
 * le groupe des bêta-testeurs et les réseaux officiels.
 */
import { useState } from 'react';
import { View, Text, TextInput, Platform, Linking } from 'react-native';
import { Stack, router } from 'expo-router';
import Constants from 'expo-constants';
import { Pressable as KPressable, Screen, Button } from '../ui/kit';
import { HeadRound } from '../ui/TabHeader';
import { Icon, type IconName } from '../ui/icon';
import { fonts, useTheme } from '../ui/theme';
import { useT } from '../lib/settingsStore';
import { toast } from '../lib/toast';
import { fill } from '../lib/i18n';
import { haptic } from '../lib/haptics';
import { detectSensitiveSecrets } from '../lib/secretDetector';
import { knownTxHashes } from '../lib/knownTxHashes';
import { LEGAL_CONSTANTS } from '../src/constants/legal';

/** Adresse des signalements de sécurité (SECURITY.md). */
const SECURITY_EMAIL = 'security@kalyxwallet.com';

/** Groupe Telegram des bêta-testeurs (même lien que le site, web/lib/links.ts). */
const TESTERS_GROUP_URL = 'https://t.me/+IDP5k2LI9G4wMjJk';

type Cat = 'frCatSwap' | 'frCatSecurity' | 'frCatDesign' | 'frCatOther';
const CATS: { key: Cat; icon: IconName }[] = [
  { key: 'frCatSwap', icon: 'exchange' },
  { key: 'frCatSecurity', icon: 'security' },
  { key: 'frCatDesign', icon: 'appearance' },
  { key: 'frCatOther', icon: 'bulb' },
];

export default function FeatureRequestScreen() {
  const { colors } = useTheme();
  const t = useT();
  const [cat, setCat] = useState<Cat>('frCatSwap');
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const open = (url: string) => Linking.openURL(url).catch(() => toast.error(t('cannotOpenLink')));
  const card = { borderRadius: 16, backgroundColor: colors.surface1, borderWidth: 1, borderColor: colors.border } as const;

  const send = async () => {
    const idea = text.trim();
    if (idea.length < 4 || sending) return;
    setSending(true);
    try {
      // Jamais de phrase ni de clé dans un e-mail (même contrôle que les tickets).
      const check = detectSensitiveSecrets(idea, knownTxHashes());
      if (check.hasSecret) throw new Error(check.warningMessage || t('tkPrivacy'));
      // Sécurité → security@, le reste → support@ ; l'app de messagerie s'ouvre, l'utilisateur envoie.
      const to = cat === 'frCatSecurity' ? SECURITY_EMAIL : LEGAL_CONSTANTS.CONTACT_EMAIL;
      const subject = `[Kalyx] ${t(cat)} : ${idea.split('\n')[0].slice(0, 60)}`;
      const body = `${idea}\n\n— Kalyx ${Constants.expoConfig?.version ?? ''} (${Platform.OS})`;
      await Linking.openURL(`mailto:${to}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`);
      haptic.success();
      setText('');
    } catch (e) {
      toast.error(t('tkBlocked'), e instanceof Error ? e.message : undefined);
    } finally {
      setSending(false);
    }
  };

  const Link = ({ icon, title, sub, url, divider }: { icon: IconName; title: string; sub: string; url: string; divider?: boolean }) => (
    <KPressable onPress={() => open(url)} noScale haptic="light" accessibilityRole="link" accessibilityLabel={title} style={{ flexDirection: 'row', alignItems: 'center', gap: 14, minHeight: 68, paddingHorizontal: 16, borderTopWidth: divider ? 1 : 0, borderTopColor: colors.border }}>
      <View style={{ width: 44, height: 44, borderRadius: 22, backgroundColor: colors.surface2, alignItems: 'center', justifyContent: 'center' }}>
        <Icon name={icon} size={20} color={colors.text} />
      </View>
      <View style={{ flex: 1 }}>
        <Text style={{ fontSize: 16, fontFamily: fonts.semibold, color: colors.text }}>{title}</Text>
        <Text style={{ fontSize: 13.5, color: colors.textSecondary }}>{sub}</Text>
      </View>
      <Icon name="arrowUpRight" size={18} color={colors.textTertiary} />
    </KPressable>
  );

  return (
    <>
      <Stack.Screen options={{ headerShown: false }} />
      <Screen scene="none">
        <View style={{ height: 56, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
          <HeadRound icon="back" label={t('back')} onPress={() => (router.canGoBack() ? router.back() : router.replace('/menu'))} />
          <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75} style={{ position: 'absolute', left: 60, right: 60, textAlign: 'center', fontSize: 21, lineHeight: 28, fontFamily: fonts.bold, color: colors.text }}>{t('suggestFeature')}</Text>
          <View style={{ width: 48 }} />
        </View>

        {/* L'idée, écrite ici. */}
        <View style={[card, { padding: 18, gap: 14 }]}>
          <Text style={{ fontSize: 22, lineHeight: 28, fontFamily: fonts.bold, color: colors.text }}>{t('frHeadline')}</Text>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
            {CATS.map((c) => {
              const on = c.key === cat;
              return (
                <KPressable key={c.key} onPress={() => setCat(c.key)} haptic="light" accessibilityRole="radio" accessibilityState={{ selected: on }} style={{ flexDirection: 'row', alignItems: 'center', gap: 7, height: 38, paddingHorizontal: 14, borderRadius: 19, backgroundColor: on ? colors.text : colors.surface2 }}>
                  <Icon name={c.icon} size={15} color={on ? colors.bg : colors.text} />
                  <Text style={{ fontSize: 14, fontFamily: fonts.semibold, color: on ? colors.bg : colors.text }}>{t(c.key)}</Text>
                </KPressable>
              );
            })}
          </View>
          <TextInput
            value={text}
            onChangeText={setText}
            multiline
            placeholder={t('frPlaceholder')}
            placeholderTextColor={colors.textTertiary}
            style={[{ minHeight: 110, maxHeight: 200, borderRadius: 14, backgroundColor: colors.surface2, padding: 16, fontSize: 16, lineHeight: 22, color: colors.text, textAlignVertical: 'top' }, Platform.OS === 'web' ? ({ outlineStyle: 'none' } as object) : null]}
          />
          <Button label={fill(t('frSendMail'), { to: cat === 'frCatSecurity' ? SECURITY_EMAIL : LEGAL_CONSTANTS.CONTACT_EMAIL })} icon="send" onPress={() => void send()} loading={sending} disabled={text.trim().length < 4 || sending} />
        </View>

        {/* Bêta-testeurs. */}
        <View style={[card, { padding: 18, gap: 14, backgroundColor: colors.text, borderColor: colors.text }]}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 14 }}>
            <View style={{ width: 48, height: 48, borderRadius: 24, backgroundColor: colors.bg, alignItems: 'center', justifyContent: 'center' }}>
              <Icon name="flash" size={22} color={colors.text} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={{ fontSize: 17, fontFamily: fonts.bold, color: colors.bg }}>{t('frTesters')}</Text>
              <Text style={{ fontSize: 14, lineHeight: 19, color: colors.bg, opacity: 0.7 }}>{t('frTestersSub')}</Text>
            </View>
          </View>
          <KPressable onPress={() => open(TESTERS_GROUP_URL)} haptic="light" accessibilityRole="link" style={{ height: 50, borderRadius: 25, backgroundColor: colors.bg, alignItems: 'center', justifyContent: 'center', flexDirection: 'row', gap: 8 }}>
            <Icon name="telegramLogo" size={18} color={colors.text} />
            <Text style={{ fontSize: 16, fontFamily: fonts.bold, color: colors.text }}>{t('frJoin')}</Text>
          </KPressable>
        </View>

        {/* Réseaux officiels. */}
        <View style={[card, { paddingVertical: 4 }]}>
          <Link icon="xLogo" title={t('followOnX')} sub="@kalyxntw" url="https://x.com/kalyxntw" />
          <Link icon="telegramLogo" title={t('joinTelegram')} sub="t.me/kalyxntw" url="https://t.me/kalyxntw" divider />
        </View>
      </Screen>
    </>
  );
}
