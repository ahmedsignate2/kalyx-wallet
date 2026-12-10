import { diagnosticsForAi, type Diagnostics } from './aiDiagnostics';

const T = Date.parse('2026-12-09T13:00:00Z');
const ok: Diagnostics = {
  at: T,
  notif: { permission: 'granted', notifTx: true, notifPrice: true, token: true },
  relay: { configured: true, reachable: true, ms: 120, pausedServices: [] },
  rpc: [{ network: 'Ethereum', total: 3, failed: 0, good: true, pinned: false }],
  balances: { at: T - 30_000, nativesFailed: [], tokenErrors: [], prices: { asked: 10, got: 10 } },
};

describe('diagnostic donné à l’assistant', () => {
  it('tout va bien : il le dit, sans inventer de cause', () => {
    const t = diagnosticsForAi(ok);
    expect(t).toMatch(/autorisées par le téléphone/);
    expect(t).toMatch(/joignable \(120 ms\)/);
    expect(t).toMatch(/tous les réseaux mesurés répondent/);
    expect(t).toMatch(/il y a 30 s : réussi/);
    expect(t).toMatch(/N'invente aucune cause/);
  });

  it('notifications refusées par le téléphone : la cause est nommée et où la corriger', () => {
    expect(diagnosticsForAi({ ...ok, notif: { ...ok.notif, permission: 'denied' } })).toMatch(/AUTORISATION REFUSÉE par le téléphone/);
    expect(diagnosticsForAi({ ...ok, notif: { ...ok.notif, notifTx: false } })).toMatch(/réglage transactions DÉSACTIVÉ/);
    expect(diagnosticsForAi({ ...ok, notif: { ...ok.notif, token: false } })).toMatch(/jeton de notification NON obtenu/);
    expect(diagnosticsForAi({ ...ok, notif: { ...ok.notif, token: false, tokenCause: 'firebase' } })).toMatch(/CONFIGURATION FIREBASE/);
    expect(diagnosticsForAi({ ...ok, notif: { ...ok.notif, token: false, tokenCause: 'network' } })).toMatch(/injoignable/);
  });

  it('relais injoignable ou service en pause', () => {
    expect(diagnosticsForAi({ ...ok, relay: { configured: true, reachable: false, ms: null, error: 'timeout', pausedServices: [] } })).toMatch(/INJOIGNABLE \(timeout\)/);
    expect(diagnosticsForAi({ ...ok, relay: { ...ok.relay, pausedServices: ['lifi'] } })).toMatch(/en pause.*lifi/);
  });

  it('réseau en panne et soldes en échec', () => {
    const t = diagnosticsForAi({ ...ok, rpc: [{ network: 'Base', total: 3, failed: 3, good: false, pinned: true }], balances: { at: T - 120_000, error: 'HTTP 429', nativesFailed: ['base'], tokenErrors: ['base : HTTP 429'], prices: { asked: 10, got: 7 } } });
    expect(t).toMatch(/Base : 3\/3 serveur\(s\) en échec récent, AUCUN serveur/);
    expect(t).toMatch(/serveur épinglé à la main/);
    expect(t).toMatch(/il y a 2 min : ERREUR \(HTTP 429\)/);
    expect(t).toMatch(/soldes natifs en échec : base/);
    expect(t).toMatch(/prix obtenus 7\/10/);
  });
});
