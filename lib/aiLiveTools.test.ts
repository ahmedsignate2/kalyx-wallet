import { bestCoin, coinLine, liveToolsGuide, parseLiveRequests, stripLiveTags } from './aiLiveTools';
import { evmTransferFee, solanaTransferFee } from './aiFees';
import { parseWikipedia, stripHtml } from './webSearch';

describe('balises des outils en direct', () => {
  it('lit marché, frais et recherche, sans doublon et 3 au plus', () => {
    const r = parseLiveRequests('<MARCHE>btc, pepe</MARCHE><FRAIS/><RECHERCHE>halving bitcoin</RECHERCHE><MARCHE>BTC, PEPE</MARCHE><RECHERCHE>x</RECHERCHE>');
    expect(r).toEqual([{ tool: 'market', arg: 'btc, pepe' }, { tool: 'fees', arg: '' }, { tool: 'search', arg: 'halving bitcoin' }]);
  });
  it('ignore une balise vide et retire toutes les balises du texte', () => {
    expect(parseLiveRequests('<MARCHE> </MARCHE>')).toEqual([]);
    expect(stripLiveTags('a<MARCHE>btc</MARCHE>b<FRAIS/>c<RECHERCHE>q</RECHERCHE>d<MARCHE>')).toBe('abcd');
  });
  it('dit quand la recherche web est désactivée', () => {
    expect(liveToolsGuide(false)).toContain('DÉSACTIVÉE');
    expect(liveToolsGuide(true)).toContain('<RECHERCHE>');
  });
});

describe('marché', () => {
  it('choisit le symbole exact le mieux classé', () => {
    const found = [
      { id: 'bitcoin-fake', name: 'BTC Fake', symbol: 'BTC', thumb: '', rank: 900 },
      { id: 'bitcoin', name: 'Bitcoin', symbol: 'BTC', thumb: '', rank: 1 },
      { id: 'wrapped-bitcoin', name: 'Wrapped Bitcoin', symbol: 'WBTC', thumb: '', rank: 20 },
    ];
    expect(bestCoin('btc', found)?.id).toBe('bitcoin');
    expect(bestCoin('nothing', [])).toBeNull();
  });
  it('met en forme cours et variations', () => {
    const line = coinLine({ id: 'bitcoin', symbol: 'btc', name: 'Bitcoin', image: '', price: 82000.4, change24h: -5.97, sparkline: [], marketCap: 1.6e12, changes: { h24: -5.97, d7: -8, d30: 3.5 } }, 'EUR');
    expect(line).toContain('BTC (Bitcoin)');
    expect(line).toContain('24 h -5.97 %');
    expect(line).toContain('30 j +3.50 %');
  });
});

describe('frais réseau', () => {
  it('EVM : 21 000 × prix max', () => {
    expect(evmTransferFee({ maxFeePerGas: 10n, gasPrice: 5n })).toBe(210_000n);
    expect(evmTransferFee({ maxFeePerGas: null, gasPrice: null })).toBeNull();
  });
  it('Solana : base + priorité médiane', () => {
    expect(solanaTransferFee([])).toBe(5_000n);
    expect(solanaTransferFee([0, 1_000_000, 2_000_000])).toBe(6_000n);
  });
});

describe('recherche web', () => {
  it('nettoie les extraits Wikipédia', () => {
    expect(stripHtml('Le <span class="searchmatch">halving</span> &amp; co')).toBe('Le halving & co');
    const r = parseWikipedia({ query: { search: [{ title: 'Bitcoin halving', snippet: 'x' }] } }, 'en');
    expect(r[0].url).toBe('https://en.wikipedia.org/wiki/Bitcoin_halving');
  });
});

describe('recherche par le relais (Tavily)', () => {
  const { relaySearch } = jest.requireActual('./webSearch') as typeof import('./webSearch');
  const realFetch = global.fetch;
  afterEach(() => { global.fetch = realFetch; });
  const respond = (status: number, body: unknown) => { global.fetch = jest.fn(async () => new Response(JSON.stringify(body), { status })) as never; };

  it('rend les résultats et le résumé', async () => {
    respond(200, { answer: 'R', cached: true, results: [{ title: 'T', url: 'https://a.b', content: 'c', published: '2026-12-09' }] });
    const r = await relaySearch('btc', 'fr', 'https://relay', 'dev-0123456789abcdef');
    expect(r).toEqual({ kind: 'ok', answer: 'R', cached: true, results: [{ title: 'T', url: 'https://a.b', snippet: 'c', published: '2026-12-09' }] });
    expect((global.fetch as jest.Mock).mock.calls[0][1].headers['x-kalyx-device']).toBe('dev-0123456789abcdef');
  });
  it('limite du jour ou quota : « limited » avec la raison', async () => {
    respond(429, { reason: 'daily_limit' });
    expect(await relaySearch('btc', 'fr', 'https://relay', null)).toEqual({ kind: 'limited', reason: 'daily_limit' });
  });
  it('sans relais : limited sans appel réseau', async () => {
    global.fetch = jest.fn() as never;
    expect(await relaySearch('btc', 'fr', '', null)).toEqual({ kind: 'limited', reason: 'no_relay' });
    expect(global.fetch).not.toHaveBeenCalled();
  });
});
