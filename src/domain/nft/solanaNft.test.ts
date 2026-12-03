import { fillMissingImages, parseDasNfts } from './solanaNft';

const das = (items: unknown[]) => ({ result: { items } });

describe('parseDasNfts', () => {
  it('ignore les collections (ce ne sont pas des NFT possédés)', () => {
    const json = das([
      { id: 'C1', interface: 'MplCoreCollection', content: { metadata: { name: 'Kalyx Beta' } } },
      { id: 'A1', interface: 'MplCoreAsset', content: { metadata: { name: 'Kalyx · Founder' }, json_uri: 'https://x/founder.json' } },
    ]);
    expect(parseDasNfts(json).map((n) => n.tokenId)).toEqual(['A1']);
  });
});

describe('fillMissingImages', () => {
  const realFetch = global.fetch;
  afterEach(() => { global.fetch = realFetch; });

  it("lit l'image dans le JSON quand DAS ne l'a pas", async () => {
    global.fetch = jest.fn(async () => ({ json: async () => ({ image: 'https://relay/kalyx-nft/img/founder.png' }) })) as unknown as typeof fetch;
    const json = das([{ id: 'A1', interface: 'MplCoreAsset', content: { metadata: { name: 'Kalyx · Founder' }, json_uri: 'https://relay/kalyx-nft/meta/founder.json' } }]);
    const nfts = parseDasNfts(json);
    expect(nfts[0].image).toBe('');
    await fillMissingImages(nfts, json);
    expect(nfts[0].image).toContain('founder.png');
  });

  it('ne lit pas un JSON en http ni une image javascript:', async () => {
    const f = jest.fn(async () => ({ json: async () => ({ image: 'javascript:alert(1)' }) }));
    global.fetch = f as unknown as typeof fetch;
    const json = das([
      { id: 'A1', content: { metadata: { name: 'a' }, json_uri: 'http://x/a.json' } },
      { id: 'A2', content: { metadata: { name: 'b' }, json_uri: 'https://x/b.json' } },
    ]);
    const nfts = parseDasNfts(json);
    await fillMissingImages(nfts, json);
    expect(f).toHaveBeenCalledTimes(1);
    expect(nfts.every((n) => n.image === '')).toBe(true);
  });
});
