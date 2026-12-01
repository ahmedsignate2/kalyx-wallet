/**
 * Bienvenue (§4.9) — le premier contact, et le seul écran orchestré de l'app.
 *
 * C'est aussi l'OUVERTURE de l'app au premier lancement : aucun splash ne le
 * précède (app/_layout.tsx), donc la séquence complète se joue ici, d'un seul
 * tenant, en ~2,2 s. D'abord la cérémonie, seule à l'écran et en grand : le
 * noyau s'allume, les seize rayons en jaillissent un par un au ressort, dans le
 * CIEL de l'accueil (le paysage à l'heure de l'utilisateur) : dès le premier
 * écran, on est dans le monde de Kalyx. Puis, SEULEMENT ensuite, le logo se pose pendant que le
 * nom puis la baseline montent, les trois repères arrivent en décalé, enfin les actions. ~900 ms au total, et
 * surtout NON BLOQUANT : chaque élément est touchable dès qu'il est visible.
 *
 * Consentement : la case reste obligatoire (protection juridique — clause de
 * non-garde, fourniture « en l'état », irréversibilité, cf. lib/legalText.ts),
 * mais les boutons ne sont plus grisés. Toucher « Créer un wallet » sans avoir
 * coché fait trembler la case : on montre ce qui manque au lieu d'offrir un
 * écran mort au tout premier contact.
 */
import { useCallback, useEffect, useState } from 'react';
import { View, useWindowDimensions } from 'react-native';
import { router, Stack, useFocusEffect } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Animated, { Easing, useAnimatedStyle, useSharedValue, withDelay, withTiming, useReducedMotion } from 'react-native-reanimated';
import { StatusBar } from 'expo-status-bar';
import { Text, Button, Pressable, Checkbox, Pressable as KPressable } from '../ui/kit';
import { KalyxLogo, KalyxLogoIgnite } from '../ui/KalyxLogo';
import { Icon, type IconName } from '../ui/icon';
import { useTheme } from '../ui/theme';
import { space, SCREEN_MARGIN, fontSize, fontFamily, radii, type ActionTint } from '../ui/tokens';
import { useSkyPhase } from '../ui/sky';
import { useWallet } from '../lib/walletStore';
import { useT } from '../lib/settingsStore';
import { haptic } from '../lib/haptics';
import { isDriveConfigured } from '../lib/googleDrive';

/** Rythme de l'entrée, en millisecondes depuis l'ouverture de l'écran. */
/*
 * Partition de l'ouverture, en millisecondes.
 *
 * L'allumage passe D'ABORD, en grand : 16 rayons qui jaillissent l'un après
 * l'autre (80 + 15 × 32 ≈ 560 ms de cascade, ~950 ms ressorts compris). C'est
 * la cérémonie, et elle doit occuper l'écran seule — un logo de 84 px qui
 * s'allume, personne ne le voit. Il monte donc à ~1,45× le temps de brûler,
 * puis se pose pendant que le nom arrive : le geste sert de transition au lieu
 * d'être suivi d'une coupure.
 */
const IGNITE = { delay: 110, stagger: 44 } as const;
const BEAT = { logo: 0, name: 1180, tagline: 1360, props: 1520, actions: 1860 } as const;
/** Échelle du logo pendant la cérémonie, avant qu'il ne se pose à 1. */
const CEREMONY_SCALE = 1.45;
/** Décalage entre deux arguments (seule cascade autorisée, cf. doctrine §2). */
const STAGGER = 95;

/** Un argument, avec son propre décalage d'entrée. */
function Argument({ icon, tint, title, sub, delay, reduced }: { icon: IconName; tint: ActionTint; title: string; sub: string; delay: number; reduced: boolean }) {
  const { colors } = useTheme();
  void tint;
  const v = useSharedValue(reduced ? 1 : 0);
  useEffect(() => {
    if (reduced) { v.value = 1; return; }
    v.value = withDelay(delay, withTiming(1, { duration: 600, easing: Easing.out(Easing.cubic) }));
  }, [v, delay, reduced]);
  const style = useAnimatedStyle(() => ({ opacity: v.value, transform: [{ translateY: (1 - v.value) * 14 }] }));
  return (
    <Animated.View style={[{ flexDirection: 'row', alignItems: 'center', gap: 12 }, style]}>
      {/* Style A (2026-12) : carré neutre, icône à la couleur du texte. */}
      <View style={{ width: 34, height: 34, borderRadius: 11, backgroundColor: colors.surface2, alignItems: 'center', justifyContent: 'center' }}>
        <Icon name={icon} size={18} color={colors.text} />
      </View>
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text numberOfLines={1} style={{ fontSize: 14.5, lineHeight: 19, fontFamily: fontFamily.bold, color: colors.text }}>{title}</Text>
        <Text numberOfLines={1} style={{ fontSize: 12.5, lineHeight: 17, color: colors.textSecondary }}>{sub}</Text>
      </View>
    </Animated.View>
  );
}

export default function Welcome() {
  const { colors, mode } = useTheme();
  const insets = useSafeAreaInsets();
  const { width: winW, height: winH } = useWindowDimensions();
  /** Bas du ciel (mesuré) : la feuille des actions monte dessus. */
  const [heroH, setHeroH] = useState(0);
  const phase = useSkyPhase();
  /*
   * Barre d'état claire sur le ciel, SEULEMENT tant que l'écran est affiché :
   * resté monté sous l'écran suivant, son <StatusBar> (le dernier monté gagne)
   * aurait laissé des icônes blanches sur le Crème.
   */
  const [focused, setFocused] = useState(true);
  useFocusEffect(useCallback(() => { setFocused(true); return () => setFocused(false); }, []));

  const t = useT();
  const reduced = useReducedMotion();
  const newDraft = useWallet((s) => s.newDraft);
  const [agreed, setAgreed] = useState(false);
  /** Incrémenté pour faire trembler la case quand on tente d'avancer sans elle. */
  const [nudge, setNudge] = useState(0);

  const logo = useSharedValue(reduced ? 1 : 0);
  /** 1 = le logo a fini de brûler et s'est posé à sa taille définitive. */
  const settle = useSharedValue(reduced ? 1 : 0);
  const name = useSharedValue(reduced ? 1 : 0);
  const tagline = useSharedValue(reduced ? 1 : 0);
  const actions = useSharedValue(reduced ? 1 : 0);
  /** Respiration continue du bouton principal : la seule chose qui appelle au tap. */
  const cta = useSharedValue(1);

  useEffect(() => {
    if (reduced) return;
    /*
     * SANS REBOND. Les ressorts dépassaient leur cible (le logo, le nom, les
     * actions) : à l'écran, tout sautillait. Des courbes qui décélèrent sans
     * dépasser gardent la douceur et retirent le sautillement.
     */
    const calm = (ms: number) => ({ duration: ms, easing: Easing.out(Easing.cubic) });
    logo.value = withDelay(BEAT.logo, withTiming(1, calm(900)));
    // Le logo se pose au moment exact où le nom monte : une seule transition.
    settle.value = withDelay(BEAT.name, withTiming(1, calm(700)));
    name.value = withDelay(BEAT.name, withTiming(1, calm(600)));
    tagline.value = withDelay(BEAT.tagline, withTiming(1, calm(600)));
    actions.value = withDelay(BEAT.actions, withTiming(1, calm(600)));
    // Rainbow fait pulser son CTA en continu (1,02 ↔ 0,98). On garde l'idée
    // mais deux fois plus discrète : à cette échelle on ne la voit pas, on la
    // ressent — et elle ne concurrence pas la respiration du halo.
  }, [logo, settle, name, tagline, actions, cta, reduced]);

  /** Tap n'importe où : on saute la mise en scène (elle ne bloquait déjà rien). */
  const skip = () => { logo.value = 1; settle.value = 1; name.value = 1; tagline.value = 1; actions.value = 1; };

  // La cérémonie : halo ET logo tenus ensemble, en grand, puis posés d'un bloc.
  const ceremonyStyle = useAnimatedStyle(() => ({ transform: [{ scale: CEREMONY_SCALE - settle.value * (CEREMONY_SCALE - 1) }] }));
  // « Punch » emprunté à Rainbow : le bloc dépasse légèrement sa taille finale
  // puis se pose au ressort. C'est ce dépassement qui donne la sensation de
  // matière ; un simple fondu fait plat.
  const nameStyle = useAnimatedStyle(() => ({ opacity: name.value, transform: [{ translateY: (1 - name.value) * 10 }] }));
  const taglineStyle = useAnimatedStyle(() => ({ opacity: tagline.value, transform: [{ translateY: (1 - tagline.value) * 10 }] }));
  const actionsStyle = useAnimatedStyle(() => ({ opacity: actions.value, transform: [{ translateY: (1 - actions.value) * 12 }] }));
  const ctaStyle = useAnimatedStyle(() => ({ transform: [{ scale: cta.value }] }));

  /** Les arguments ne s'affichent que s'il reste la place : les actions passent avant. */
  const showProps = winH >= 640;
  const PROPS: { icon: IconName; tint: ActionTint; title: string; sub: string }[] = [
    { icon: 'security', tint: 'send', title: t('propNonCustodial'), sub: t('propNonCustodialSub') },
    { icon: 'exchange', tint: 'swap', title: t('propSwap'), sub: t('propSwapSub') },
    { icon: 'nft', tint: 'receive', title: t('propTokens'), sub: t('propTokensSub') },
  ];

  /** Garde le consentement obligatoire, sans jamais présenter un bouton mort. */
  const guarded = (go: () => void) => () => {
    if (!agreed) { haptic.warning(); setNudge((n) => n + 1); return; }
    go();
  };

  return (
    <KPressable onPress={skip} noScale haptic="none" accessible={false} style={{ flex: 1, backgroundColor: colors.bg }}>
      <Stack.Screen options={{ headerShown: false }} />
      {/* Style A (2026-12) : fond uni noir ou blanc, plus de ciel. */}
      {focused ? <StatusBar style={mode === 'dark' ? 'light' : 'dark'} /> : null}
      <View style={{ flex: 1, paddingTop: insets.top + 14, paddingHorizontal: 24, paddingBottom: insets.bottom + 22 }}>
        {/* La marque, en petit, en haut à gauche. */}
        <Animated.View style={[{ flexDirection: 'row', alignItems: 'center', gap: 10 }, nameStyle]}>
          <KalyxLogo size={34} />
          <Text style={{ fontSize: 22, lineHeight: 28, fontFamily: fontFamily.bold, letterSpacing: -0.4, color: colors.text }}>Kalyx</Text>
        </Animated.View>
        {/*
          Au tout premier lancement, aucun splash ne précède cet écran : la
          bienvenue EST l'ouverture. Le grand soleil s'allume au centre, rayon
          par rayon, puis le titre et les actions montent.
        */}
        <View style={{ flex: 1, minHeight: 0, alignItems: 'center', justifyContent: 'center' }}>
          <Animated.View style={ceremonyStyle} pointerEvents="none">
            <KalyxLogoIgnite size={108} reduced={reduced} delay={IGNITE.delay} stagger={IGNITE.stagger} alive />
          </Animated.View>
        </View>
        <Animated.View style={taglineStyle}>
          <Text style={{ marginBottom: 16, fontSize: 31, lineHeight: 34, fontFamily: fontFamily.bold, letterSpacing: -1, color: colors.text }}>{t('tagline')}</Text>
        </Animated.View>
        {showProps ? (
          <View style={{ gap: 10, marginBottom: 16 }}>
            {PROPS.map((p, i) => (
              <Argument key={p.title} {...p} delay={BEAT.props + i * STAGGER} reduced={reduced} />
            ))}
          </View>
        ) : null}
        <Animated.View style={[{ gap: 9 }, actionsStyle]}>
          <Checkbox
            checked={agreed}
            onChange={setAgreed}
            shake={nudge}
            label={<Text style={{ fontSize: 12.5, lineHeight: 17, color: colors.textSecondary }}>{t('legalConsentLabel')}</Text>}
          />
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', columnGap: 16, rowGap: 2, marginLeft: 34, marginBottom: 4 }}>
            <Pressable onPress={() => router.push({ pathname: '/legal', params: { doc: 'terms' } })} noScale hitSlop={8}>
              <Text style={{ fontSize: 12.5, lineHeight: 17, fontFamily: fontFamily.bold, color: colors.text }}>{t('legalTermsOfService')}</Text>
            </Pressable>
            <Pressable onPress={() => router.push({ pathname: '/legal', params: { doc: 'privacy' } })} noScale hitSlop={8}>
              <Text style={{ fontSize: 12.5, lineHeight: 17, fontFamily: fontFamily.bold, color: colors.text }}>{t('legalPrivacyPolicy')}</Text>
            </Pressable>
          </View>
          <Animated.View style={ctaStyle}>
            <Button label={t('createWalletT')} onPress={guarded(() => { newDraft(128); router.push('/backup'); })} />
          </Animated.View>
          <Button label={t('havePhrase')} variant="outline" onPress={guarded(() => router.push('/import'))} />
          {isDriveConfigured() ? (
            <Pressable onPress={guarded(() => router.push('/restore-drive'))} noScale hitSlop={8} style={{ alignItems: 'center', paddingTop: 4 }}>
              <Text style={{ fontSize: 13.5, fontFamily: fontFamily.bold, color: colors.textSecondary }}>{t('driveRestore')}</Text>
            </Pressable>
          ) : null}
        </Animated.View>
      </View>
    </KPressable>
  );
}
