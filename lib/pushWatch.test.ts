import { watchList } from './pushWatch';

const EVM = '0x2baea9c6b912964949770c1ca509de7edfde8244';
const SOL = '46L3QPmk7daHeDgegZCPCTkXegotaoRpwoVpDMnxhpVP';

describe('liste des adresses surveillées (notifications de réception)', () => {
  it('Solana d\'abord, puis Ethereum, Base et les autres réseaux EVM où le portefeuille détient quelque chose', () => {
    const w = watchList({ evmAddress: EVM, solAddress: SOL, heldChains: ['base', 'bnb', 'solana'] });
    expect(w).toEqual([
      { chain: 'solana-mainnet', address: SOL },
      { chain: 'eth-mainnet', address: EVM },
      { chain: 'base-mainnet', address: EVM },
      { chain: 'bnb-mainnet', address: EVM },
    ]);
  });
  it('sans information, ou rien de détenu sur Ethereum : Ethereum et Base quand même', () => {
    expect(watchList({ evmAddress: EVM, heldChains: [] }).map((x) => x.chain)).toEqual(['eth-mainnet', 'base-mainnet']);
  });
  it('réseau inconnu ignoré, doublons fusionnés, 8 au plus', () => {
    const many = ['ethereum', 'base', 'bnb', 'polygon', 'arbitrum', 'optimism', 'avalanche', 'ethereum', 'inconnu'];
    const w = watchList({ evmAddress: EVM, solAddress: SOL, heldChains: many });
    expect(w).toHaveLength(8);
    expect(new Set(w.map((x) => x.chain)).size).toBe(8);
    expect(w.some((x) => x.chain === 'inconnu')).toBe(false);
  });
  it('TON surveillé aussi, juste après Solana ; un TON détenu ne devient pas un réseau EVM', () => {
    const TON = 'UQAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA';
    const w = watchList({ evmAddress: EVM, solAddress: SOL, tonAddress: TON, heldChains: ['ton', 'base'] });
    expect(w.map((x) => x.chain)).toEqual(['solana-mainnet', 'ton-mainnet', 'eth-mainnet', 'base-mainnet']);
    expect(w[1].address).toBe(TON);
  });
  it('Bitcoin surveillé aussi, après TON ; réseau EVM jamais déduit d\'un Bitcoin détenu', () => {
    const BTC = 'bc1qar0srrr7xfkvy5l643lydnw9re59gtzzwf5mdq';
    const w = watchList({ evmAddress: EVM, solAddress: SOL, btcAddress: BTC, heldChains: ['bitcoin', 'ethereum'] });
    expect(w.map((x) => x.chain)).toEqual(['solana-mainnet', 'btc-mainnet', 'eth-mainnet', 'base-mainnet']);
  });
  it('aucune adresse : rien à surveiller', () => {
    expect(watchList({ heldChains: ['base'] })).toEqual([]);
  });
});
