/**
 * Parrainage (2026-12), sur le modèle de Phantom « Parraine et gagne », mais
 * sans argent versé : les amis paient moins de commission, le parrain aussi.
 * Règles et paliers : lib/referral.ts. Les compteurs (amis actifs, économisé)
 * viennent du relais ; tant qu'il n'est pas branché, ils restent à zéro.
 */
import { useEffect, useMemo, useState } from 'react';
import { View, Text, Share, TextInput, Platform, Linking, ScrollView } from 'react-native';
import { Stack, router } from 'expo-router';
import * as Clipboard from 'expo-clipboard';
import QRCode from 'react-native-qrcode-svg';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Pressable as KPressable, Button, Screen, Sheet, CopyGlyph, useCopyFlash } from '../ui/kit';
import { HeadRound } from '../ui/TabHeader';
import { ConfirmUnlock } from '../ui/ConfirmUnlock';
import { KalyxLogo } from '../ui/KalyxLogo';
import { Icon } from '../ui/icon';
import { fonts, useTheme } from '../ui/theme';
import { toast } from '../lib/toast';
import { haptic } from '../lib/haptics';
import { useT } from '../lib/settingsStore';
import { fill } from '../lib/i18n';
import { useWallet } from '../lib/walletStore';
import { AMBASSADOR_FRIENDS, BETA_FRIENDS, GOLD_FRIENDS, REF_TIERS, fmtBps, isReferralCode, nextTier, normalizeCode, referralAddress, referralCode, referralLink, useReferral, REF_CODE_LEN, type RedeemError } from '../lib/referral';
import { enrollPartner, isPartnerCode, normalizePartnerCode, type PartnerError } from '../lib/partnerEnroll';
import { isWalletError } from '../src';
import { linkWallets } from '../lib/walletLink';
import { STANDARD_FEE_BPS } from '../src/domain/swap/feeRate';

/** Groupe Telegram des bêta-testeurs (même lien que l'écran Suggérer). */
const TESTERS_GROUP_URL = 'https://t.me/+IDP5k2LI9G4wMjJk';

export default function Invite() {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const t = useT();
  const accounts = useWallet((s) => s.accounts);
  const idx = useWallet((s) => s.activeAccountIndex);
  const stored = accounts.find((a) => a.index === idx) ?? accounts[0];
  const address = referralAddress(stored);
  const code = useMemo(() => (address ? referralCode(address) : ''), [address]);
  const link = code ? referralLink(code) : '';

  const { status, sync, redeem, firstFreeUsed } = useReferral();
  useEffect(() => { if (address) void sync(address); }, [address, sync]);
  const activeFriends = status?.activeFriends ?? 0;
  const savedUsd = status?.savedUsd ?? 0;
  const redeemed = status?.redeemed ?? null;
  const feeNow = status ? (status.firstFree && firstFreeUsed ? Math.min(status.lifetimeBps, status.discountUntil && Date.now() < status.discountUntil ? Math.round(status.standardBps / 2) : status.lifetimeBps) : status.bps) : STANDARD_FEE_BPS;
  const firstFreePending = !!status && status.firstFree && !firstFreeUsed;
  const [busy, setBusy] = useState(false);

  const [info, setInfo] = useState(false);
  const [qr, setQr] = useState(false);
  const [entry, setEntry] = useState(false);
  const [input, setInput] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [thanks, setThanks] = useState<string | null>(null);
  const [friendsOpen, setFriendsOpen] = useState(false);
  // Code d'inscription partenaire en attente de déverrouillage (signature du wallet).
  const [partnerCode, setPartnerCode] = useState<string | null>(null);
  // Code de parrainage ordinaire en attente : le wallet lie d'abord ses deux adresses (un déverrouillage, deux signatures).
  const [linkCode, setLinkCode] = useState<string | null>(null);
  const friends = status?.friends ?? [];
  const canRedeem = !redeemed && status?.canRedeem !== false;
  const badge = activeFriends >= GOLD_FRIENDS ? t('refBadgeGold') : activeFriends >= AMBASSADOR_FRIENDS ? t('refBadgeAmbassador') : null;

  const next = nextTier(activeFriends);
  const prevGoal = [...REF_TIERS].reverse().find((x) => activeFriends >= x.friends)?.friends ?? 0;
  const progress = next ? (activeFriends - prevGoal) / (next.friends - prevGoal) : 1;

  const onShare = async () => {
    if (!link) return;
    try { await Share.share({ message: fill(t('refShareMsg'), { code, link }) }); } catch { /* annulé */ }
  };
  const [copied, flashCopied] = useCopyFlash();
  const copyLink = async () => {
    if (!link) return;
    await Clipboard.setStringAsync(link);
    flashCopied();
    toast.success(t('copied'), t('linkCopied'));
  };
  const submit = async () => {
    if (isPartnerCode(input)) return setPartnerCode(normalizePartnerCode(input));
    const c = normalizeCode(input);
    if (!isReferralCode(c)) return setError(t('refCodeInvalid'));
    if (c === code) return setError(t('refCodeOwn'));
    // Wallet à deux adresses (EVM + Solana) : on les lie avant de saisir le code, pour que ses échanges Solana comptent.
    if (stored?.evmAddress && stored?.solAddress) return setLinkCode(c);
    setBusy(true);
    const err = await redeem(c);
    setBusy(false);
    finishRedeem(c, err);
  };
  const finishRedeem = (c: string, err: RedeemError | null) => {
    if (err) {
      const key: Record<RedeemError, 'refErrUnknown' | 'refCodeOwn' | 'refErrUsed' | 'refErrSwapped' | 'refErrNetwork'> = { unknown: 'refErrUnknown', own: 'refCodeOwn', used: 'refErrUsed', swapped: 'refErrSwapped', network: 'refErrNetwork' };
      haptic.error();
      return setError(t(key[err]));
    }
    haptic.success();
    setEntry(false);
    setThanks(c);
  };

  const Round = ({ icon, label, onPress }: { icon: 'scan' | 'copy'; label: string; onPress: () => void }) => (
    <KPressable onPress={onPress} haptic="light" accessibilityRole="button" accessibilityLabel={label} style={{ width: 46, height: 46, borderRadius: 23, backgroundColor: colors.surface2, alignItems: 'center', justifyContent: 'center' }}>
      {icon === 'copy' ? <CopyGlyph copied={copied} size={20} color={colors.text} /> : <Icon name={icon} size={20} color={colors.text} />}
    </KPressable>
  );

  return (
    <>
      <Stack.Screen options={{ headerShown: false }} />
      <Screen scene="none" footer={
        <View style={{ gap: 10, paddingHorizontal: 16, paddingTop: 10, paddingBottom: insets.bottom + 12, backgroundColor: colors.bg }}>
          {/* Le lien, avec QR et copie (comme Phantom). */}
          <View style={{ height: 72, borderRadius: 16, backgroundColor: colors.surface1, borderWidth: 1, borderColor: colors.border, flexDirection: 'row', alignItems: 'center', paddingLeft: 20, paddingRight: 13, gap: 10 }}>
            <Text numberOfLines={1} style={{ flex: 1, fontSize: 22, letterSpacing: 3, fontFamily: fonts.bold, color: colors.text }}>{code || '—'}</Text>
            <Round icon="scan" label={t('refQr')} onPress={() => setQr(true)} />
            <Round icon="copy" label={t('copyLink')} onPress={copyLink} />
          </View>
          <Button label={t('refInvite')} icon="share" onPress={onShare} disabled={!link} />
          <Text style={{ textAlign: 'center', fontSize: 13.5, color: colors.textSecondary }}>
            {t('refTerms')}{' '}
            <Text onPress={() => setInfo(true)} style={{ color: colors.text, fontFamily: fonts.semibold, textDecorationLine: 'underline' }}>{t('refTermsLink')}</Text>
          </Text>
        </View>
      }>
        <View style={{ height: 56, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
          <HeadRound icon="back" label={t('back')} onPress={() => (router.canGoBack() ? router.back() : router.replace('/home'))} />
          <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75} style={{ position: 'absolute', left: 60, right: 60, textAlign: 'center', fontSize: 21, lineHeight: 28, fontFamily: fonts.bold, color: colors.text }}>{t('refTitle')}</Text>
          <HeadRound icon="info" label={t('refHowTitle')} onPress={() => setInfo(true)} />
        </View>

        <View style={{ alignItems: 'center', gap: 10, paddingTop: 6 }}>
          <Text style={{ fontSize: 30, lineHeight: 36, fontFamily: fonts.bold, letterSpacing: -0.6, color: colors.text, textAlign: 'center' }}>{t('refHero')}</Text>
          <Text style={{ fontSize: 15.5, lineHeight: 22, color: colors.textSecondary, textAlign: 'center', maxWidth: 340 }}>{t('refSub')}</Text>
          {badge ? (
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, height: 32, paddingHorizontal: 14, borderRadius: 16, backgroundColor: colors.text }}>
              <Icon name="starFilled" size={14} color={colors.bg} />
              <Text style={{ fontSize: 14, fontFamily: fonts.bold, color: colors.bg }}>{badge}</Text>
            </View>
          ) : null}
        </View>

        {/* Économisé : gros chiffre, estompé tant qu'il vaut zéro. */}
        <View style={{ alignItems: 'center', gap: 4, paddingVertical: 10 }}>
          <Text style={{ fontSize: 60, lineHeight: 70, fontFamily: fonts.bold, letterSpacing: -2, color: colors.text, opacity: savedUsd > 0 ? 1 : 0.22, fontVariant: ['tabular-nums'] }}>
            {`${savedUsd.toFixed(2).replace('.', ',')} $`}
          </Text>
          <Text style={{ fontSize: 16, color: colors.textSecondary }}>{t('refSaved')}</Text>
        </View>

        {/* Prochain palier. */}
        <View style={{ borderRadius: 16, backgroundColor: colors.surface1, borderWidth: 1, borderColor: colors.border, padding: 18, gap: 12 }}>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 10 }}>
            <Text numberOfLines={2} style={{ flex: 1, fontSize: 15.5, fontFamily: fonts.semibold, color: colors.text }}>
              {next ? t(next.labelKey) : t('refAllTiers')}
            </Text>
            {next ? <Text style={{ fontSize: 15, fontFamily: fonts.bold, color: colors.text, fontVariant: ['tabular-nums'] }}>{`${activeFriends} / ${next.friends}`}</Text> : null}
          </View>
          <View style={{ height: 8, borderRadius: 4, backgroundColor: colors.surface2, overflow: 'hidden' }}>
            <View style={{ width: `${Math.max(progress, 0.02) * 100}%`, height: 8, borderRadius: 4, backgroundColor: colors.text }} />
          </View>
        </View>

        <View style={{ flexDirection: 'row', gap: 12 }}>
          {[
            { label: t('refFriends'), value: String(activeFriends), sub: status?.pendingFriends ? fill(t('refPending'), { n: status.pendingFriends }) : null },
            { label: t('refYourFee'), value: fmtBps(feeNow), sub: firstFreePending
              // 0 % ne vaut que pour le premier swap : on le dit, sinon on croit à un mois gratuit.
              ? fill(t('refFeeFirstSwap'), { rate: fmtBps(Math.round(status.standardBps / 2)) })
              : status?.discountUntil && Date.now() < status.discountUntil ? fill(t('refUntil'), { date: new Date(status.discountUntil).toLocaleDateString(undefined, { day: 'numeric', month: 'short' }) }) : null },
          ].map((c, i) => (
            <KPressable key={c.label} disabled={i !== 0 || friends.length === 0} onPress={() => setFriendsOpen(true)} noScale haptic="light" accessibilityRole={i === 0 && friends.length ? 'button' : undefined} style={{ flex: 1, borderRadius: 16, backgroundColor: colors.surface1, borderWidth: 1, borderColor: colors.border, padding: 18, gap: 6 }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 6 }}>
                <Text numberOfLines={1} style={{ flexShrink: 1, fontSize: 15, color: colors.textSecondary }}>{c.label}</Text>
                {i === 0 && friends.length ? <Icon name="forward" size={15} color={colors.textTertiary} /> : null}
              </View>
              <Text style={{ fontSize: 28, fontFamily: fonts.bold, color: colors.text, fontVariant: ['tabular-nums'] }}>{c.value}</Text>
              {c.sub ? <Text numberOfLines={2} style={{ fontSize: 13, lineHeight: 17, color: colors.textSecondary }}>{c.sub}</Text> : null}
            </KPressable>
          ))}
        </View>

        {/* Avantage débloqué à 5 amis : le groupe des bêta-testeurs. */}
        {activeFriends >= BETA_FRIENDS ? (
          <KPressable onPress={() => Linking.openURL(TESTERS_GROUP_URL).catch(() => toast.error(t('cannotOpenLink')))} haptic="light" accessibilityRole="link" style={{ flexDirection: 'row', alignItems: 'center', gap: 14, borderRadius: 16, backgroundColor: colors.text, padding: 16 }}>
            <View style={{ width: 44, height: 44, borderRadius: 22, backgroundColor: colors.bg, alignItems: 'center', justifyContent: 'center' }}>
              <Icon name="telegramLogo" size={20} color={colors.text} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={{ fontSize: 16, fontFamily: fonts.bold, color: colors.bg }}>{t('refBetaTitle')}</Text>
              <Text style={{ fontSize: 13.5, lineHeight: 18, color: colors.bg, opacity: 0.7 }}>{t('refBetaSub')}</Text>
            </View>
            <Icon name="arrowUpRight" size={18} color={colors.bg} />
          </KPressable>
        ) : null}

        {/* NFT Kalyx : I was there, Ambassador, Beta. */}
        <KPressable onPress={() => router.push('/kalyx-nfts' as never)} haptic="light" accessibilityRole="button" style={{ flexDirection: 'row', alignItems: 'center', gap: 14, borderRadius: 16, backgroundColor: colors.surface1, borderWidth: 1, borderColor: colors.border, padding: 16 }}>
          <View style={{ width: 44, height: 44, borderRadius: 22, backgroundColor: colors.surface2, alignItems: 'center', justifyContent: 'center' }}>
            <KalyxLogo size={22} color={colors.text} />
          </View>
          <Text style={{ flex: 1, fontSize: 16, fontFamily: fonts.bold, color: colors.text }}>{t('knftTitle')}</Text>
          <Icon name="forward" size={16} color={colors.textTertiary} />
        </KPressable>

        {/* Saisie du code (tant qu'aucun parrain ni swap) ; sinon, rappel du code utilisé. */}
        {redeemed ? (
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, justifyContent: 'center' }}>
            <Icon name="check" size={16} color={colors.textSecondary} />
            <Text style={{ fontSize: 14.5, color: colors.textSecondary }}>{fill(t('refUsedCode'), { code: redeemed })}</Text>
          </View>
        ) : !canRedeem ? null : (
          <KPressable onPress={() => { setInput(''); setError(null); setEntry(true); }} haptic="light" accessibilityRole="button" style={{ alignSelf: 'center', flexDirection: 'row', alignItems: 'center', gap: 8, height: 44, paddingHorizontal: 18, borderRadius: 22, backgroundColor: colors.surface1, borderWidth: 1, borderColor: colors.border }}>
            <Icon name="gift" size={17} color={colors.text} />
            <Text style={{ fontSize: 15, fontFamily: fonts.semibold, color: colors.text }}>{t('refHaveCode')}</Text>
          </KPressable>
        )}
      </Screen>

      {/* Comment ça marche + paliers. */}
      <Sheet visible={info} onClose={() => setInfo(false)}>
        <View style={{ paddingHorizontal: 20, gap: 14 }}>
          <Text style={{ fontSize: 22, fontFamily: fonts.bold, color: colors.text }}>{t('refHowTitle')}</Text>
          {(['refHow1', 'refHow2', 'refHow3'] as const).map((k, i) => (
            <View key={k} style={{ flexDirection: 'row', gap: 12, alignItems: 'flex-start' }}>
              <View style={{ width: 28, height: 28, borderRadius: 14, backgroundColor: colors.text, alignItems: 'center', justifyContent: 'center' }}>
                <Text style={{ fontSize: 14, fontFamily: fonts.bold, color: colors.bg }}>{i + 1}</Text>
              </View>
              <Text style={{ flex: 1, fontSize: 15.5, lineHeight: 22, color: colors.text }}>{t(k)}</Text>
            </View>
          ))}
          <View style={{ borderRadius: 16, backgroundColor: colors.surface2, paddingHorizontal: 16, paddingVertical: 4 }}>
            {REF_TIERS.map((x, i) => {
              const done = activeFriends >= x.friends;
              return (
                <View key={x.friends} style={{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 12, borderTopWidth: i > 0 ? 1 : 0, borderTopColor: colors.border }}>
                  {/* Le palier (nombre d'amis) en pastille, puis l'avantage sur toute la largeur et le taux payé dessous. */}
                  <View accessibilityLabel={fill(t('refFriendsN'), { n: x.friends })} style={{ minWidth: 44, height: 32, paddingHorizontal: 8, borderRadius: 16, backgroundColor: done ? colors.text : colors.surface1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 4 }}>
                    <Text style={{ fontSize: 14, fontFamily: fonts.bold, color: done ? colors.bg : colors.text }}>{x.friends}</Text>
                    <Icon name="profile" size={13} color={done ? colors.bg : colors.textSecondary} />
                  </View>
                  <View style={{ flex: 1, minWidth: 0 }}>
                    <Text style={{ fontSize: 15, lineHeight: 20, fontFamily: fonts.semibold, color: colors.text }}>{t(x.labelKey)}</Text>
                    {x.bps !== undefined ? <Text style={{ fontSize: 13.5, lineHeight: 18, color: colors.textSecondary, fontVariant: ['tabular-nums'] }}>{`${fmtBps(x.bps)}`}</Text> : null}
                  </View>
                  {done ? <Icon name="check" size={18} color={colors.text} /> : null}
                </View>
              );
            })}
          </View>
          <Text style={{ fontSize: 13, lineHeight: 19, color: colors.textSecondary }}>{t('refFine')}</Text>
        </View>
      </Sheet>

      {/* Mes amis : adresses masquées par le relais, actif dès 20 $ de swaps. */}
      <Sheet visible={friendsOpen} onClose={() => setFriendsOpen(false)}>
        <View style={{ paddingHorizontal: 20, gap: 12 }}>
          <Text style={{ fontSize: 22, fontFamily: fonts.bold, color: colors.text }}>{t('refFriendsTitle')}</Text>
          <ScrollView style={{ maxHeight: 360 }}>
            {friends.map((f, i) => (
              <View key={`${f.address}-${f.since}`} style={{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 12, borderTopWidth: i > 0 ? 1 : 0, borderTopColor: colors.border }}>
                <View style={{ width: 36, height: 36, borderRadius: 18, backgroundColor: f.active ? colors.text : colors.surface2, alignItems: 'center', justifyContent: 'center' }}>
                  <Icon name={f.active ? 'check' : 'profile'} size={16} color={f.active ? colors.bg : colors.textSecondary} />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={{ fontSize: 15.5, fontFamily: fonts.semibold, color: colors.text, fontVariant: ['tabular-nums'] }}>{f.address}</Text>
                  <Text style={{ fontSize: 13, color: colors.textSecondary }}>{new Date(f.since).toLocaleDateString()}</Text>
                </View>
                <Text style={{ fontSize: 13.5, fontFamily: fonts.semibold, color: f.active ? colors.text : colors.textSecondary }}>{f.active ? t('refFriendActive') : t('refFriendPending')}</Text>
              </View>
            ))}
          </ScrollView>
          <Text style={{ fontSize: 13, lineHeight: 19, color: colors.textSecondary }}>{t('refFriendsHint')}</Text>
        </View>
      </Sheet>

      {/* QR du lien, à faire scanner. */}
      <Sheet visible={qr} onClose={() => setQr(false)}>
        <View style={{ alignItems: 'center', gap: 14, paddingHorizontal: 20, paddingBottom: 6 }}>
          <View style={{ padding: 18, backgroundColor: '#FFFFFF', borderRadius: 18, borderWidth: 1, borderColor: colors.border }}>
            {link ? <QRCode value={link} size={220} ecl="H" backgroundColor="#FFFFFF" color="#000000" /> : null}
            <View pointerEvents="none" style={{ position: 'absolute', left: 0, right: 0, top: 0, bottom: 0, alignItems: 'center', justifyContent: 'center' }}>
              <View style={{ backgroundColor: '#FFFFFF', borderRadius: 16, padding: 6 }}><KalyxLogo size={44} color="#000000" /></View>
            </View>
          </View>
          <Text style={{ fontSize: 26, fontFamily: fonts.bold, letterSpacing: 3, color: colors.text }}>{code}</Text>
        </View>
      </Sheet>

      {/* Saisie d'un code reçu d'un ami. */}
      <Sheet visible={entry} onClose={() => setEntry(false)}>
        <View style={{ paddingHorizontal: 20, gap: 14 }}>
          <Text style={{ fontSize: 22, fontFamily: fonts.bold, color: colors.text }}>{t('refEnterCode')}</Text>
          <TextInput
            value={input}
            onChangeText={(v) => { const n = normalizeCode(v); setInput(n.startsWith('KP') ? n.slice(0, 18) : n.slice(0, REF_CODE_LEN)); setError(null); }}
            autoCapitalize="characters"
            autoCorrect={false}
            autoFocus
            placeholder={t('refCodePlaceholder')}
            placeholderTextColor={colors.textTertiary}
            onSubmitEditing={() => void submit()}
            style={[{ height: 62, borderRadius: 14, backgroundColor: colors.surface2, paddingHorizontal: 20, fontSize: 22, letterSpacing: 4, fontFamily: fonts.bold, color: colors.text, borderWidth: 1, borderColor: error ? colors.danger : 'transparent' }, Platform.OS === 'web' ? ({ outlineStyle: 'none' } as object) : null]}
          />
          {error ? <Text style={{ fontSize: 14, color: colors.danger }}>{error}</Text> : null}
          <Button label={t('refValidate')} onPress={() => void submit()} loading={busy} disabled={(input.length !== REF_CODE_LEN && !isPartnerCode(input)) || busy} />
        </View>
      </Sheet>

      {/* Merci. */}
      <Sheet visible={!!thanks} onClose={() => setThanks(null)}>
        <View style={{ alignItems: 'center', gap: 12, paddingHorizontal: 24, paddingTop: 6 }}>
          <View style={{ width: 72, height: 72, borderRadius: 36, backgroundColor: colors.text, alignItems: 'center', justifyContent: 'center' }}>
            <Icon name="gift" size={32} color={colors.bg} />
          </View>
          <Text style={{ fontSize: 24, fontFamily: fonts.bold, color: colors.text, textAlign: 'center' }}>{fill(t('refThanksTitle'), { code: thanks ?? '' })}</Text>
          <Text style={{ fontSize: 15.5, lineHeight: 22, color: colors.textSecondary, textAlign: 'center' }}>{t('refThanksBody')}</Text>
          <Button label={t('refThanksCta')} onPress={() => setThanks(null)} style={{ alignSelf: 'stretch', marginTop: 6 }} />
        </View>
      </Sheet>

      <ConfirmUnlock
        visible={!!linkCode}
        title={t('refEnterCode')}
        perform={async (unlock) => {
          if (!linkCode) return;
          try {
            await linkWallets(unlock, stored?.evmAddress, stored?.solAddress);
          } catch (e) {
            // Code PIN faux ou biométrie refusée : la fenêtre de déverrouillage gère. Un lien raté n'empêche pas le code.
            if (isWalletError(e) && ['WRONG_PIN', 'BIOMETRIC_REFUSED', 'BIOMETRIC_NOT_SET'].includes(e.code)) throw e;
          }
          finishRedeem(linkCode, await redeem(linkCode));
        }}
        onDone={() => setLinkCode(null)}
        onCancel={() => setLinkCode(null)}
      />

      {/* Code d'inscription partenaire : le wallet le signe (déverrouillage), le relais vérifie qu'il est neuf. */}
      <ConfirmUnlock
        visible={!!partnerCode}
        title={t('partnerTitle')}
        perform={async (unlock) => {
          if (!partnerCode) return;
          let err: PartnerError | null;
          try {
            err = await enrollPartner(unlock, partnerCode, address);
          } catch (e) {
            // Code PIN faux ou biométrie refusée : la fenêtre de déverrouillage gère.
            if (isWalletError(e) && ['WRONG_PIN', 'BIOMETRIC_REFUSED', 'BIOMETRIC_NOT_SET'].includes(e.code)) throw e;
            err = 'network';
          }
          if (err) {
            haptic.error();
            const key = { code: 'partnerErrCode', new: 'partnerErrNew', wait: 'partnerErrWait', network: 'refErrNetwork' } as const;
            setError(t(key[err]));
            return;
          }
          // Le partenaire lie aussi son adresse Solana : le relevé de fin de mois en a besoin pour vérifier sur la chaîne
          // qu'il n'a jamais financé un filleul. Un lien raté n'empêche pas l'inscription.
          try {
            await linkWallets(unlock, stored?.evmAddress, stored?.solAddress);
          } catch {
            /* sans effet sur l'inscription */
          }
          haptic.success();
          setEntry(false);
          setInput('');
          toast.success(t('partnerDone'));
        }}
        onDone={() => setPartnerCode(null)}
        onCancel={() => setPartnerCode(null)}
      />
    </>
  );
}
