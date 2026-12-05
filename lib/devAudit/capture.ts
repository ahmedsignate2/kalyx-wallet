/**
 * Capture d'écran pour l'audit visuel (version test). Le module natif
 * (react-native-view-shot) n'existe que dans un APK construit après son ajout :
 * on vérifie sa PRÉSENCE avant de charger le paquet, qui plante à l'import
 * sinon (TurboModuleRegistry.getEnforcing). Sur l'ancien APK : null, sans crash.
 */
import { NativeModules, Platform, TurboModuleRegistry } from 'react-native';

export function captureAvailable(): boolean {
  if (Platform.OS === 'web') return true;
  try {
    return TurboModuleRegistry.get('RNViewShot') != null || NativeModules.RNViewShot != null;
  } catch {
    return false;
  }
}

/** JPEG base64 (sans préfixe) de l'écran affiché, réduit pour l'IA ; null si impossible. */
export async function captureCurrentScreen(): Promise<string | null> {
  if (!captureAvailable()) return null;
  try {
    const shot = require('react-native-view-shot') as typeof import('react-native-view-shot');
    const out = await shot.captureScreen({ format: 'jpg', quality: 0.55, result: 'base64', width: 390 } as never);
    return typeof out === 'string' ? out.replace(/^data:image\/\w+;base64,/, '') : null;
  } catch {
    return null;
  }
}
