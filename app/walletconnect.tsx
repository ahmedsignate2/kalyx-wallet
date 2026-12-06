import { ScreenHeader, Pressable as KPressable, Button, Screen, Text as KText } from '../ui/kit';
import { Pulse, Rise } from '../ui/nova';
import { HeadRound } from '../ui/TabHeader';
import { Icon } from '../ui/icon';
import { fontFamily } from '../ui/tokens';
import { DappLogo } from '../ui/browser/DappTile';
import { useEffect, useState } from 'react';
import { View, Text, TextInput, Platform } from 'react-native';
import { router } from 'expo-router';
import * as Clipboard from 'expo-clipboard';
import { fonts, spacing, useTheme, fontSize, radii } from '../ui/theme';
import { useWalletConnect, isKalyxExtensionSession, isKalyxWebSession, type WcSession } from '../lib/walletconnect';
import { presenceOf, type Presence } from '../lib/wcPresence';
import { useTonConnect } from '../lib/tonconnect/store';
import { looksLikeTonConnect } from '../src/domain/tonconnect/connectLink';
import { useDappActivity, type SigKind } from '../lib/dappActivity';
import { toast } from '../lib/toast';
import { useT } from '../lib/settingsStore';

export default function WalletConnectScreen() {
  const { colors } = useTheme();
  const t = useT();
  const SIG_LABEL: Record<SigKind, string> = { sign: t('sigMessage'), typedData: t('sigTypedData'), tx: t('sigTx') };
  const ago = (ts: number): string => {
    const s = Math.floor((Date.now() - ts) / 1000);
    if (s < 60) return t('justNow');
    if (s < 3600) return t('minsAgo').replace('{n}', String(Math.floor(s / 60)));
    if (s < 86400) return t('hoursAgo').replace('{n}', String(Math.floor(s / 3600)));
    return new Date(ts).toLocaleDateString(undefined, { day: '2-digit', month: 'short' });
  };
  const configured = useWalletConnect((s) => s.configured);
  const ready = useWalletConnect((s) => s.ready);
  const sessions = useWalletConnect((s) => s.sessions);
  const pair = useWalletConnect((s) => s.pair);
  const disconnect = useWalletConnect((s) => s.disconnect);
  const disconnectAll = useWalletConnect((s) => s.disconnectAll);
  const presence = useWalletConnect((s) => s.presence);
  const checking = useWalletConnect((s) => s.checking);
  const checkPresence = useWalletConnect((s) => s.checkPresence);
  // À l'ouverture : chaque connexion est sondée (une réponse = elle est vraiment là).
  useEffect(() => { if (ready) void checkPresence(); }, [ready, sessions.length, checkPresence]);
  // Les « il y a 3 min » avancent tant que l'écran est ouvert.
  const [, tick] = useState(0);
  useEffect(() => { const id = setInterval(() => tick((n) => n + 1), 30_000); return () => clearInterval(id); }, []);

  const connections = useDappActivity((s) => s.connections);
  const signatures = useDappActivity((s) => s.signatures);
  const removeConnection = useDappActivity((s) => s.removeConnection);
  const loadActivity = useDappActivity((s) => s.load);
  useEffect(() => { loadActivity(); }, [loadActivity]);

  const tonSessions = useTonConnect((s) => s.sessions);
  const openTonLink = useTonConnect((s) => s.openLink);
  const disconnectTon = useTonConnect((s) => s.disconnect);

  const [uri, setUri] = useState('');
  const [busy, setBusy] = useState(false);

  if (!configured) {
    return (
      <Screen layout="form">
      <ScreenHeader />
        <KText variant="heading">WalletConnect</KText>
        <KText variant="label">{t('wcNotConfigured')}</KText>
      </Screen>
    );
  }

  const onConnect = async () => {
    // Un lien TON Connect collé ici part vers son propre flux (ui/TonConnectHost).
    if (looksLikeTonConnect(uri)) {
      setBusy(true);
      const err = await openTonLink(uri).finally(() => setBusy(false));
      if (err) toast.error(t('connectionFailed'), t(err as never));
      else setUri('');
      return;
    }
    if (!uri.trim().startsWith('wc:')) {
      toast.error(t('invalidUri'), t('pasteWcLink'));
      return;
    }
    setBusy(true);
    try {
      await pair(uri);
      setUri('');
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      if (/expired/i.test(msg)) {
        toast.error(t('linkExpired'), t('linkExpiredBody'));
      } else {
        toast.error(t('connectionFailed'), t('linkUnusable'));
      }
      setUri('');
    } finally {
      setBusy(false);
    }
  };

  const onPaste = async () => setUri(await Clipboard.getStringAsync());

  const nothing = sessions.length === 0 && tonSessions.length === 0 && connections.length === 0 && signatures.length === 0;
  /** Titre de section (comme « Récents » d'Envoyer), avec ses actions à droite. */
  const SectionHead = ({ title, right }: { title: string; right?: React.ReactNode }) => (
    <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginTop: spacing(1) }}>
      <Text style={{ fontSize: 15, fontFamily: fontFamily.bold, color: colors.textSecondary }}>{title}</Text>
      {right ? <View style={{ flexDirection: 'row', gap: spacing(2) }}>{right}</View> : null}
    </View>
  );
  const Empty = ({ label }: { label: string }) => <Text style={{ fontSize: 14.5, color: colors.textSecondary }}>{label}</Text>;
  /** Groupe arrondi (comme les Réglages) : les lignes d'une même section. */
  const Group = ({ children }: { children: React.ReactNode }) => (
    <View style={{ borderRadius: 16, backgroundColor: colors.surface1, borderWidth: 1, borderColor: colors.border, paddingHorizontal: 14 }}>{children}</View>
  );

  return (
    <Screen layout="form" scroll scene="none">
      {/* En-tête commun (Envoyer, Recevoir, Swap, Acheter) : retour, titre centré, scanner à droite. */}
      <View style={{ height: 56, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
        <HeadRound icon="back" label={t('back')} onPress={() => (router.canGoBack() ? router.back() : router.replace('/home'))} />
        <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75} style={{ position: 'absolute', left: 60, right: 60, textAlign: 'center', fontSize: 21, lineHeight: 28, fontFamily: fontFamily.bold, color: colors.text }}>WalletConnect</Text>
        <HeadRound icon="scan" label={t('scanQr')} onPress={() => router.push('/scan')} />
      </View>

      {/* Le lien, comme le champ « À » d'Envoyer : saisie libre et COLLER. */}
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 60, paddingLeft: 18, paddingRight: 8, borderRadius: 30, backgroundColor: colors.surface1, borderWidth: 1, borderColor: uri ? colors.text : colors.border }}>
        <Icon name="walletconnect" size={22} color={colors.text} />
        <TextInput value={uri} onChangeText={setUri} placeholder="wc:…" placeholderTextColor={colors.textTertiary} autoCapitalize="none" autoCorrect={false} accessibilityLabel={t('wcLink')} style={[{ flex: 1, minWidth: 0, color: colors.text, fontSize: 16, fontFamily: fontFamily.medium, paddingVertical: 12 }, Platform.OS === 'web' ? ({ outlineStyle: 'none' } as object) : null]} />
        {uri ? (
          <KPressable onPress={() => setUri('')} haptic="light" accessibilityRole="button" accessibilityLabel={t('close')} style={{ width: 40, height: 40, alignItems: 'center', justifyContent: 'center' }}>
            <Icon name="close" size={18} color={colors.text} />
          </KPressable>
        ) : (
          <KPressable onPress={onPaste} haptic="light" accessibilityRole="button" accessibilityLabel={t('paste')} style={{ height: 44, paddingHorizontal: 16, borderRadius: 22, backgroundColor: colors.surface3, alignItems: 'center', justifyContent: 'center' }}>
            <Text style={{ fontSize: 14.5, fontFamily: fontFamily.bold, color: colors.text }}>{t('chipPaste')}</Text>
          </KPressable>
        )}
      </View>
      {uri ? (
        <Button label={busy ? t('connecting') : t('connect')} loading={busy || !ready} onPress={onConnect} />
      ) : (
        <>
          {/* Scanner, en ligne avec son icône (comme Envoyer). */}
          <KPressable noScale onPress={() => router.push('/scan')} accessibilityRole="button" accessibilityLabel={t('scanQr')} style={{ flexDirection: 'row', alignItems: 'center', gap: 14, minHeight: 64 }}>
            <View style={{ width: 52, height: 52, borderRadius: 26, backgroundColor: colors.surface2, alignItems: 'center', justifyContent: 'center' }}>
              <Icon name="scan" size={22} color={colors.text} />
            </View>
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text style={{ fontSize: 17, fontFamily: fontFamily.bold, color: colors.text }}>{t('scanQr')}</Text>
              <Text numberOfLines={2} style={{ fontSize: 14, color: colors.textSecondary }}>{t('wcIntro')}</Text>
            </View>
          </KPressable>
        </>
      )}

      {nothing ? (
        /* Rien de connecté : un seul état vide, centré dans l'espace libre (au lieu de trois sections vides). */
        <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', gap: 12, paddingVertical: spacing(4) }}>
          <View style={{ width: 88, height: 88, borderRadius: 44, backgroundColor: colors.surface1, borderWidth: 1, borderColor: colors.border, alignItems: 'center', justifyContent: 'center' }}>
            <Icon name="walletconnect" size={38} color={colors.text} />
          </View>
          <Text style={{ fontSize: 20, fontFamily: fontFamily.bold, color: colors.text, textAlign: 'center' }}>{t('wcNothingTitle')}</Text>
          <Text style={{ fontSize: 15, lineHeight: 22, color: colors.textSecondary, textAlign: 'center', maxWidth: 320 }}>{t('wcNothingBody')}</Text>
        </View>
      ) : (<>
      <SectionHead
        title={t('wcSessions')}
        right={<>
          {sessions.length > 0 ? <Text onPress={() => void checkPresence()} accessibilityRole="button" style={{ color: colors.text, fontFamily: fontFamily.semibold, fontSize: 14 }}>{t('wcCheck')}</Text> : null}
          {sessions.length > 1 ? <Text onPress={() => disconnectAll()} accessibilityRole="button" style={{ color: colors.danger, fontFamily: fontFamily.semibold, fontSize: 14 }}>{t('disconnectAll')}</Text> : null}
        </>}
      />
      {sessions.length === 0 ? (
        <Empty label={t('noWcSessions')} />
      ) : (
        <>
          <Group>
            {sessions.map((s, i) => (
              <Rise key={s.topic}>
                <WcSessionRow s={s} first={i === 0} lastSeen={presence[s.topic]} checking={checking.includes(s.topic)} ago={ago} onDisconnect={() => void disconnect(s.topic)} />
              </Rise>
            ))}
          </Group>
          <Text style={{ fontSize: 13, lineHeight: 18, color: colors.textSecondary }}>{t('wcPresHow')}</Text>
        </>
      )}

      {/* Apps TON connectées par TON Connect */}
      <SectionHead title={t('tcConnectedApps')} />
      {tonSessions.length === 0 ? (
        <Empty label={t('tcNoApps')} />
      ) : (
        <Group>
          {tonSessions.map((s, i) => (
            <Row key={s.clientId} first={i === 0} logo={<SessionLogo url={s.manifest.url} />} title={s.manifest.name} sub={s.manifest.url.replace(/^https:\/\//, '')} action={<DangerPill label={t('tcDisconnect')} onPress={() => void disconnectTon(s.clientId)} />} />
          ))}
        </Group>
      )}

      {/* dApps connectées via le navigateur intégré */}
      <SectionHead title={t('browserDapps')} />
      {connections.length === 0 ? (
        <Empty label={t('noBrowserDapps')} />
      ) : (
        <Group>
          {connections.map((c, i) => (
            <Row key={c.host} first={i === 0} logo={<SessionLogo url={`https://${c.host}`} />} title={c.title || c.host} sub={`${c.host} · ${ago(c.at)}`} action={<DangerPill label={t('forget')} onPress={() => removeConnection(c.host)} />} />
          ))}
        </Group>
      )}

      {/* Journal des signatures/transactions (navigateur) */}
      {signatures.length > 0 ? (
        <>
          <SectionHead title={t('recentSignatures')} />
          <Group>
            {signatures.slice(0, 20).map((s, i) => (
              <View key={i} style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', minHeight: 60, borderTopWidth: i > 0 ? 1 : 0, borderTopColor: colors.border }}>
                <View style={{ flex: 1 }}>
                  <Text style={{ fontSize: 15.5, fontFamily: fontFamily.semibold, color: colors.text }} numberOfLines={1}>{SIG_LABEL[s.kind]}</Text>
                  <Text style={{ fontSize: 13.5, color: colors.textSecondary }} numberOfLines={1}>{s.host}</Text>
                </View>
                <Text style={{ color: colors.textSecondary, fontSize: 13 }}>{ago(s.at)}</Text>
              </View>
            ))}
          </Group>
        </>
      ) : null}
      </>)}
    </Screen>
  );
}

/** Ligne d'une connexion : logo, nom, détail, action à droite. */
function Row({ logo, title, sub, action, first, status, statusColor }: { logo: React.ReactNode; title: string; sub: string; action: React.ReactNode; first?: boolean; status?: string; statusColor?: string }) {
  const { colors } = useTheme();
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 76, paddingVertical: 10, borderTopWidth: first ? 0 : 1, borderTopColor: colors.border }}>
      {logo}
      <View style={{ flex: 1, minWidth: 0, gap: 1 }}>
        <Text style={{ fontSize: 16.5, fontFamily: fontFamily.bold, color: colors.text }} numberOfLines={1}>{title}</Text>
        {status ? <Text numberOfLines={1} style={{ color: statusColor ?? colors.textSecondary, fontFamily: fontFamily.semibold, fontSize: 13.5 }}>{status}</Text> : null}
        <Text style={{ fontSize: 13.5, color: colors.textSecondary }} numberOfLines={1}>{sub}</Text>
      </View>
      {action}
    </View>
  );
}

/**
 * Une connexion WalletConnect, avec son état RÉEL : le point vert ne s'allume
 * que si l'autre côté a répondu il y a peu ; sinon, la date de son dernier
 * signe de vie, et pour l'extension Kalyx silencieuse, ce que ça veut dire.
 */
function WcSessionRow({ s, first, lastSeen, checking, ago, onDisconnect }: { s: WcSession; first?: boolean; lastSeen?: number; checking: boolean; ago: (ts: number) => string; onDisconnect: () => void }) {
  const { colors } = useTheme();
  const t = useT();
  const ext = isKalyxExtensionSession(s);
  const webDash = isKalyxWebSession(s);
  const state = presenceOf(lastSeen);
  const days = lastSeen ? Math.floor((Date.now() - lastSeen) / 86_400_000) : 0;
  const status = checking && state !== 'online'
    ? t('wcPresChecking')
    : state === 'online'
      ? t('wcPresOnline')
      : state === 'recent'
        ? t('wcPresSeen').replace('{ago}', ago(lastSeen!))
        : state === 'silent'
          ? t('wcPresSilent').replace('{n}', String(Math.max(1, days)))
          : t('wcPresUnknown');
  const left = s.expiry ? s.expiry - Date.now() : 0;
  const expires = left <= 0 ? '' : left < 86_400_000 ? t('wcExpiresHours').replace('{n}', String(Math.max(1, Math.ceil(left / 3_600_000)))) : t('wcExpiresDays').replace('{n}', String(Math.ceil(left / 86_400_000)));
  const host = s.url.replace(/^https?:\/\//, '').replace(/\/$/, '');
  const tone = state === 'online' ? colors.up : state === 'recent' ? colors.warning : colors.textSecondary;
  return (
    <View>
      <Row first={first} logo={<SessionLogo url={s.url} presence={state} />} title={ext ? t('wcExtBadge') : webDash ? t('wcWebBadge') : s.name} status={status} statusColor={tone} sub={[host, expires].filter(Boolean).join(' · ')} action={<DangerPill label={t('disconnect')} onPress={onDisconnect} />} />
      {ext && (state === 'silent' || state === 'unknown') && !checking ? <Text style={{ fontSize: 13, lineHeight: 18, color: colors.textSecondary, paddingBottom: 12 }}>{t('wcExtSilentHint')}</Text> : null}
    </View>
  );
}

/** Logo du site + point d'état : vert qui pulse (répond), ambre (vu récemment), gris (silencieux). Sans `presence` : connexion du navigateur ou TON, toujours locale. */
function SessionLogo({ url, presence }: { url: string; presence?: Presence }) {
  const { colors } = useTheme();
  let host = '';
  try { host = new URL(url).host; } catch { host = url.replace(/^https?:\/\//, '').split('/')[0]; }
  return (
    <View style={{ width: 52, height: 52, borderRadius: radii.full, backgroundColor: colors.surface2, alignItems: 'center', justifyContent: 'center' }}>
      <DappLogo host={host} size={34} />
      <View style={{ position: 'absolute', right: -1, bottom: -1, padding: 2, borderRadius: radii.sm, backgroundColor: colors.surface1 }}>
        {!presence || presence === 'online' ? (
          <Pulse size={8} color={colors.up} />
        ) : (
          <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: presence === 'recent' ? colors.warning : colors.textTertiary ?? colors.textSecondary }} />
        )}
      </View>
    </View>
  );
}

/** Action destructrice, en pilule rouge discrète (et non un simple texte). */
function DangerPill({ label, onPress }: { label: string; onPress: () => void }) {
  const { colors } = useTheme();
  return (
    <KPressable onPress={onPress} haptic="light" accessibilityLabel={label} style={{ paddingHorizontal: 12, height: 34, borderRadius: radii.full, justifyContent: 'center', backgroundColor: 'rgba(255,77,94,0.10)' }}>
      <Text style={{ color: colors.danger, fontFamily: fonts.semibold, fontSize: fontSize.sm }}>{label}</Text>
    </KPressable>
  );
}
