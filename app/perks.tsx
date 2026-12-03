/**
 * Avantages : tout ce que l'utilisateur débloque, au même endroit, avec sa progression.
 * Les règles viennent de lib/referral.ts (paliers) et ton-proxy (NFT) : rien n'est inventé ici.
 */
import { useEffect } from 'react';
import { View, Text } from 'react-native';
import { Stack, router } from 'expo-router';
import { Screen, ScreenHeader, Pressable as KPressable, Button } from '../ui/kit';
import { Icon, type IconName } from '../ui/icon';
import { fonts, useTheme } from '../ui/theme';
import { useT } from '../lib/settingsStore';
import { fill } from '../lib/i18n';
import { useWallet } from '../lib/walletStore';
import { AMBASSADOR_FRIENDS, BETA_FRIENDS, GOLD_FRIENDS, PRIORITY_FRIENDS, fmtBps, referralAddress, useReferral } from '../lib/referral';
import { STANDARD_FEE_BPS } from '../src/domain/swap/feeRate';

export default function Perks() {
  const { colors } = useTheme();
  const t = useT();
  const stored = useWallet((s) => s.accounts.find((a) => a.index === s.activeAccountIndex) ?? s.accounts[0]);
  const address = referralAddress(stored);
  const { status, sync, firstFreeUsed } = useReferral();
  useEffect(() => { if (address) void sync(address); }, [address, sync]);
  const friends = status?.activeFriends ?? 0;
  const firstFree = !!status?.firstFree && !firstFreeUsed;
  const bps = status ? (firstFree ? status.lifetimeBps : status.bps) : STANDARD_FEE_BPS;

  const rows: { ic: IconName; title: string; body: string; goal?: number; on: boolean; go?: () => void }[] = [
    { ic: 'gift', title: t('pkFirstFree'), body: t('pkFirstFreeBody'), on: firstFree },
    { ic: 'convert', title: t('pkFees'), body: bps < STANDARD_FEE_BPS ? fill(t('pkFeesBody'), { now: fmtBps(bps), std: fmtBps(STANDARD_FEE_BPS) }) : fill(t('pkFeesLocked'), { now: fmtBps(Math.round(STANDARD_FEE_BPS / 2)), std: fmtBps(STANDARD_FEE_BPS) }), goal: 1, on: friends >= 1 || bps < STANDARD_FEE_BPS },
    { ic: 'nft', title: t('pkAmbassador'), body: t('pkAmbassadorBody'), goal: AMBASSADOR_FRIENDS, on: friends >= AMBASSADOR_FRIENDS, go: () => router.push('/kalyx-nfts') },
    { ic: 'sparkles', title: t('pkBeta'), body: t('pkBetaBody'), goal: BETA_FRIENDS, on: friends >= BETA_FRIENDS },
    { ic: 'star', title: t('pkGold'), body: t('pkGoldBody'), goal: GOLD_FRIENDS, on: friends >= GOLD_FRIENDS },
    { ic: 'support', title: t('pkPriority'), body: t('pkPriorityBody'), goal: PRIORITY_FRIENDS, on: friends >= PRIORITY_FRIENDS },
    { ic: 'nft', title: t('pkLaunch'), body: t('pkLaunchBody'), on: false, go: () => router.push('/kalyx-nfts') },
  ];
  const unlocked = rows.filter((r) => r.on).length;

  return (
    <>
      <Stack.Screen options={{ headerShown: false }} />
      <Screen>
        <ScreenHeader title={t('pkTitle')} fallback="/invite" />
        <View style={{ borderRadius: 20, padding: 18, backgroundColor: colors.surface1, borderWidth: 1, borderColor: colors.border, gap: 10 }}>
          <Text style={{ fontSize: 15, color: colors.textSecondary }}>{t('pkUnlocked')}</Text>
          <Text style={{ fontSize: 36, lineHeight: 42, fontFamily: fonts.bold, color: colors.text }}>{`${unlocked} / ${rows.length}`}</Text>
          <View style={{ height: 6, borderRadius: 3, backgroundColor: colors.surface2, overflow: 'hidden' }}>
            <View style={{ width: `${Math.max(3, (unlocked / rows.length) * 100)}%`, height: 6, backgroundColor: colors.text }} />
          </View>
          <Text style={{ fontSize: 13.5, color: colors.textSecondary }}>{fill(t('pkFriends'), { n: friends })}</Text>
        </View>

        <View style={{ borderRadius: 20, backgroundColor: colors.surface1, borderWidth: 1, borderColor: colors.border, overflow: 'hidden' }}>
          {rows.map((r, i) => (
            <KPressable key={r.title} onPress={r.go} disabled={!r.go} noScale accessibilityRole={r.go ? 'button' : 'text'}
              style={{ flexDirection: 'row', alignItems: 'center', gap: 12, padding: 14, borderTopWidth: i ? 1 : 0, borderTopColor: colors.border }}>
              <View style={{ width: 42, height: 42, borderRadius: 21, alignItems: 'center', justifyContent: 'center', backgroundColor: r.on ? colors.text : colors.surface2 }}>
                <Icon name={r.on ? 'check' : r.ic} size={19} color={r.on ? colors.bg : colors.text} />
              </View>
              <View style={{ flex: 1, gap: 2 }}>
                <Text style={{ fontSize: 15.5, fontFamily: fonts.bold, color: colors.text }}>{r.title}</Text>
                <Text style={{ fontSize: 13, lineHeight: 18, color: colors.textSecondary }}>{r.body}</Text>
              </View>
              {r.on ? (
                <Text style={{ fontSize: 12.5, fontFamily: fonts.semibold, color: colors.up }}>{t('pkOn')}</Text>
              ) : r.goal ? (
                <Text style={{ fontSize: 12.5, fontFamily: fonts.semibold, color: colors.textTertiary }}>{`${Math.min(friends, r.goal)}/${r.goal}`}</Text>
              ) : r.go ? (
                <Icon name="chevron" size={14} color={colors.textTertiary} />
              ) : null}
            </KPressable>
          ))}
        </View>

        <Text style={{ fontSize: 12.5, lineHeight: 17, color: colors.textTertiary }}>{t('pkNote')}</Text>
        <Button label={t('inviteFriends')} onPress={() => router.push('/invite')} />
      </Screen>
    </>
  );
}
