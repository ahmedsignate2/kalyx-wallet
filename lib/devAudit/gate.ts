/**
 * AUDIT IA — RÉSERVÉ AU DÉVELOPPEMENT.
 *
 * Double verrou : la version TEST de l'app (identifiant com.kalyx.wallet.test)
 * ET l'interrupteur de compilation EXPO_PUBLIC_DEV_AUDIT=1. La vraie app du
 * Play Store n'affiche jamais l'audit, même si l'un des deux venait à manquer.
 * Pour le retirer : ne plus passer l'interrupteur, puis supprimer lib/devAudit
 * et app/dev-audit.tsx.
 */
import { Platform } from 'react-native';
import * as Application from 'expo-application';

const FLAG = process.env.EXPO_PUBLIC_DEV_AUDIT === '1';
const TEST_APP_ID = 'com.kalyx.wallet.test';

export function devAuditEnabled(): boolean {
  if (!FLAG) return false;
  // Aperçu web (outil de développement uniquement) : pas d'identifiant d'app.
  if (Platform.OS === 'web') return __DEV__ || typeof window !== 'undefined';
  return Application.applicationId === TEST_APP_ID;
}
