/**
 * Mise à jour à distance (OTA) — version de TEST uniquement (app.config.ts).
 * Dans la vraie app, `Updates.isEnabled` vaut false : rien n'est proposé.
 */
import * as Updates from 'expo-updates';

export const otaAvailable = (): boolean => {
  try {
    return Updates.isEnabled && !__DEV__;
  } catch {
    return false;
  }
};

/** Cherche une mise à jour ; si elle existe, la télécharge puis relance l'app. */
export async function checkAndApplyOta(): Promise<'none' | 'applied' | 'error'> {
  if (!otaAvailable()) return 'none';
  try {
    const r = await Updates.checkForUpdateAsync();
    if (!r.isAvailable) return 'none';
    await Updates.fetchUpdateAsync();
    setTimeout(() => void Updates.reloadAsync(), 600);
    return 'applied';
  } catch {
    return 'error';
  }
}
