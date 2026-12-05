jest.mock('react-native', () => ({ Platform: { OS: 'android', Version: 34 }, NativeModules: {}, I18nManager: { isRTL: false } }));
/**
 * Les tests HORS LIGNE de la série doivent réussir avec les vrais moteurs de
 * l'app : sinon soit une protection est cassée, soit le scénario est faux.
 */
jest.mock('../walletStore', () => ({ useWallet: { getState: () => ({ activeAccountIndex: 0, accounts: [{ index: 0, evmAddress: '0x7411b6a0b4df0f3a0bab9fe2c5d5cb47ddbdb69b', btcAddress: '', solAddress: 'ELXEfiAgWHeee5WXHuAtNoBsBPyJpsguKc5dF8dut9Xf' }] }) } }));
jest.mock('../settingsStore', () => ({ useSettings: { getState: () => ({ backupVerified: true, biometricEnabled: true, autoLockMinutes: 3, privacyGuard: true }) } }));
jest.mock('../walletconnect', () => ({ useWalletConnect: { getState: () => ({ configured: true, ready: true, sessions: [], requestQueue: [] }) } }));
jest.mock('../tonconnect/store', () => ({ useTonConnect: { getState: () => ({ sessions: [] }) } }));
jest.mock('../dappActivity', () => ({ useDappActivity: { getState: () => ({ connections: [], remembered: [], signatures: [] }) } }));
jest.mock('../portfolio', () => ({ usePortfolioStore: { getState: () => ({ holdings: [] }) } }));
jest.mock('../accountAddress', () => ({ addressForChain: () => '' }));

import { runSuite } from './suite';

describe('série de tests du wallet — partie hors ligne', () => {
  it('chaque protection réagit au scénario d’attaque', async () => {
    const res = await runSuite(() => {}, { offlineOnly: true });
    if (process.env.SHOW) console.log(res.map((r) => `${r.status} ${r.id} ${r.detail}`).join('\n'));
    const bad = res.filter((r) => r.status === 'fail');
    expect(bad.map((r) => `${r.id}: ${r.detail}`)).toEqual([]);
    expect(res.length).toBeGreaterThanOrEqual(15);
  });
});
