jest.mock('react-native', () => ({ I18nManager: { isRTL: false, allowRTL: jest.fn(), forceRTL: jest.fn() }, Platform: { OS: 'ios' }, NativeModules: {} }));
jest.mock('expo-localization', () => ({ getLocales: jest.fn(() => [{ languageCode: 'fr', languageTag: 'fr-FR', textDirection: 'ltr' }]) }));
jest.mock('@react-native-async-storage/async-storage', () => ({ getItem: jest.fn(async () => null), setItem: jest.fn(async () => {}) }));
const mockNotify = jest.fn();
jest.mock('./notificationCenter', () => ({ notifyAndLog: (...a: unknown[]) => mockNotify(...a) }));
jest.mock('./settingsStore', () => ({ useSettings: { getState: () => ({ language: 'fr' }) } }));
let mockStates: { status: string }[] = [];
jest.mock('../src', () => ({ findAdapterV2: () => ({ waitForTx: async () => mockStates.shift() ?? { status: 'pending' } }) }));

import { trackTx, usePendingTx, visibleTx, keep, ownActivityOn, DONE_VISIBLE_MS, type TrackedTx } from './pendingTx';

const base = (p: Partial<TrackedTx>): TrackedTx => ({ hash: 'h', chainId: 'base', kind: 'send', short: '1 ETH', label: '1 ETH · Paul', chains: ['base'], at: 0, status: 'pending', ...p });

describe('suivi global des transactions', () => {
  beforeEach(() => { usePendingTx.setState({ items: [] }); mockNotify.mockClear(); });

  it('suit jusqu’à la confirmation, même après plusieurs « en attente », et notifie une seule fois', async () => {
    jest.useFakeTimers();
    mockStates = [{ status: 'pending' }, { status: 'pending' }, { status: 'confirmed' }];
    const p = trackTx({ hash: '0xa', chainId: 'base', kind: 'send', short: '1 ETH', label: '1 ETH · Paul' });
    expect(usePendingTx.getState().items[0].status).toBe('pending');
    await jest.advanceTimersByTimeAsync(31_000);
    await expect(p).resolves.toBe('confirmed');
    expect(usePendingTx.getState().items[0].status).toBe('confirmed');
    expect(mockNotify).toHaveBeenCalledTimes(1);
    expect(mockNotify).toHaveBeenCalledWith('tx', 'Confirmé', '1 ETH · Paul');
    jest.useRealTimers();
  });

  it('un échec est notifié comme tel', async () => {
    mockStates = [{ status: 'failed' }];
    await expect(trackTx({ hash: '0xb', chainId: 'base', kind: 'swap', short: 'x', label: 'USDC → ETH' })).resolves.toBe('failed');
    expect(mockNotify.mock.calls[0][1]).toBe('Transaction échouée');
  });

  it('la pastille : en cours, puis « envoyé » 5 s, puis plus rien ; un échec reste visible', () => {
    expect(visibleTx([base({ at: 1000 })], 2000)?.status).toBe('pending');
    expect(visibleTx([base({ status: 'confirmed', doneAt: 1000 })], 1000 + DONE_VISIBLE_MS - 1)).not.toBeNull();
    expect(visibleTx([base({ status: 'confirmed', doneAt: 1000 })], 1000 + DONE_VISIBLE_MS + 1)).toBeNull();
    expect(visibleTx([base({ status: 'failed', doneAt: 1000 })], 1000 + 10 * 60_000)?.status).toBe('failed');
  });

  it('oublie ce qui est trop vieux au redémarrage', () => {
    const now = 10 * 60 * 60 * 1000;
    expect(keep([base({ at: 0 }), base({ hash: 'n', at: now - 1000 })], now).map((i) => i.hash)).toEqual(['n']);
  });

  it('un réseau touché récemment par l’app n’annonce pas de « fonds reçus »', () => {
    usePendingTx.setState({ items: [base({ chains: ['base', 'arbitrum'], at: Date.now() })] });
    expect(ownActivityOn('arbitrum')).toBe(true);
    expect(ownActivityOn('solana')).toBe(false);
  });
});
