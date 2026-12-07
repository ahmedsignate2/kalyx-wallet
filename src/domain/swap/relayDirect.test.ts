/** Relay.link : quand le relais Kalyx est saturé (« quota »), le téléphone appelle Relay.link lui-même, sans clé. */
const quoteParams = {
  fromChainId: '8453',
  toChainId: '10',
  fromToken: '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913',
  toToken: '0x0b2c639c533813f4aa9d7837caf62653d097ff85',
  fromAddress: '0x1111111111111111111111111111111111111111',
  fromAmount: '10000000',
  toAddress: '0x1111111111111111111111111111111111111111',
};

describe('Relay.link : repli direct quand le relais Kalyx est saturé', () => {
  const realFetch = global.fetch;
  afterEach(() => {
    global.fetch = realFetch;
    delete process.env.EXPO_PUBLIC_KALYX_RELAY_URL;
  });

  it('le relais répond 503 : le devis part directement à api.relay.link, sans en-tête d’autorisation', async () => {
    process.env.EXPO_PUBLIC_KALYX_RELAY_URL = 'https://relay.example';
    const calls: { url: string; headers: Record<string, string> }[] = [];
    global.fetch = jest.fn(async (url: string, init?: { headers?: Record<string, string> }) => {
      calls.push({ url: String(url), headers: init?.headers ?? {} });
      const quota = String(url).startsWith('https://relay.example');
      return { status: quota ? 503 : 400, ok: false, headers: { get: () => null }, json: async () => ({ message: 'x' }), text: async () => '' } as unknown as Response;
    }) as never;
    let mod!: typeof import('./relay');
    jest.isolateModules(() => {
      mod = require('./relay');
    });
    await mod.getRelayQuote(quoteParams).catch(() => null);
    expect(calls[0].url).toBe('https://relay.example/relaylink/quote');
    expect(calls[1].url).toBe('https://api.relay.link/quote');
    expect(calls[1].headers.Authorization).toBeUndefined();
  });
});
