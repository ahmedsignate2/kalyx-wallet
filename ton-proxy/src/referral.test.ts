import { test } from 'node:test';
import assert from 'node:assert/strict';
import { codeFor, DAY, isCode, maskAddress, MONTH, parseSwapReport, rateFor, referrerUntil, savedOn, lifetimeBps } from './referral.ts';

test('adresse raccourcie', () => {
  assert.equal(maskAddress('0x2baea9c6b912964949770c1ca509de7edfde8244'), '0x2bae…8244');
});

const base = { standardBps: 50, redeemedAt: null, swapCount: 0, activations: [] as number[] };
const now = 1_800_000_000_000;

test('code : 7 caractères, stable, insensible à la casse de l’adresse', async () => {
  const a = await codeFor('0xAbC0000000000000000000000000000000000001');
  assert.ok(isCode(a));
  assert.equal(a, await codeFor('0xabc0000000000000000000000000000000000001'));
  assert.notEqual(a, await codeFor('0xabc0000000000000000000000000000000000002'));
});

test('sans parrainage : commission standard', () => {
  assert.deepEqual(rateFor(base, now), { bps: 50, standardBps: 50, lifetimeBps: 50, discountUntil: null, firstFree: false });
});

test('filleul : premier swap gratuit jusqu’à 100 $, puis -50 % pendant 30 jours', () => {
  const f = { ...base, redeemedAt: now - DAY };
  assert.equal(rateFor(f, now, 80).bps, 0);
  assert.equal(rateFor(f, now, 150).bps, 25);
  assert.equal(rateFor({ ...f, swapCount: 1 }, now, 50).bps, 25);
  assert.equal(rateFor({ ...f, swapCount: 1 }, now + 30 * DAY, 50).bps, 50);
  // Gratuité déjà utilisée (swap non vérifiable) : plus de 0 %, la remise de 30 jours reste.
  assert.equal(rateFor({ ...f, freeUsed: true }, now, 50).bps, 25);
  assert.equal(rateFor({ ...f, freeUsed: true }, now, 50).firstFree, false);
});

test('parrain : un mois par ami actif, mis bout à bout, 12 au plus', () => {
  assert.equal(referrerUntil([now, now]), now + 2 * MONTH);
  assert.equal(referrerUntil([now - 5 * MONTH, now]), now + MONTH);
  assert.equal(referrerUntil(Array(20).fill(now)), now + 12 * MONTH);
  assert.equal(rateFor({ ...base, activations: [now - DAY] }, now).bps, 25);
  assert.equal(rateFor({ ...base, activations: [now - 2 * MONTH] }, now).bps, 50);
});

test('paliers à vie : 10 amis 0,10 %, 25 amis 0,05 %', () => {
  assert.equal(lifetimeBps(50, 9), 50);
  assert.equal(lifetimeBps(50, 10), 10);
  assert.equal(lifetimeBps(50, 25), 5);
  const old = Array(10).fill(now - 20 * MONTH);
  assert.equal(rateFor({ ...base, activations: old }, now).bps, 10);
});

test('économie et rapport de swap', () => {
  assert.equal(savedOn(100, 50, 25), 0.25);
  assert.equal(savedOn(100, 30, 40), 0);
  assert.equal(parseSwapReport({ address: '0x2baea9c6b912964949770c1ca509de7edfde8244', chain: 'evm', chainId: 1, tx: '0x' + 'a'.repeat(64), usd: 25 }).ok, true);
  assert.equal(parseSwapReport({ address: '0x2baea9c6b912964949770c1ca509de7edfde8244', chain: 'ton', tx: 'x', usd: 25 }).ok, false);
  assert.equal(parseSwapReport({ address: '0x2baea9c6b912964949770c1ca509de7edfde8244', chain: 'evm', chainId: 1, tx: '0x' + 'a'.repeat(64), usd: -1 }).ok, false);
});

import { MAX_NEW_REFEREES_PER_DAY, JUPITER_PROGRAM } from './referral.ts';
test('constantes du parrainage durci', () => {
  assert.equal(MAX_NEW_REFEREES_PER_DAY, 5);
  assert.match(JUPITER_PROGRAM, /^JUP6/);
});
