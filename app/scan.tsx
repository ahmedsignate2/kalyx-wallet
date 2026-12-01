/**
 * Scanner QR premium.
 *
 * Sécurité : le contenu scanné n'est JAMAIS exécuté directement. On l'analyse
 * (parseQr), on AFFICHE toujours ce qui a été lu, puis on agit seulement après
 * confirmation explicite. Adresses/URIs → écran Envoyer prérempli ; wc: → flow
 * WalletConnect ; URL → navigateur dApps (avec avertissement) ; sinon erreur.
 *
 * Le module caméra natif n'est actif qu'après un rebuild EAS : sans lui, on
 * bascule sur un repli « coller depuis le presse-papiers » (aucun crash).
 */
import { ScreenHeader, Pressable as KPressable, Button } from '../ui/kit';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useEffect, useRef, useState } from 'react';
import { View, Text, Animated, Easing, StyleSheet, Dimensions, Linking, Platform } from 'react-native';
import { Stack } from 'expo-router';
import * as Clipboard from 'expo-clipboard';
import * as FileSystem from 'expo-file-system/legacy';
import { requireOptionalNativeModule } from 'expo-modules-core';
import { NATIVE_MODULE } from '../lib/nativeModules';
import { Icon, type IconName } from '../ui/icon';
import { fonts, radii, spacing, useTheme, fontSize } from '../ui/theme';
import { toast } from '../lib/toast';
import { useT } from '../lib/settingsStore';
import { parseQr, describeQr, type QrResult } from '../src';
import { runQrIntent } from '../lib/paymentIntent';

// expo-camera est un MODULE NATIF : présent seulement après un rebuild EAS.
// On le charge de façon paresseuse ET gardée — un import statique planterait
// tout l'app au chargement si le natif est absent (ExpoCamera introuvable).
let cameraMod: typeof import('expo-camera') | null = null;
if (requireOptionalNativeModule(NATIVE_MODULE.camera)) {
  try {
    cameraMod = require('expo-camera');
  } catch {
    cameraMod = null;
  }
}
const CAMERA_OK = !!cameraMod;

/*
 * expo-image-picker est un MODULE NATIF, chargé comme la caméra : de façon
 * paresseuse et gardée. Sans lui — une installation antérieure au build qui
 * l'embarque — la lecture d'image se replie sur le presse-papiers au lieu de
 * faire tomber l'écran.
 *
 * Le nom vient de `lib/nativeModules.ts`, vérifié par un test contre le paquet
 * installé : écrit à la main « ExpoImagePicker » au lieu de
 * « ExponentImagePicker », la garde échouait sur TOUS les builds et le scanner
 * n'ouvrait jamais la galerie.
 */
let pickerMod: typeof import('expo-image-picker') | null = null;
if (requireOptionalNativeModule(NATIVE_MODULE.imagePicker)) {
  try {
    pickerMod = require('expo-image-picker');
  } catch {
    pickerMod = null;
  }
}

type ImageQrResult =
  | { kind: 'ok'; data: string }
  | { kind: 'no-image' }
  | { kind: 'no-qr' }
  | { kind: 'denied' }
  | { kind: 'unavailable' };

/**
 * Décode un QR dans un fichier image local.
 *
 * `expo-camera` sait le faire (`scanFromURLAsync`) : il n'y a jamais eu de
 * décodeur à écrire, seulement un moyen de désigner l'image.
 */
async function decodeQrFromFile(uri: string): Promise<ImageQrResult> {
  if (!cameraMod?.scanFromURLAsync) return { kind: 'unavailable' };
  try {
    const found = await cameraMod.scanFromURLAsync(uri, ['qr']);
    const first = found?.[0]?.data;
    return first ? { kind: 'ok', data: first } : { kind: 'no-qr' };
  } catch {
    return { kind: 'no-qr' };
  }
}

/**
 * Laisse l'utilisateur CHOISIR une image dans sa galerie, et y lit un QR.
 *
 * La version précédente lisait le presse-papiers : il fallait donc avoir pensé à
 * copier la capture d'écran avant, ce que personne ne fait. Choisir dans la
 * galerie est le geste attendu, et il passe par la demande d'autorisation
 * habituelle du système — avec son motif, déclaré dans `app.config.ts`, parce
 * qu'un « accès aux photos » sans raison est refusé à juste titre.
 *
 * Une seule image, lue une fois. Rien n'est copié ni conservé.
 */
async function pickQrFromGallery(): Promise<ImageQrResult> {
  if (!pickerMod) return { kind: 'unavailable' };
  /*
   * L'autorisation est demandée au moment du geste, pas au lancement : c'est la
   * recommandation d'Android, et c'est le seul moment où le motif est évident
   * pour l'utilisateur.
   *
   * Sauf sur iOS : depuis iOS 14, le sélecteur système (PHPicker) tourne hors
   * de l'app et ne demande AUCUNE autorisation. La réclamer quand même affichait
   * un « accès à toutes tes photos » inutile, et un refus bloquait le choix.
   */
  if (Platform.OS !== 'ios') {
    const perm = await pickerMod.requestMediaLibraryPermissionsAsync().catch(() => null);
    if (!perm?.granted) return { kind: 'denied' };
  }
  const res = await pickerMod
    .launchImageLibraryAsync({
      mediaTypes: ['images'],
      // Pas de recadrage : il pourrait couper le QR, et on ne veut pas éditer.
      allowsEditing: false,
      quality: 1,
      selectionLimit: 1,
    })
    .catch(() => null);
  const uri = res && !res.canceled ? res.assets?.[0]?.uri : undefined;
  // Annulation : ce n'est pas une erreur, l'utilisateur a changé d'avis.
  if (!uri) return { kind: 'no-image' };
  return decodeQrFromFile(uri);
}

/**
 * Repli : lit un QR dans une IMAGE du presse-papiers.
 *
 * Utile tant que le module natif de la galerie n'est pas embarqué, et pour qui
 * vient de copier une capture d'écran.
 *
 * L'image est écrite dans un fichier temporaire plutôt que passée en URI de
 * données : `scanFromURLAsync` attend une URL de fichier, et une URI de données
 * marche selon les plateformes. Le fichier est supprimé ensuite — une capture de
 * QR peut porter une demande de paiement, elle n'a rien à faire dans le cache.
 */
async function readQrFromClipboardImage(): Promise<ImageQrResult> {
  if (!cameraMod?.scanFromURLAsync) return { kind: 'unavailable' };
  const has = await Clipboard.hasImageAsync().catch(() => false);
  if (!has) return { kind: 'no-image' };
  const img = await Clipboard.getImageAsync({ format: 'png' }).catch(() => null);
  if (!img?.data) return { kind: 'no-image' };

  // `data` arrive préfixé « data:image/png;base64, » : on ne garde que la charge.
  const base64 = img.data.replace(/^data:image\/[a-z+]+;base64,/i, '');
  const path = `${FileSystem.cacheDirectory}kalyx-qr-scan.png`;
  try {
    await FileSystem.writeAsStringAsync(path, base64, { encoding: FileSystem.EncodingType.Base64 });
    return await decodeQrFromFile(path);
  } finally {
    // Sans attendre : l'échec d'un nettoyage ne doit pas retarder l'écran.
    void FileSystem.deleteAsync(path, { idempotent: true }).catch(() => {});
  }
}

/**
 * Lit un QR dans une image : la GALERIE d'abord, le presse-papiers en repli.
 *
 * L'ordre compte. Choisir dans la galerie est le geste que l'utilisateur attend ;
 * le presse-papiers ne sert que si le module natif n'est pas là.
 */
async function readQrFromImage(): Promise<ImageQrResult> {
  const picked = await pickQrFromGallery();
  if (picked.kind !== 'unavailable') return picked;
  return readQrFromClipboardImage();
}

export default function Scan() {
  return (
    <>
      <Stack.Screen options={{ headerShown: false }} />
      {CAMERA_OK ? <Scanner /> : <PasteOnly />}
    </>
  );
}

/**
 * Navigue selon le contenu scanné.
 *
 * Le mapping vit désormais dans `lib/paymentIntent` : les liens profonds
 * doivent se comporter EXACTEMENT comme le scanner, et deux copies de cette
 * logique finissaient toujours par diverger. Celle-ci avait déjà dérivé — elle
 * ne transmettait ni le contrat ERC-20 ni le mint SPL, donc une facture en
 * jeton atterrissait sur l'écran d'envoi de la pièce native.
 */
function useQrAction() {
  return (r: QrResult) => {
    void runQrIntent(r, { replace: true, fromScan: true });
  };
}

function Scanner() {
  // cameraMod est garanti non-null ici (Scanner n'est rendu que si CAMERA_OK).
  const { CameraView, useCameraPermissions } = cameraMod!;
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const t = useT();
  const [permission, requestPermission] = useCameraPermissions();
  const [result, setResult] = useState<QrResult | null>(null);
  const [torch, setTorch] = useState(false);
  const locked = useRef(false);
  const act = useQrAction();

  useEffect(() => {
    if (permission && !permission.granted && permission.canAskAgain) requestPermission();
  }, [permission, requestPermission]);

  const onScan = (raw: string) => {
    if (locked.current || !raw) return;
    locked.current = true;
    setResult(parseQr(raw));
  };
  const rescan = () => {
    locked.current = false;
    setResult(null);
  };
  const paste = async () => {
    const text = (await Clipboard.getStringAsync()).trim();
    if (!text) return toast.info(t('clipboardEmpty'));
    locked.current = true;
    setResult(parseQr(text));
  };
  /* Lire le QR d'une capture d'écran, sans avoir à le viser. */
  const fromImage = async () => {
    const r = await readQrFromImage();
    if (r.kind === 'denied') return toast.info(t('scanGalleryDenied'));
    if (r.kind === 'no-image') return toast.info(t('scanNoImage'));
    if (r.kind === 'no-qr' || r.kind === 'unavailable') return toast.info(t('scanNoQrInImage'));
    locked.current = true;
    setResult(parseQr(r.data));
  };

  if (!permission) return <View style={{ flex: 1, backgroundColor: '#000' }} />;

  if (!permission.granted) {
    return (
      <View style={[styles.center, { backgroundColor: colors.bg, padding: spacing(3) }]}>
        {/* Caméra refusée : sans en-tête, iOS (aucun retour système) laissait l'écran sans issue. */}
        <View style={{ position: 'absolute', top: insets.top, left: 12, right: 12 }}>
          <ScreenHeader title={t('scanQrTitle')} />
        </View>
        <Icon name="scan" size={48} color={colors.primary} />
        <Text style={{ color: colors.text, fontFamily: fonts.bold, fontSize: fontSize.xl, marginTop: spacing(2), textAlign: 'center' }}>
          {t('allowCamera')}
        </Text>
        <Text style={{ color: colors.textSecondary, textAlign: 'center', marginTop: spacing(1) }}>
          {t('cameraNeedReason')}
        </Text>
        <View style={{ height: spacing(3) }} />
        {/*
          Refus définitif (canAskAgain faux) : le système ne réaffiche plus la
          demande, « Autoriser » ne faisait donc rien. Seuls les Réglages
          peuvent rendre l'accès.
        */}
        {permission.canAskAgain ? (
          <Button label={t('allow')} onPress={requestPermission} />
        ) : (
          <Button label={t('openDeviceSettings')} onPress={() => void Linking.openSettings()} />
        )}
        <KPressable onPress={paste} style={{ marginTop: spacing(2) }}>
          <Text style={{ color: colors.primary, fontFamily: fonts.semibold }}>{t('pasteFromClipboard')}</Text>
        </KPressable>
        {/*
          Caméra refusée : lire une capture d'écran reste possible, et c'est
          souvent la seule voie qui reste pour payer. La proposer ici évite un
          cul-de-sac.
        */}
        <KPressable onPress={fromImage} style={{ marginTop: spacing(1.5) }}>
          <Text style={{ color: colors.primary, fontFamily: fonts.semibold }}>{t('scanFromImage')}</Text>
        </KPressable>
      </View>
    );
  }

  return (
    <View style={{ flex: 1, backgroundColor: '#000' }}>
      <View style={{ position: 'absolute', top: insets.top, left: 12, right: 12, zIndex: 5 }}>
        <ScreenHeader title={t('scanQrTitle')} />
      </View>
      <CameraView
        style={StyleSheet.absoluteFill}
        facing="back"
        enableTorch={torch}
        barcodeScannerSettings={{ barcodeTypes: ['qr'] }}
        onBarcodeScanned={locked.current ? undefined : ({ data }: { data: string }) => onScan(data)}
      />
      <ScanFrame />

      {/* Barre d'outils bas */}
      <View style={[styles.toolbar, { bottom: insets.bottom + 48 }]}>
        <ToolButton icon={torch ? 'flash' : 'flashOff'} label={t('torchLabel')} active={torch} onPress={() => setTorch((v) => !v)} />
        <ToolButton icon="copy" label={t('paste')} onPress={paste} />
        <ToolButton icon="image" label={t('scanFromImage')} onPress={fromImage} />
      </View>

      {result ? <ResultSheet result={result} onAct={act} onRescan={rescan} /> : null}
    </View>
  );
}

/** Repli sans caméra (module natif absent) : coller le contenu d'un QR. */
function PasteOnly() {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const t = useT();
  const act = useQrAction();
  const [result, setResult] = useState<QrResult | null>(null);
  const paste = async () => {
    const text = (await Clipboard.getStringAsync()).trim();
    if (!text) return toast.info(t('clipboardEmpty'));
    setResult(parseQr(text));
  };
  return (
    <View style={[styles.center, { backgroundColor: colors.bg, padding: spacing(3), flex: 1 }]}>
      <View style={{ position: 'absolute', top: insets.top, left: 12, right: 12 }}>
        <ScreenHeader title={t('scanQrTitle')} />
      </View>
      <Icon name="scan" size={48} color={colors.textSecondary} />
      <Text style={{ color: colors.text, fontFamily: fonts.bold, fontSize: fontSize.xl, marginTop: spacing(2), textAlign: 'center' }}>
        {t('cameraUnavailable')}
      </Text>
      <Text style={{ color: colors.textSecondary, textAlign: 'center', marginTop: spacing(1) }}>
        {t('scannerAfterRebuild')}
      </Text>
      <View style={{ height: spacing(3) }} />
      <Button label={t('pasteFromClipboard')} onPress={paste} />
      {result ? <ResultSheet result={result} onAct={act} onRescan={() => setResult(null)} /> : null}
    </View>
  );
}

/** Cadre de scan animé (ligne qui balaie). */
function ScanFrame() {
  const { colors } = useTheme();
  const t = useT();
  const size = Math.min(Dimensions.get('window').width * 0.7, 280);
  const y = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(y, { toValue: 1, duration: 1800, easing: Easing.inOut(Easing.ease), useNativeDriver: true }),
        Animated.timing(y, { toValue: 0, duration: 1800, easing: Easing.inOut(Easing.ease), useNativeDriver: true }),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [y]);
  return (
    <View style={styles.overlay} pointerEvents="none">
      <View style={{ width: size, height: size, borderRadius: radii.xl, borderWidth: 2, borderColor: colors.primary + '88', overflow: 'hidden' }}>
        <Animated.View
          style={{
            height: 2,
            backgroundColor: colors.primary,
            shadowColor: colors.primary,
            shadowOpacity: 0.9,
            shadowRadius: 8,
            transform: [{ translateY: y.interpolate({ inputRange: [0, 1], outputRange: [8, size - 10] }) }],
          }}
        />
      </View>
      <Text style={{ color: '#fff', marginTop: spacing(2), fontFamily: fonts.semibold, opacity: 0.85 }}>
        {t('aimAtQr')}
      </Text>
    </View>
  );
}

function ToolButton({ icon, label, active, onPress }: { icon: IconName; label: string; active?: boolean; onPress: () => void }) {
  const { colors } = useTheme();
  return (
    <KPressable onPress={onPress} style={styles.tool}>
      <View style={[styles.toolCircle, { backgroundColor: active ? colors.primary : 'rgba(255,255,255,0.12)' }]}>
        <Icon name={icon} size={22} color={active ? colors.onPrimary : '#fff'} />
      </View>
      <Text style={{ color: '#fff', fontSize: fontSize.xs, marginTop: 4, opacity: 0.85 }}>{label}</Text>
    </KPressable>
  );
}

/** Fiche de confirmation : montre TOUJOURS ce qui a été scanné avant d'agir. */
function ResultSheet({ result, onAct, onRescan }: { result: QrResult; onAct: (r: QrResult) => void; onRescan: () => void }) {
  const { colors } = useTheme();
  const t = useT();
  const d = describeQr(result, t);
  const insets = useSafeAreaInsets();
  return (
    <View style={[styles.sheetWrap, { paddingBottom: insets.bottom + spacing(2) }]}>
      <View style={[styles.sheet, { backgroundColor: colors.surface2, borderColor: colors.border }]}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
          {d.danger ? <Icon name="warning" size={20} color={colors.warning} /> : <Icon name="check" size={20} color={colors.up} />}
          <Text style={{ color: colors.text, fontFamily: fonts.bold, fontSize: fontSize.lg }}>{d.title}</Text>
        </View>
        <Text selectable style={{ color: colors.textSecondary, marginTop: spacing(1), fontSize: fontSize.sm }}>
          {d.detail}
        </Text>
        {d.danger && result.kind === 'url' ? (
          <Text style={{ color: colors.warning, fontSize: fontSize.xs, marginTop: spacing(1) }}>
            {t('verifyUrlWarning')}
          </Text>
        ) : null}
        <View style={{ flexDirection: 'row', gap: spacing(1.5), marginTop: spacing(2) }}>
          <KPressable onPress={onRescan} style={[styles.btnGhost, { borderColor: colors.border }]}>
            <Text style={{ color: colors.text, fontFamily: fonts.semibold }}>{t('scanAgain')}</Text>
          </KPressable>
          {d.cta ? (
            <KPressable onPress={() => onAct(result)} style={[styles.btnPrimary, { backgroundColor: colors.primary }]}>
              <Text style={{ color: colors.onPrimary, fontFamily: fonts.bold }}>{d.cta}</Text>
            </KPressable>
          ) : null}
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  overlay: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, alignItems: 'center', justifyContent: 'center' },
  toolbar: { position: 'absolute', bottom: 48, left: 0, right: 0, flexDirection: 'row', justifyContent: 'center', gap: 40 },
  tool: { alignItems: 'center' },
  toolCircle: { width: 52, height: 52, borderRadius: radii.full, alignItems: 'center', justifyContent: 'center' },
  sheetWrap: { position: 'absolute', left: 0, right: 0, bottom: 0, padding: spacing(2) },
  sheet: { borderRadius: radii.xl, borderWidth: 1, padding: spacing(2.5) },
  btnGhost: { flex: 1, borderWidth: 1, borderRadius: radii.full, paddingVertical: spacing(1.5), alignItems: 'center' },
  btnPrimary: { flex: 1, borderRadius: radii.full, paddingVertical: spacing(1.5), alignItems: 'center' },
});
