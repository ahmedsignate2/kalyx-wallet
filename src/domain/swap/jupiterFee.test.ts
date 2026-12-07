/**
 * Chaque échange Jupiter paie la commission Kalyx, sans exception : une paire sans compte de commission est REFUSÉE
 * (LI.FI prend alors le relais) au lieu de passer gratuitement.
 */
const FEE_OWNER = '46L3QPmk7daHeDgegZCPCTkXegotaoRpwoVpDMnxhpVP';
const USDC = 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v';
const JUP = 'JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN';
const BONK = 'DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263';
const WSOL = 'So11111111111111111111111111111111111111112';

let existing = new Set<string>();
jest.mock('../chains/registry', () => ({ getAdapter: () => ({ rpc: async (_m: string, p: unknown[]) => ({ value: existing.has(String((p as string[])[0])) ? {} : null }) }) }));

type Fetched = { url: string; body?: string };
const calls: Fetched[] = [];
beforeEach(() => {
  calls.length = 0;
  (global as unknown as { fetch: unknown }).fetch = jest.fn(async (url: string, init?: { body?: string }) => {
    calls.push({ url: String(url), body: init?.body });
    if (String(url).includes('/quote')) {
      const bps = Number(new URL(String(url)).searchParams.get('platformFeeBps') ?? 0);
      return { ok: true, json: async () => ({ outAmount: '1000', otherAmountThreshold: '990', ...(bps > 0 ? { platformFee: { amount: '5', feeBps: bps } } : {}) }) };
    }
    return { ok: true, json: async () => ({ swapTransaction: 'AAAA', prioritizationFeeLamports: 0 }) };
  });
});

const load = () => {
  process.env.EXPO_PUBLIC_FEE_RECIPIENT_SOLANA = FEE_OWNER;
  let mod!: typeof import('./jupiter');
  let ata!: typeof import('../../crypto/solPda');
  jest.isolateModules(() => {
    mod = require('./jupiter');
    ata = require('../../crypto/solPda');
  });
  return { getJupiterQuote: mod.getJupiterQuote, ataOf: (mint: string) => ata.getAssociatedTokenAddress(mint, FEE_OWNER) };
};
const params = (from: string, to: string, extra: object = {}) => ({ fromChainId: 'solana', toChainId: 'solana', fromToken: from, toToken: to, fromAmount: 1_000_000n, fromAddress: FEE_OWNER, ...extra }) as never;

describe('Jupiter : commission sur chaque échange', () => {
  it('paire avec un compte de commission (USDC) : la commission est demandée et envoyée', async () => {
    const { getJupiterQuote, ataOf } = load();
    existing = new Set([ataOf(USDC)]);
    const q = await getJupiterQuote(params(USDC, JUP));
    expect(q?.kalyxFeeApplied).toBeGreaterThan(0);
    const swap = calls.find((c) => c.body !== undefined);
    expect(JSON.parse(swap!.body!).feeAccount).toBe(ataOf(USDC));
  });

  it('paire SANS compte de commission (JUP/BONK) : refusée, aucun devis gratuit', async () => {
    const { getJupiterQuote, ataOf } = load();
    existing = new Set([ataOf(USDC)]);
    await expect(getJupiterQuote(params(JUP, BONK))).rejects.toMatchObject({ code: 'NO_ROUTE' });
    expect(calls).toHaveLength(0);
  });

  it('SOL : le compte wSOL est utilisé', async () => {
    const { getJupiterQuote, ataOf } = load();
    existing = new Set([ataOf(WSOL)]);
    const q = await getJupiterQuote(params(WSOL, BONK));
    expect(q?.kalyxFeeApplied).toBeGreaterThan(0);
    expect(JSON.parse(calls.find((c) => c.body !== undefined)!.body!).feeAccount).toBe(ataOf(WSOL));
  });

  it('commission volontairement à 0 (Earn, premier échange gratuit) : pas de compte exigé, pas de commission', async () => {
    const { getJupiterQuote } = load();
    existing = new Set();
    const q = await getJupiterQuote(params(JUP, BONK, { isEarn: true }));
    expect(q?.kalyxFeeApplied).toBe(0);
  });
});
