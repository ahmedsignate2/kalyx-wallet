// node --experimental-strip-types --test src/push.test.ts
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chunk, countEvmReceived, deadTokens, evmTransfersBody, isExpoToken, parseHex, parseRegistration, parseSolSigs, receivedMessage, solReceived, solSigsBody } from './push.ts';

const TOKEN = 'ExponentPushToken[abcDEF123456_-xyz]';
const EVM = '0x2baea9c6b912964949770c1ca509de7edfde8244';
const SOL = '46L3QPmk7daHeDgegZCPCTkXegotaoRpwoVpDMnxhpVP';

test('jeton Expo : seulement le bon format', () => {
  assert.equal(isExpoToken(TOKEN), true);
  assert.equal(isExpoToken('ExpoPushToken[abcDEF123456xyz]'), true);
  assert.equal(isExpoToken('n-importe-quoi'), false);
  assert.equal(isExpoToken('ExponentPushToken[x]'), false);
  assert.equal(isExpoToken(42), false);
});

test('inscription : réseaux et adresses contrôlés, doublons fusionnés, borne de 6', () => {
  const ok = parseRegistration({ token: TOKEN, lang: 'fr', watch: [{ chain: 'eth-mainnet', address: EVM.toUpperCase().replace('0X', '0x') }, { chain: 'eth-mainnet', address: EVM }, { chain: 'solana-mainnet', address: SOL }] });
  assert.ok(ok.ok);
  if (ok.ok) {
    assert.equal(ok.value.watch.length, 2);
    assert.equal(ok.value.watch[0].address, EVM);
    assert.equal(ok.value.lang, 'fr');
  }
  const bad = (w: unknown) => parseRegistration({ token: TOKEN, watch: w }).ok;
  assert.equal(bad([{ chain: 'eth-sepolia', address: EVM }]), false); // réseau d'essai
  assert.equal(bad([{ chain: 'inconnu', address: EVM }]), false);
  assert.equal(bad([{ chain: 'eth-mainnet', address: SOL }]), false);
  assert.equal(bad([{ chain: 'solana-mainnet', address: EVM }]), false);
  assert.equal(bad(Array.from({ length: 7 }, () => ({ chain: 'eth-mainnet', address: EVM }))), false);
  assert.equal(parseRegistration({ token: 'x', watch: [] }).ok, false);
  const l = parseRegistration({ token: TOKEN, lang: 'zz!', watch: [] });
  assert.ok(l.ok && l.value.lang === 'en');
});

test('texte de la notification : le réseau seulement, jamais de montant ni d\'adresse', () => {
  const m = receivedMessage(TOKEN, 'fr', ['base-mainnet', 'base-mainnet', 'solana-mainnet']);
  assert.equal(m.body, 'Nouveau transfert reçu sur Base, Solana.');
  assert.equal(receivedMessage(TOKEN, 'xx', ['eth-mainnet']).body, 'New transfer received on Ethereum.');
  assert.doesNotMatch(JSON.stringify(m), /0x|\d+(?:[.,]\d+)?\s?(?:USD|EUR|ETH|SOL)/);
});

test('EVM : native et jetons connus oui, jetons inconnus (spam) non, envois non', () => {
  const USDC = '0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48';
  const reply = { result: { transfers: [
    { to: EVM, category: 'external', value: 0.5, rawContract: { address: null } },
    { to: EVM, category: 'erc20', value: 20, rawContract: { address: USDC } },
    { to: EVM, category: 'erc20', value: 1e6, rawContract: { address: '0x1111111111111111111111111111111111111111' } },
    { to: '0x2222222222222222222222222222222222222222', category: 'external', value: 5, rawContract: {} },
    { to: EVM, category: 'external', value: 0, rawContract: {} },
  ] } };
  assert.equal(countEvmReceived('eth-mainnet', EVM, reply), 2);
  assert.equal(countEvmReceived('eth-mainnet', EVM, { result: {} }), 0);
  assert.equal(countEvmReceived('eth-mainnet', EVM, null), 0);
  assert.equal(parseHex('0x10'), 16);
  assert.equal(parseHex('zz'), null);
  const b = JSON.parse(evmTransfersBody(EVM, 255));
  assert.equal(b.params[0].fromBlock, '0xff');
  assert.equal(b.params[0].toAddress, EVM);
});

test('Solana : signatures, curseur, échecs ignorés', () => {
  const r = parseSolSigs({ result: [{ signature: 'S3', err: null }, { signature: 'S2', err: { InstructionError: [0, 'x'] } }, { signature: 'S1', err: null }] });
  assert.deepEqual(r, { newest: 'S3', ok: ['S3', 'S1'] });
  assert.deepEqual(parseSolSigs({ result: [] }), { newest: null, ok: [] });
  assert.deepEqual(parseSolSigs(null), { newest: null, ok: [] });
  const b = JSON.parse(solSigsBody(SOL, 'ABC', 5));
  assert.equal(b.params[1].until, 'ABC');
  assert.equal(JSON.parse(solSigsBody(SOL, null, 1)).params[1].until, undefined);
});

const tx = (o: { pre: number; post: number; preTok?: unknown[]; postTok?: unknown[]; err?: unknown }) => ({
  result: { meta: { err: o.err ?? null, preBalances: [o.pre], postBalances: [o.post], preTokenBalances: o.preTok ?? [], postTokenBalances: o.postTok ?? [] }, transaction: { message: { accountKeys: [{ pubkey: SOL }] } } },
});
const USDC_SOL = 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v';

test('Solana : SOL reçu au-dessus de la poussière, envoi non, poussière non', () => {
  assert.equal(solReceived(SOL, tx({ pre: 1_000_000, post: 6_000_000 })), true);
  assert.equal(solReceived(SOL, tx({ pre: 6_000_000, post: 1_000_000 })), false);
  assert.equal(solReceived(SOL, tx({ pre: 1_000_000, post: 1_000_010 })), false);
  assert.equal(solReceived(SOL, tx({ pre: 1_000_000, post: 9_000_000, err: { x: 1 } })), false);
  assert.equal(solReceived('Autre', tx({ pre: 1_000_000, post: 9_000_000 })), false);
});

test('Solana : jeton connu reçu oui, jeton inconnu non, baisse non', () => {
  const bal = (mint: string, amount: string) => ({ owner: SOL, mint, uiTokenAmount: { amount } });
  assert.equal(solReceived(SOL, tx({ pre: 5, post: 5, preTok: [bal(USDC_SOL, '1000')], postTok: [bal(USDC_SOL, '5000')] })), true);
  assert.equal(solReceived(SOL, tx({ pre: 5, post: 5, postTok: [bal(USDC_SOL, '5000')] })), true);
  assert.equal(solReceived(SOL, tx({ pre: 5, post: 5, postTok: [bal('MintInconnu1111111111111111111111111111111111', '9999999')] })), false);
  assert.equal(solReceived(SOL, tx({ pre: 5, post: 5, preTok: [bal(USDC_SOL, '5000')], postTok: [bal(USDC_SOL, '1000')] })), false);
});

test('Expo : jetons morts retrouvés par rang, lots de 100', () => {
  const msgs = [{ to: 'a' }, { to: 'b' }, { to: 'c' }];
  assert.deepEqual(deadTokens(msgs, { data: [{ status: 'ok' }, { status: 'error', details: { error: 'DeviceNotRegistered' } }, { status: 'error', details: { error: 'MessageRateExceeded' } }] }), ['b']);
  assert.deepEqual(deadTokens(msgs, null), []);
  assert.deepEqual(chunk([1, 2, 3, 4, 5], 2), [[1, 2], [3, 4], [5]]);
});
