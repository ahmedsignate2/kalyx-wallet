import { settingsForAi, type ConfigSnapshot } from './aiSettingsGuide';

const base: ConfigSnapshot = {
  uiMode: 'beginner', showTestnets: false, securityScan: true, privacyGuard: true, clipConnect: true, aiToolsEnabled: false,
  notifTx: true, notifPrice: false, biometricEnabled: true, autoLockMinutes: 3, hapticsEnabled: true, soundEnabled: true,
  debugJournalEnabled: true, fiat: 'eur', themePref: 'system', whitelist: { enabled: false, entries: 0, pendingEntries: 0, disableAt: null }, pinnedRpcNetworks: [],
};

describe('configuration donnée à l’assistant', () => {
  it('donne les valeurs réelles, et où les changer', () => {
    const t = settingsForAi(base);
    expect(t).toMatch(/Mode d'affichage : débutant/);
    expect(t).toMatch(/alertes de prix : désactivé/);
    expect(t).toMatch(/Devise : EUR/);
    expect(t).toMatch(/Écran : NOTIFICATIONS/);
    expect(t).toMatch(/Liste blanche des destinataires : désactivée/);
  });

  it('liste blanche activée : dit précisément ce qu’elle bloque et ce qui reste permis', () => {
    const t = settingsForAi({ ...base, whitelist: { enabled: true, entries: 3, pendingEntries: 1, disableAt: Date.parse('2026-12-10T10:00:00Z') } }, Date.parse('2026-12-09T10:00:00Z'));
    expect(t).toMatch(/ACTIVÉE \(3 adresse\(s\), dont 1 pas encore utilisable/);
    expect(t).toMatch(/TOUTE transaction ou signature demandée par une dApp/);
    expect(t).toMatch(/RESTE PERMIS : échange/);
    expect(t).toMatch(/effective le 2026-12-10 10:00 UTC/);
  });

  it('RPC épinglé : signalé comme cause possible de panne', () => {
    expect(settingsForAi({ ...base, pinnedRpcNetworks: ['Base'] })).toMatch(/RPC épinglé à la main sur : Base/);
  });

  it('règle de dépannage présente, sans jamais parler du code de contrainte', () => {
    const t = settingsForAi(base);
    expect(t).toMatch(/DÉPANNAGE/);
    expect(t).not.toMatch(/contrainte|duress|leurre/i);
  });

  it('liste blanche non lue : ne rien supposer', () => {
    expect(settingsForAi({ ...base, whitelist: undefined })).toMatch(/non lu \(ne suppose rien\)/);
  });
});
