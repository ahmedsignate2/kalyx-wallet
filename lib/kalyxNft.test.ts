jest.mock('rpc-websockets', () => ({ CommonClient: class {}, WebSocket: class {} }));
jest.mock('./referral', () => ({ api: jest.fn(), deviceId: jest.fn() }));
jest.mock('./walletStore', () => ({ useWallet: { getState: jest.fn() } }));
jest.mock('./solanaSubmit', () => ({ submitSolanaSigned: jest.fn() }));
import { Keypair } from '@solana/web3.js';
import { checkMintTx, normalizeBetaCode, BETA_CODE_RE } from './kalyxNft';
import { compileMessage, mintIx, serializeTx, SYSTEM_PROGRAM, CORE_PROGRAM, toBase64 } from '../ton-proxy/src/nft';

const k = () => Keypair.generate().publicKey.toBase58();
const BH = Keypair.generate().publicKey.toBase58();

function build(over: Partial<Parameters<typeof mintIx>[0]> = {}, extra: Parameters<typeof compileMessage>[1] = []) {
  const p = { owner: k(), asset: k(), collection: k(), authority: k(), name: 'Kalyx · Beta', uri: 'https://x/beta.json', ...over };
  const { message, signers } = compileMessage(p.owner, [mintIx(p), ...extra], BH);
  return { p, b64: toBase64(serializeTx(message, signers, {})) };
}

describe('checkMintTx', () => {
  it('accepte la frappe annoncée', () => {
    const { p, b64 } = build();
    expect(checkMintTx(b64, p.owner, p)).toBeNull();
  });
  it('refuse une autre adresse de réception', () => {
    const { p, b64 } = build();
    expect(checkMintTx(b64, k(), p)).toBe('payer');
  });
  it('refuse une instruction en plus (ex. transfert de SOL)', () => {
    const owner = k();
    const transfer = { program: SYSTEM_PROGRAM, keys: [{ key: owner, signer: true, writable: true }, { key: k(), signer: false, writable: true }], data: new Uint8Array([2, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0]) };
    const { p, b64 } = build({ owner }, [transfer]);
    expect(checkMintTx(b64, owner, p)).toBe('instructions');
  });
  it('refuse une autre collection que celle annoncée', () => {
    const { p, b64 } = build();
    expect(checkMintTx(b64, p.owner, { ...p, collection: k() })).toBe('target');
  });
  it('refuse un autre programme', () => {
    const owner = k();
    const { message, signers } = compileMessage(owner, [{ program: SYSTEM_PROGRAM, keys: [{ key: owner, signer: true, writable: true }], data: new Uint8Array([0]) }], BH);
    expect(checkMintTx(toBase64(serializeTx(message, signers, {})), owner, { asset: k(), collection: k(), authority: k() })).toBe('program');
    expect(CORE_PROGRAM).toBe('CoREENxT6tW1HoK8ypY1SxRMZTcVPm7R94rH4PZNhX7d');
  });
});

describe('codes Beta', () => {
  it('normalise la saisie', () => {
    expect(normalizeBetaCode(' kb-abcd efgh ')).toBe('KB-ABCDEFGH');
    expect(BETA_CODE_RE.test(normalizeBetaCode('abcdefgh'))).toBe(true);
  });
});
