/**
 * Après la création du wallet : « Un ami t'a invité ? ».
 * La page kalyxwallet.com/download?ref=CODE copie « Kalyx CODE » dans le presse-papier ;
 * ici on le retrouve et on pré-remplit le champ. La personne valide (ou passe) :
 * le relais vérifie le code comme depuis l'écran Inviter (/referral/redeem).
 */
import { useEffect, useState } from 'react';
import { View, Text, TextInput } from 'react-native';
import { Stack } from 'expo-router';
import * as Clipboard from 'expo-clipboard';
import { Screen, Button } from '../ui/kit';
import { Icon } from '../ui/icon';
import { fonts, useTheme } from '../ui/theme';
import { haptic } from '../lib/haptics';
import { useT } from '../lib/settingsStore';
import { useWallet } from '../lib/walletStore';
import { useResetToHome } from '../lib/nav';
import { REF_CODE_LEN, findReferralCode, isReferralCode, normalizeCode, referralAddress, referralCode, useReferral, type RedeemError } from '../lib/referral';

export default function RefWelcome() {
  const { colors } = useTheme();
  const t = useT();
  const done = useResetToHome();
  const stored = useWallet((s) => s.accounts.find((a) => a.index === s.activeAccountIndex) ?? s.accounts[0]);
  const address = referralAddress(stored);
  const own = address ? referralCode(address) : '';
  const { status, sync, redeem } = useReferral();
  const [code, setCode] = useState('');
  const [fromClipboard, setFromClipboard] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => { if (address) void sync(address); }, [address, sync]);
  // Déjà parrainé (réinstallation, import) : rien à demander.
  useEffect(() => { if (status?.redeemed) done(); }, [status?.redeemed, done]);
  useEffect(() => {
    Clipboard.getStringAsync()
      .then((txt) => {
        const c = txt ? findReferralCode(txt) : null;
        if (c && c !== own) { setCode(c); setFromClipboard(true); }
      })
      .catch(() => {});
  }, [own]);

  const submit = async () => {
    const c = normalizeCode(code);
    if (!isReferralCode(c)) return setError(t('refCodeInvalid'));
    if (c === own) return setError(t('refCodeOwn'));
    setBusy(true);
    const err = await redeem(c);
    setBusy(false);
    if (err) {
      const key: Record<RedeemError, 'refErrUnknown' | 'refCodeOwn' | 'refErrUsed' | 'refErrSwapped' | 'refErrNetwork'> = { unknown: 'refErrUnknown', own: 'refCodeOwn', used: 'refErrUsed', swapped: 'refErrSwapped', network: 'refErrNetwork' };
      haptic.error();
      return setError(t(key[err]));
    }
    haptic.success();
    done();
  };

  return (
    <>
      <Stack.Screen options={{ headerShown: false, gestureEnabled: false }} />
      <Screen>
        <View style={{ flex: 1, justifyContent: 'center', gap: 20 }}>
          <View style={{ width: 64, height: 64, borderRadius: 32, backgroundColor: colors.surface2, alignItems: 'center', justifyContent: 'center' }}>
            <Icon name="gift" size={30} color={colors.text} />
          </View>
          <View style={{ gap: 8 }}>
            <Text style={{ fontSize: 30, lineHeight: 36, fontFamily: fonts.bold, color: colors.text }}>{t('rwTitle')}</Text>
            <Text style={{ fontSize: 15.5, lineHeight: 22, color: colors.textSecondary }}>{t('rwBody')}</Text>
          </View>
          <TextInput
            value={code}
            onChangeText={(v) => { setCode(normalizeCode(v).slice(0, REF_CODE_LEN)); setError(null); setFromClipboard(false); }}
            placeholder="N8CKTNV"
            placeholderTextColor={colors.textTertiary}
            autoCapitalize="characters"
            autoCorrect={false}
            maxLength={REF_CODE_LEN + 2}
            accessibilityLabel={t('refEnterCode')}
            style={{ height: 64, borderRadius: 18, paddingHorizontal: 18, backgroundColor: colors.surface1, borderWidth: 1, borderColor: error ? colors.danger : colors.border, color: colors.text, fontFamily: fonts.bold, fontSize: 26, letterSpacing: 6, textAlign: 'center' }}
          />
          {fromClipboard ? <Text style={{ fontSize: 13.5, color: colors.textSecondary, textAlign: 'center' }}>{t('rwFound')}</Text> : null}
          {error ? <Text style={{ fontSize: 13.5, color: colors.danger, textAlign: 'center' }}>{error}</Text> : null}
        </View>
        <View style={{ gap: 10, paddingBottom: 8 }}>
          <Button label={t('rwApply')} onPress={() => void submit()} loading={busy} disabled={!isReferralCode(normalizeCode(code))} />
          <Button label={t('rwSkip')} variant="ghost" onPress={done} />
        </View>
      </Screen>
    </>
  );
}
