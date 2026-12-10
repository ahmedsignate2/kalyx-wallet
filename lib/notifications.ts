/**
 * Notifications locales (expo-notifications).
 *
 * IMPORTANT : le module natif n'est présent qu'après un dev build EAS. Il est
 * donc chargé en IMPORT DYNAMIQUE et chaque fonction est un no-op sûr tant que
 * le rebuild n'a pas eu lieu — l'app ne crashe pas, elle n'affiche simplement
 * pas de notification. Aucune donnée sensible n'est jamais notifiée.
 */

type NotifModule = typeof import('expo-notifications');

let mod: NotifModule | null = null;
let loaded = false;

/**
 * Vrai seulement si le module natif est embarqué (après un dev build EAS).
 * On teste sa PRÉSENCE sans importer expo-notifications : son évaluation
 * accède à `ExpoPushTokenManager` et LÈVE si absent — et cette erreur, émise
 * hors de notre chaîne de promesse, échappe au try/catch (crash observé).
 */
function nativeNotificationsPresent(): boolean {
  try {
    // require synchrone et sûr : expo-modules-core est toujours présent.
    const core = require('expo-modules-core') as {
      requireOptionalNativeModule?: (name: string) => unknown;
    };
    return core.requireOptionalNativeModule?.('ExpoPushTokenManager') != null;
  } catch {
    return false;
  }
}

async function getModule(): Promise<NotifModule | null> {
  if (loaded) return mod;
  loaded = true;
  if (!nativeNotificationsPresent()) {
    mod = null; // pas rebuildé : on n'importe même pas (éviterait un crash)
    return null;
  }
  try {
    mod = await import('expo-notifications');
    // Affiche la bannière même app au premier plan (feedback immédiat).
    mod.setNotificationHandler({
      handleNotification: async () => ({
        shouldShowBanner: true,
        shouldShowList: true,
        shouldPlaySound: false,
        shouldSetBadge: false,
      }),
    });
  } catch {
    mod = null; // pas rebuildé : on reste silencieux
  }
  return mod;
}

/** Demande la permission (idempotent). `false` si refusée ou module absent. */
export async function ensureNotifPermission(): Promise<boolean> {
  const m = await getModule();
  if (!m) return false;
  try {
    const { status } = await m.getPermissionsAsync();
    if (status === 'granted') return true;
    const req = await m.requestPermissionsAsync();
    return req.status === 'granted';
  } catch {
    return false;
  }
}

/** Notification locale immédiate (title + corps). Silencieuse si indispo. */
export async function notify(title: string, body: string): Promise<void> {
  const m = await getModule();
  if (!m) return;
  try {
    if (!(await ensureNotifPermission())) return;
    await m.scheduleNotificationAsync({ content: { title, body }, trigger: null });
  } catch {
    // no-op
  }
}

/** True si le module natif est disponible (utile pour l'UI Réglages). */
export async function notificationsAvailable(): Promise<boolean> {
  return (await getModule()) != null;
}

/**
 * Jeton Expo Push de cet appareil (pour les notifications de réception envoyées par le relais).
 * `null` si le module natif manque, si la permission est refusée, ou si Firebase (FCM) n'est pas
 * configuré dans l'app Android : l'appel échoue alors — silencieusement, rien ne plante.
 */
export async function getPushToken(): Promise<string | null> {
  const m = await getModule();
  if (!m) return null;
  try {
    if (!(await ensureNotifPermission())) return null;
    const Constants = require('expo-constants').default as { expoConfig?: { extra?: { eas?: { projectId?: string } } } };
    const projectId = Constants.expoConfig?.extra?.eas?.projectId;
    const t = await m.getExpoPushTokenAsync(projectId ? { projectId } : undefined);
    return typeof t?.data === 'string' ? t.data : null;
  } catch {
    return null;
  }
}

/**
 * Diagnostic du jeton (pour l'assistant) : sans jamais demander l'autorisation. Rend la CAUSE d'un échec :
 * `firebase` = cette version de l'app n'a pas la configuration Firebase (côté Kalyx, rien à faire par l'utilisateur),
 * `network` = service de notifications injoignable, `other` = autre erreur (message court joint).
 */
export async function probePushToken(): Promise<{ ok: true } | { ok: false; cause: 'firebase' | 'network' | 'module' | 'other'; detail?: string }> {
  const m = await getModule();
  if (!m) return { ok: false, cause: 'module' };
  try {
    const Constants = require('expo-constants').default as { expoConfig?: { extra?: { eas?: { projectId?: string } } } };
    const projectId = Constants.expoConfig?.extra?.eas?.projectId;
    const t = await m.getExpoPushTokenAsync(projectId ? { projectId } : undefined);
    return typeof t?.data === 'string' ? { ok: true } : { ok: false, cause: 'other' };
  } catch (e) {
    const msg = String((e as Error)?.message ?? e);
    if (/firebase|fcm|google-services|FirebaseApp/i.test(msg)) return { ok: false, cause: 'firebase' };
    if (/network|timeout|SERVICE_NOT_AVAILABLE|unreachable|offline/i.test(msg)) return { ok: false, cause: 'network' };
    return { ok: false, cause: 'other', detail: msg.slice(0, 100) };
  }
}

/** Permission déjà accordée (sans la demander) : pour une synchro au lancement, jamais intrusive. */
export async function notifPermissionGranted(): Promise<boolean> {
  const m = await getModule();
  if (!m) return false;
  try {
    return (await m.getPermissionsAsync()).status === 'granted';
  } catch {
    return false;
  }
}
