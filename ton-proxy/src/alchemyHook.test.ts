// node --experimental-strip-types --test src/alchemyHook.test.ts
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { hookIdOf, hookSignature, nextCursor, parseHookReceipts, parseHooks, sameHex, updateAddressesBody, verifyHook } from './alchemyHook.ts';

const A = '0x2baea9c6b912964949770c1ca509de7edfde8244';
const B = '0x1111111111111111111111111111111111111111';
const USDC = '0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48';

test('configuration : réseaux valides seulement', () => {
  const raw = JSON.stringify({
    'eth-mainnet': { id: 'wh_abc123xyz', key: 'whsec_abcdefgh' },
    'eth-sepolia': { id: 'wh_test12345', key: 'whsec_abcdefgh' },
    'nope-mainnet': { id: 'wh_other1234', key: 'whsec_abcdefgh' },
    'base-mainnet': { id: 'x', key: 'whsec_abcdefgh' },
    'bnb-mainnet': { id: 'wh_bnb12345', key: 'short' },
  });
  assert.deepEqual(parseHooks(raw), [{ slug: 'eth-mainnet', id: 'wh_abc123xyz', key: 'whsec_abcdefgh' }]);
  assert.deepEqual(parseHooks(undefined), []);
  assert.deepEqual(parseHooks('pas du json'), []);
  assert.deepEqual(parseHooks('[]'), []);
});

test('signature : HMAC-SHA256 du corps brut', async () => {
  const body = '{"webhookId":"wh_abc123xyz"}';
  const sig = await hookSignature(body, 'whsec_abcdefgh');
  assert.match(sig, /^[0-9a-f]{64}$/);
  assert.equal(await verifyHook(body, sig, 'whsec_abcdefgh'), true);
  assert.equal(await verifyHook(body, sig.toUpperCase(), 'whsec_abcdefgh'), true);
  assert.equal(await verifyHook(body + ' ', sig, 'whsec_abcdefgh'), false);
  assert.equal(await verifyHook(body, sig, 'autre-cle-1234'), false);
  assert.equal(await verifyHook(body, null, 'whsec_abcdefgh'), false);
  assert.equal(await verifyHook(body, '', 'whsec_abcdefgh'), false);
  assert.equal(sameHex('ab', 'abc'), false);
});

test('identifiant du webhook', () => {
  assert.equal(hookIdOf({ webhookId: 'wh_1' }), 'wh_1');
  assert.equal(hookIdOf({ webhookId: 5 }), null);
  assert.equal(hookIdOf(null), null);
});

test('réception : natif et jeton connu comptent, jeton inconnu et envoi non', () => {
  const payload = {
    webhookId: 'wh_1',
    event: {
      network: 'ETH_MAINNET',
      activity: [
        { fromAddress: B, toAddress: A, blockNum: '0x10', value: 0.5, category: 'external' },
        { fromAddress: B, toAddress: B, blockNum: '0x12', value: 3, category: 'token', rawContract: { address: USDC.toLowerCase() } },
        { fromAddress: B, toAddress: '0x3333333333333333333333333333333333333333', blockNum: '0x11', value: 100, category: 'token', rawContract: { address: '0x9999999999999999999999999999999999999999' } },
        { fromAddress: A, toAddress: B, blockNum: '0x11', value: 0, category: 'external' },
        { fromAddress: B, toAddress: 'pas une adresse', blockNum: '0x11', value: 1, category: 'external' },
      ],
    },
  };
  const r = parseHookReceipts('eth-mainnet', payload);
  assert.equal(r.block, 0x12);
  assert.deepEqual(r.to.sort(), [A, B].sort());
});

test('réception : charge utile invalide', () => {
  assert.deepEqual(parseHookReceipts('eth-mainnet', null), { block: null, to: [] });
  assert.deepEqual(parseHookReceipts('eth-mainnet', { event: { activity: 'x' } }), { block: null, to: [] });
});

test('adresses : corps de la mise à jour, borné', () => {
  const b = JSON.parse(updateAddressesBody('wh_1', [A], [B]));
  assert.deepEqual(b, { webhook_id: 'wh_1', addresses_to_add: [A], addresses_to_remove: [B] });
  const many = Array.from({ length: 150 }, (_, i) => `0x${i.toString(16).padStart(40, '0')}`);
  assert.equal(JSON.parse(updateAddressesBody('wh_1', many, [])).addresses_to_add.length, 100);
});

test('curseur : jamais en arrière, pas de double notification', () => {
  assert.deepEqual(nextCursor(null, 100), { cursor: '100', fresh: true });
  assert.deepEqual(nextCursor('100', 101), { cursor: '101', fresh: true });
  assert.deepEqual(nextCursor('100', 100), { cursor: '100', fresh: false });
  assert.deepEqual(nextCursor('100', 90), { cursor: '100', fresh: false });
  assert.deepEqual(nextCursor('100', null), { cursor: '100', fresh: false });
});
