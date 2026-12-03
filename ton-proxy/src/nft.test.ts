import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ambassadorVerdict, b58decode, b58encode, createAssetData, isBetaCode, isSolAddress, LAUNCH_CAP, LAUNCH_END, LAUNCH_START, launchVerdict } from './nft.ts';
import { keccak256 } from './evmSig.ts';

test('I was there : avant le lancement toujours, puis 200 places sur 6 mois', () => {
  assert.equal(launchVerdict(null, 0), 'not registered');
  assert.equal(launchVerdict(LAUNCH_START - 1, 10_000), 'ok');
  assert.equal(launchVerdict(LAUNCH_START, LAUNCH_CAP - 1), 'ok');
  assert.equal(launchVerdict(LAUNCH_START, LAUNCH_CAP), 'sold out');
  assert.equal(launchVerdict(LAUNCH_END, 0), 'closed');
  assert.equal(new Date(LAUNCH_START).toISOString(), '2027-07-16T00:00:00.000Z');
});

test('Ambassador à partir de 3 filleuls actifs', () => {
  assert.equal(ambassadorVerdict(2), 'friends');
  assert.equal(ambassadorVerdict(3), 'ok');
});

test('base58 aller-retour et adresses Solana', () => {
  const a = '46L3QPmk7daHeDgegZCPCTkXegotaoRpwoVpDMnxhpVP';
  assert.equal(b58encode(b58decode(a)), a);
  assert.equal(b58encode(new Uint8Array([0, 0, 1])), '112');
  assert.ok(isSolAddress(a));
  assert.ok(!isSolAddress('0x7411b6a0b4df0f3a0bab9fe2c5d5cb47ddbdb69b'));
});

test('codes Beta', () => {
  assert.ok(isBetaCode('KB-ABCDEFGH'));
  assert.ok(!isBetaCode('KB-ABCDEFG0'));
});

test('données CreateV1 : discriminant, nom, URI, sans plugin', () => {
  const d = createAssetData('ab', 'c');
  assert.deepEqual([...d], [0, 0, 2, 0, 0, 0, 97, 98, 1, 0, 0, 0, 99, 0]);
});

test('keccak256 (vecteur connu)', () => {
  const h = [...keccak256(new Uint8Array())].map((x) => x.toString(16).padStart(2, '0')).join('');
  assert.equal(h, 'c5d2460186f7233c927e7db2dcc703c0e500b653ca82273b7bfad8045d85a470');
});
