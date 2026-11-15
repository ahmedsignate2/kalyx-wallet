/**
 * Diffusion d'un message TON par TonAPI : un 429 (trop de requêtes) ne fait
 * plus échouer une transaction déjà signée — le même message est renvoyé.
 */
import { BROADCAST_RETRY_MS, TonApiClient } from './tonApi';

describe('TonApiClient.sendBoc', () => {
  beforeAll(() => {
    BROADCAST_RETRY_MS.splice(0, BROADCAST_RETRY_MS.length, 1, 1, 1, 1);
  });

  const client = (statuses: number[], bodies: string[]) =>
    new TonApiClient('https://p/n', async (_u: string, i?: { body?: string }) => {
      bodies.push(String(i?.body));
      const status = statuses.shift() ?? 200;
      return { status, text: async () => (status === 200 ? '{}' : '{"error":"rate limit"}') };
    });

  it('429 puis 200 : diffusé, le même message renvoyé', async () => {
    const bodies: string[] = [];
    await expect(client([429, 200], bodies).sendBoc('te6cc-boc')).resolves.toBeUndefined();
    expect(bodies).toEqual([JSON.stringify({ boc: 'te6cc-boc' }), JSON.stringify({ boc: 'te6cc-boc' })]);
  });

  it('429 à chaque essai : échec clair après 5 envois, pas de boucle sans fin', async () => {
    const bodies: string[] = [];
    await expect(client([429, 429, 429, 429, 429, 429], bodies).sendBoc('b')).rejects.toThrow('HTTP 429');
    expect(bodies).toHaveLength(5);
  });

  it('autre erreur (500) : pas de nouvel essai', async () => {
    const bodies: string[] = [];
    await expect(client([500], bodies).sendBoc('b')).rejects.toThrow('HTTP 500');
    expect(bodies).toHaveLength(1);
  });
});
