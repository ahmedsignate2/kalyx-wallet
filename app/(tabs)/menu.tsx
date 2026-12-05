import { Pressable as KPressable, Screen, SegmentedControl } from '../../ui/kit';
import { TabHeader } from '../../ui/TabHeader';
import { toast } from '../../lib/toast';
import { otaAvailable, checkAndApplyOta } from '../../lib/otaUpdate';
import { ConfirmUnlock } from '../../ui/ConfirmUnlock';
import { useState } from 'react';
import { View, Text, Alert, Platform } from 'react-native';
import { router, Stack } from 'expo-router';
import Constants from 'expo-constants';
import { WalletAvatar, AvatarPicker } from '../../ui/avatarArt';
import { Icon } from '../../ui/icon';
import { useAiStore } from '../../lib/aiStore';
import { spacing, useTheme } from '../../ui/theme';
import { useSettings, useT } from '../../lib/settingsStore';
import { useWallet } from '../../lib/walletStore';
import { fontFamily } from '../../ui/tokens';
import { walletDisplayName, walletPosition } from '../../lib/walletNames';
import type React from 'react';
import { useShallow } from 'zustand/react/shallow';

/** Une carte de réglages : fond surface, bord fin, coins de 24. */
function Group({ children, padded }: { children: React.ReactNode; padded?: boolean }) {
  const { colors } = useTheme();
  return <View style={{ backgroundColor: colors.surface1, borderRadius: 16, borderWidth: 1, borderColor: colors.border, paddingHorizontal: 16, paddingVertical: padded ? 14 : 0 }}>{children}</View>;
}

/** Une ligne : titre en gras, sous-titre gris sur une ligne, valeur ou flèche à droite. Pas d'icône. */
function Row({ title, subtitle, value, onPress, onLeftPress, left, divider, danger }: { title: string; subtitle?: string; value?: string; onPress?: () => void; onLeftPress?: () => void; left?: React.ReactNode; divider?: boolean; danger?: boolean }) {
  const { colors } = useTheme();
  const body = (
    <View style={{ minHeight: 64, paddingVertical: 12, flexDirection: 'row', alignItems: 'center', gap: 12, borderTopWidth: divider ? 1 : 0, borderTopColor: colors.border }}>
      {left ? (onLeftPress ? <KPressable onPress={onLeftPress} hitSlop={6}>{left}</KPressable> : left) : null}
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text numberOfLines={1} style={{ fontSize: 16.5, lineHeight: 22, fontFamily: fontFamily.bold, color: danger ? colors.danger : colors.text }}>{title}</Text>
        {subtitle ? <Text numberOfLines={1} style={{ fontSize: 14, lineHeight: 19, color: colors.textSecondary }}>{subtitle}</Text> : null}
      </View>
      {value ? <Text style={{ fontSize: 15.5, color: colors.textSecondary }}>{value}</Text> : null}
      {onPress ? <Icon name="chevron" size={18} color={colors.textSecondary} /> : null}
    </View>
  );
  return onPress ? <KPressable noScale onPress={onPress} accessibilityRole="button" accessibilityLabel={title}>{body}</KPressable> : body;
}

export default function Menu() {
  const { colors, typography } = useTheme();
  const t = useT();
  const aiEnabled = useAiStore((s) => s.isEnabled);
  const { profileName, uiMode, setUiMode } = useSettings(useShallow((s) => ({ profileName: s.profileName, uiMode: s.uiMode, setUiMode: s.setUiMode })));
  const reset = useWallet((s) => s.reset);
  const activeWalletId = useWallet((s) => s.activeWalletId);
  const wallets = useWallet((s) => s.wallets);
  const activeWallet = wallets.find((w) => w.id === activeWalletId);
  const [pickAvatar, setPickAvatar] = useState(false);
  const [confirmReset, setConfirmReset] = useState(false);
  const expert = uiMode === 'expert';

  const onReset = () =>
    Alert.alert(t('resetWallet'), t('resetWarning'), [
      { text: t('cancel'), style: 'cancel' },
      // Tout effacer exige le code (ou la biométrie), pas seulement cette confirmation.
      { text: t('resetWallet'), style: 'destructive', onPress: () => setConfirmReset(true) },
    ]);

  return (
    <Screen tabBarSpace>
      <Stack.Screen options={{ headerShown: false }} />
      <TabHeader title={t('settings')} back />

      {/*
        Style Coinbase / A (2026-12) : pas d'icônes dans les listes, des groupes
        courts dans des cartes, titre en gras + sous-titre gris + flèche.
      */}
      <Group>
        <Row left={<WalletAvatar size={40} />} title={activeWallet ? walletDisplayName(activeWallet, walletPosition(wallets, activeWallet.id), t) : (profileName || t('yourProfile'))} subtitle={`${t('profile')} · ${t('settings')}`} onPress={() => router.push('/settings')} onLeftPress={() => setPickAvatar(true)} />
        <Row divider title={t('myWallets')} onPress={() => router.push('/wallets')} />
        <Row divider title={t('importWalletT')} onPress={() => router.push('/import-wallet')} />
        <Row divider title={t('createWalletT')} onPress={() => router.push('/create-wallet')} />
      </Group>

      {/* Mode d'interface (différenciateur Kalyx) */}
      <Group padded>
        <Text style={[typography.muted, { fontSize: 13 }]}>{t('uiMode')}</Text>
        <View style={{ marginTop: spacing(1) }}>
          <SegmentedControl
            value={uiMode}
            onChange={(k) => setUiMode(k as 'beginner' | 'expert')}
            items={[
              { key: 'beginner', label: t('beginnerMode') },
              { key: 'expert', label: t('expertMode') },
            ]}
          />
        </View>
        <Text style={[typography.muted, { marginTop: spacing(1), fontSize: 13 }]}>{expert ? t('expertModeHint') : t('beginnerModeHint')}</Text>
      </Group>

      <Group>
        <Row title={t('accounts')} onPress={() => router.push('/accounts')} />
        <Row divider title={t('networks')} onPress={() => router.push('/networks')} />
        <Row divider title={t('contacts')} onPress={() => router.push('/contacts')} />
        <Row divider title="WalletConnect" subtitle={t('connectedApps')} onPress={() => router.push('/walletconnect')} />
        <Row divider title={t('connectedSitesTitle')} subtitle={t('connectedSitesSub')} onPress={() => router.push('/connected-sites')} />
        <Row divider title={t('approvals')} subtitle={t('approvalsSub')} onPress={() => router.push('/approvals')} />
        <Row divider title={t('profileTitle')} subtitle={t('profileMenuSub')} onPress={() => router.push('/profile')} />
        {/* Analyse du portefeuille : calculée par l'app, disponible même sans clé IA. */}
        <Row divider title={t('insTitle')} subtitle={t('insDisclaimer')} onPress={() => router.push('/insights')} />
        {aiEnabled ? <Row divider title={t('assistant')} onPress={() => useAiStore.getState().openChat()} /> : null}
      </Group>

      <Group>
        <Row title={t('language')} onPress={() => router.push('/language')} />
        <Row divider title={t('currency')} onPress={() => router.push('/settings')} />
        <Row divider title={t('appearance')} onPress={() => router.push('/settings')} />
        <Row divider title={t('notifications')} onPress={() => router.push('/notifications')} />
        <Row divider title={t('priceAlerts')} subtitle={t('priceAlertsSub')} onPress={() => router.push('/price-alerts')} />
      </Group>

      <Group>
        <Row title={t('security')} onPress={() => router.push('/security')} />
        <Row divider title={t('changePin')} onPress={() => router.push('/change-pin')} />
        <Row divider title={t('revealPhrase')} onPress={() => router.push('/reveal-phrase')} />
        <Row divider title={t('revealPrivateKey')} onPress={() => router.push('/reveal-private-key')} />
        <Row divider title={t('encBackup')} subtitle={t('encBackupSub')} onPress={() => router.push('/cloud-backup')} />
      </Group>

      {expert ? (
        <Group>
          <Row title={t('developer')} subtitle={t('developerSub')} onPress={() => router.push('/developer')} />
          <Row divider title={t('extensions')} onPress={() => router.push('/extensions')} />
        </Group>
      ) : null}

      <Group>
        <Row title={t('inviteFriends')} onPress={() => router.push('/invite')} />
        <Row divider title={t('pkTitle')} subtitle={t('pkMenuSub')} onPress={() => router.push('/perks')} />
        {/* Dons : absents sur iOS (App Store 3.1.1, pourboires hors achat intégré refusés) — cf. app/support.tsx. */}
        {Platform.OS !== 'ios' ? <Row divider title={t('supportUs')} onPress={() => router.push('/support')} /> : null}
        <Row divider title={t('suggestFeature')} onPress={() => router.push('/feature-request')} />
      </Group>

      <Group>
        <Row title={t('faq')} onPress={() => router.push('/faq')} />
        <Row divider title={t('supportHistoryTitle')} subtitle={t('supportDiagnosticSubtitle')} onPress={() => router.push('/support-history')} />
        <Row divider title={t('legalTitle')} onPress={() => router.push('/about')} />
        <Row divider title="Version" value={`v${Constants.expoConfig?.version ?? '0.0.1'}`} />
        {otaAvailable() ? (
          <Row divider title={t('otaCheck')} onPress={async () => {
            const r = await checkAndApplyOta();
            if (r === 'none') toast.success(t('otaNone'));
            else if (r === 'applied') toast.success(t('otaFound'));
            else toast.error(t('otaError'));
          }} />
        ) : null}
      </Group>

      <Group>
        <Row title={t('resetWallet')} danger onPress={onReset} />
      </Group>
      <AvatarPicker walletId={activeWalletId} visible={pickAvatar} onClose={() => setPickAvatar(false)} />
      <ConfirmUnlock
        visible={confirmReset}
        title={t('resetWallet')}
        perform={(unlock) => reset(unlock)}
        onDone={() => {
          setConfirmReset(false);
          router.replace('/welcome');
        }}
        onCancel={() => setConfirmReset(false)}
      />
    </Screen>
  );
}
