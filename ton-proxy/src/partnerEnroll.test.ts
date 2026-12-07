// node --experimental-strip-types --test src/partnerEnroll.test.ts
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { codeExpiry, dealWindow, enrollMessage, enrollVerdict, isPartnerCode, newPartnerCode, normalizePartnerCode, parseEnroll, partnerCodeHash, walletIsFresh } from './partnerEnroll.ts';

const ADDR = '0x84E90B03E29C28B22C645AD6C0BADC9574995EB3';
const DEV = 'h-partner-device-0000000000000000';
const SIG = `0x${'ab'.repeat(65)}`;

test('code : généré, normalisé, reconnu', () => {
  const c = newPartnerCode(new Uint8Array(16).map((_, i) => i * 7));
  assert.match(c, /^KP-[A-Z2-9]{4}-[A-Z2-9]{4}-[A-Z2-9]{4}-[A-Z2-9]{4}$/);
  assert.equal(isPartnerCode(c), true);
  assert.equal(normalizePartnerCode(c.toLowerCase().replaceAll('-', ' ')), c);
  assert.equal(normalizePartnerCode('KB-ABCDEFGH'), '');
  assert.equal(normalizePartnerCode('KP-ABCD'), '');
  assert.equal(normalizePartnerCode(42), '');
  assert.throws(() => newPartnerCode(new Uint8Array(4)));
});

test('un code de parrainage ordinaire (7 caractères) n\'est pas un code d\'inscription', () => {
  assert.equal(isPartnerCode('N8CKTNV'), false);
});

test('l\'empreinte ne contient pas le code et ne dépend pas de la mise en forme', async () => {
  const h1 = await partnerCodeHash('KP-2345-6789-ABCD-EFGH');
  const h2 = await partnerCodeHash('kp 2345 6789 abcd efgh');
  assert.equal(h1, h2);
  assert.match(h1, /^[0-9a-f]{64}$/);
  assert.equal(h1.includes('2345'), false);
  assert.notEqual(h1, await partnerCodeHash('KP-2345-6789-ABCD-EFGJ'));
});

test('message signé : code, wallet (minuscules) et appareil', () => {
  const m = enrollMessage('kp-2345-6789-abcd-efgh', ADDR, DEV);
  assert.equal(m, `Kalyx partner enrollment\nCode: KP-2345-6789-ABCD-EFGH\nWallet: ${ADDR.toLowerCase()}\nDevice: ${DEV}`);
});

test('demande : champs validés', () => {
  const ok = parseEnroll({ code: 'kp-2345-6789-abcd-efgh', address: ADDR, device: DEV, sig: SIG });
  assert.equal(ok.ok, true);
  if (ok.ok) assert.equal(ok.value.address, ADDR.toLowerCase());
  assert.deepEqual(parseEnroll({ code: 'x', address: ADDR, device: DEV, sig: SIG }), { ok: false, error: 'bad code' });
  assert.deepEqual(parseEnroll({ code: 'KP-2345-6789-ABCD-EFGH', address: '0x12', device: DEV, sig: SIG }), { ok: false, error: 'bad address' });
  assert.deepEqual(parseEnroll({ code: 'KP-2345-6789-ABCD-EFGH', address: ADDR, device: 'court', sig: SIG }), { ok: false, error: 'bad device' });
  assert.deepEqual(parseEnroll({ code: 'KP-2345-6789-ABCD-EFGH', address: ADDR, device: DEV, sig: '0x12' }), { ok: false, error: 'bad signature' });
  assert.deepEqual(parseEnroll(null), { ok: false, error: 'bad body' });
});

test('état du code : ouvert, expiré, utilisé, révoqué, inconnu', () => {
  const now = 1_000_000;
  assert.equal(enrollVerdict({ status: 'open', expires_at: now + 1 }, now), 'ok');
  assert.equal(enrollVerdict({ status: 'open', expires_at: now }, now), 'expired');
  assert.equal(enrollVerdict({ status: 'used', expires_at: now + 99 }, now), 'used');
  assert.equal(enrollVerdict({ status: 'revoked', expires_at: now + 99 }, now), 'revoked');
  assert.equal(enrollVerdict(null, now), 'unknown');
});

test('wallet neuf : tous les réseaux à 0, sinon refus (réseau muet = refus)', () => {
  assert.equal(walletIsFresh([0, 0, 0, 0, 0, 0, 0], 7), true);
  assert.equal(walletIsFresh([0, 0, 1, 0, 0, 0, 0], 7), false);
  assert.equal(walletIsFresh([0, 0, null, 0, 0, 0, 0], 7), false);
  assert.equal(walletIsFresh([0, 0, 0], 7), false);
  assert.equal(walletIsFresh([], 0), false);
  assert.equal(walletIsFresh([0.5, 0, 0, 0, 0, 0, 0], 7), false);
});

test('période de 30 jours à partir de l\'inscription, code valable 7 jours', () => {
  const w = dealWindow(1_000);
  assert.equal(w.endMs - w.startMs, 30 * 86_400_000);
  assert.equal(codeExpiry(1_000) - 1_000, 7 * 86_400_000);
});
