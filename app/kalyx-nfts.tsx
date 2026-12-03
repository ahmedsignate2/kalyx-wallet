/**
 * NFT Kalyx : I was there, Ambassador, Beta (règles : ton-proxy/src/nft.ts).
 * Le relais dit qui y a droit ; la frappe est signée et payée ici (~0,0035 SOL).
 */
import { useCallback, useEffect, useState } from 'react';
import { View, Text, TextInput, Image, Linking } from 'react-native';
import { Stack } from 'expo-router';
import { Screen, ScreenHeader, Pressable as KPressable } from '../ui/kit';
import { ConfirmUnlock } from '../ui/ConfirmUnlock';
import { Icon } from '../ui/icon';
import { fonts, useTheme } from '../ui/theme';
import { toast } from '../lib/toast';
import { haptic } from '../lib/haptics';
import { useT } from '../lib/settingsStore';
import { fill } from '../lib/i18n';
import { useWallet } from '../lib/walletStore';
import { isWalletError } from '../src';
import { referralAddress } from '../lib/referral';
import { BETA_CODE_RE, ClaimError, MINT_COST_SOL, claimKalyxNft, fetchKalyxNfts, kalyxNftImage, normalizeBetaCode, type KalyxNftKind, type KalyxNftStatus } from '../lib/kalyxNft';

/** Groupe Telegram des testeurs : le sujet « Claim your NFT » y renvoie vers le bot. */
const TESTERS_GROUP_URL = 'https://t.me/+IDP5k2LI9G4wMjJk';

export default function KalyxNfts() {
  const { colors } = useTheme();
  const t = useT();
  const accounts = useWallet((s) => s.accounts);
  const idx = useWallet((s) => s.activeAccountIndex);
  const stored = accounts.find((a) => a.index === idx) ?? accounts[0];
  const refAddress = referralAddress(stored);
  const solAddress = stored?.solAddress ?? '';
  const [st, setSt] = useState<KalyxNftStatus | null>(null);
  const [code, setCode] = useState('');
  const [claiming, setClaiming] = useState<KalyxNftKind | null>(null);
  const fee = MINT_COST_SOL.toLocaleString(undefined, { maximumFractionDigits: 4 });

  const load = useCallback(async () => {
    if (!refAddress) return;
    const r = await fetchKalyxNfts(refAddress);
    if (r.ok) setSt(r.data);
  }, [refAddress]);
  useEffect(() => { void load(); }, [load]);

  const errorText = (e: unknown) => {
    const c = e instanceof ClaimError ? e.code : String((e as { code?: string })?.code ?? (e as Error)?.message ?? '');
    if (c === 'device used' || c === 'owner used' || c === 'claimed') return t('knftErrDevice');
    if (c === 'unknown code' || c === 'code') return t('knftErrCode');
    if (c === 'code used') return t('knftErrCodeUsed');
    if (c === 'sold out') return t('knftErrSoldOut');
    if (/INSUFFICIENT|SOL_RENT|insufficient/i.test(c)) return fill(t('knftErrFunds'), { fee });
    return t('knftErr');
  };

  const rows: { kind: KalyxNftKind; title: string; hint: string }[] = [
    { kind: 'launch', title: t('knftLaunch'), hint: t('knftLaunchHint') + (st && Date.now() >= st.launchStart ? ` ${fill(t('knftLaunchLeft'), { n: st.launchLeft })}` : '') },
    { kind: 'ambassador', title: t('knftAmbassador'), hint: fill(t('knftAmbassadorHint'), { n: Math.min(st?.friends ?? 0, 3) }) },
    { kind: 'beta', title: t('knftBeta'), hint: t('knftBetaHint') },
  ];
  const betaCode = normalizeBetaCode(code);
  const betaReady = BETA_CODE_RE.test(betaCode);

  return (
    <>
      <Stack.Screen options={{ headerShown: false }} />
      <Screen>
        <ScreenHeader title={t('knftTitle')} fallback="/invite" />
        <Text style={{ fontSize: 15, lineHeight: 21, color: colors.textSecondary }}>{fill(t('knftSub'), { fee })}</Text>

        {rows.map(({ kind, title, hint }) => {
          const n = st?.nfts[kind];
          const claimed = !!n?.claimed;
          const needsCode = kind === 'beta' && n?.verdict === 'code';
          const can = !!st?.open && !!solAddress && !claimed && (n?.verdict === 'ok' || (needsCode && betaReady));
          return (
            <View key={kind} style={{ borderRadius: 18, backgroundColor: colors.surface1, borderWidth: 1, borderColor: colors.border, padding: 14, gap: 12 }}>
              <View style={{ flexDirection: 'row', gap: 14, alignItems: 'center' }}>
                <Image source={{ uri: kalyxNftImage(kind) }} style={{ width: 72, height: 72, borderRadius: 12, backgroundColor: colors.surface2, opacity: claimed || n?.verdict === 'ok' ? 1 : 0.55 }} />
                <View style={{ flex: 1, gap: 3 }}>
                  <Text numberOfLines={1} style={{ fontSize: 16.5, fontFamily: fonts.bold, color: colors.text }}>{title}</Text>
                  <Text numberOfLines={3} style={{ fontSize: 13, lineHeight: 18, color: colors.textSecondary }}>{hint}</Text>
                </View>
              </View>

              {needsCode && !claimed ? (
                <View style={{ flexDirection: 'row', gap: 10 }}>
                  <TextInput
                    value={code}
                    onChangeText={setCode}
                    placeholder="KB-XXXXXXXX"
                    placeholderTextColor={colors.textTertiary}
                    autoCapitalize="characters"
                    autoCorrect={false}
                    maxLength={14}
                    style={{ flex: 1, height: 46, borderRadius: 12, paddingHorizontal: 14, backgroundColor: colors.surface2, color: colors.text, fontFamily: fonts.semibold, fontSize: 15, letterSpacing: 1 }}
                  />
                  <KPressable onPress={() => Linking.openURL(TESTERS_GROUP_URL).catch(() => toast.error(t('cannotOpenLink')))} haptic="light" accessibilityRole="link" style={{ height: 46, paddingHorizontal: 14, borderRadius: 12, backgroundColor: colors.surface2, flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                    <Icon name="telegramLogo" size={16} color={colors.text} />
                    <Text style={{ fontSize: 14, fontFamily: fonts.semibold, color: colors.text }}>{t('knftGetCode')}</Text>
                  </KPressable>
                </View>
              ) : null}

              {claimed ? (
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, alignSelf: 'flex-start' }}>
                  <Icon name="check" size={16} color={colors.textSecondary} />
                  <Text style={{ fontSize: 14.5, fontFamily: fonts.semibold, color: colors.textSecondary }}>{t('knftClaimed')}</Text>
                </View>
              ) : !st?.open ? (
                <Text style={{ fontSize: 14, color: colors.textTertiary }}>{t('knftSoon')}</Text>
              ) : (
                <KPressable
                  disabled={!can}
                  onPress={() => {
                    if (!solAddress) return toast.error(t('knftNoSolana'));
                    setClaiming(kind);
                  }}
                  haptic="light"
                  accessibilityRole="button"
                  style={{ height: 46, borderRadius: 23, backgroundColor: can ? colors.text : colors.surface2, alignItems: 'center', justifyContent: 'center' }}
                >
                  <Text style={{ fontSize: 15.5, fontFamily: fonts.bold, color: can ? colors.bg : colors.textTertiary }}>{t('knftClaim')}</Text>
                </KPressable>
              )}
            </View>
          );
        })}
      </Screen>

      <ConfirmUnlock
        visible={!!claiming}
        title={t('knftClaim')}
        subtitle={claiming ? rows.find((r) => r.kind === claiming)?.title : undefined}
        perform={async (unlock) => {
          if (!claiming) return;
          try {
            await claimKalyxNft(unlock, { kind: claiming, refAddress, solAddress, code: claiming === 'beta' && betaReady ? betaCode : undefined });
          } catch (e) {
            // Code faux ou biométrie annulée : la fenêtre de déverrouillage gère. Le reste : message clair, fenêtre fermée.
            if (isWalletError(e) && ['WRONG_PIN', 'BIOMETRIC_REFUSED', 'BIOMETRIC_NOT_SET'].includes(e.code)) throw e;
            haptic.error();
            toast.error(errorText(e));
            void load();
            return;
          }
          haptic.success();
          toast.success(t('knftDone'));
          void load();
        }}
        onDone={() => setClaiming(null)}
        onCancel={() => setClaiming(null)}
      />
    </>
  );
}
