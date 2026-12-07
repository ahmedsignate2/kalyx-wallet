// node --experimental-strip-types --test src/commissionProof.test.ts
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { evmCommission, solanaCommission, TRANSFER_TOPIC, unitsToCents } from './commissionProof.ts';
import { SOLANA_FEE_TX } from './commissionProof.fixtures.ts';

const FEE_OWNER = '46L3QPmk7daHeDgegZCPCTkXegotaoRpwoVpDMnxhpVP';
const PAYER = '9Xd8RtngB7mu5342Hc9kN7PYAdH4uwRP7sN8MK6C2ECc';
const clone = <T>(x: T): T => JSON.parse(JSON.stringify(x));

test('Solana, vraie transaction : +7 500 unités USDC reçues par le compte de commission', () => {
  const p = solanaCommission(SOLANA_FEE_TX, FEE_OWNER, PAYER);
  assert.equal(p.ok, true);
  if (p.ok) {
    assert.match(p.detail, /7500 unités USDC/);
    assert.equal(p.cents, 0); // 0,0075 $ : moins d'un centime, jamais arrondi vers le haut
  }
});

test('Solana : un autre filleul que le payeur est refusé', () => {
  const p = solanaCommission(SOLANA_FEE_TX, FEE_OWNER, '0xautre');
  assert.deepEqual(p, { ok: false, reason: "le payeur n'est pas le filleul" });
});

test('Solana : transaction échouée, introuvable, ou filleul = portefeuille de commission', () => {
  const failed = clone(SOLANA_FEE_TX) as { meta: { err: unknown } };
  failed.meta.err = { InstructionError: [0, 'Custom'] };
  assert.equal(solanaCommission(failed, FEE_OWNER, PAYER).ok, false);
  assert.equal(solanaCommission(null, FEE_OWNER, PAYER).ok, false);
  const self = clone(SOLANA_FEE_TX) as { transaction: { message: { accountKeys: { pubkey: string }[] } } };
  self.transaction.message.accountKeys[0].pubkey = FEE_OWNER;
  assert.deepEqual(solanaCommission(self, FEE_OWNER, FEE_OWNER), { ok: false, reason: 'le filleul est le portefeuille de commission' });
});

test('Solana : une baisse du solde ou une commission dans un autre jeton ne compte pas', () => {
  const down = clone(SOLANA_FEE_TX) as { meta: { preTokenBalances: { owner: string; uiTokenAmount: { amount: string } }[]; postTokenBalances: { owner: string; uiTokenAmount: { amount: string } }[] } };
  for (const b of down.meta.postTokenBalances) if (b.owner === FEE_OWNER) b.uiTokenAmount.amount = '1';
  const p = solanaCommission(down, FEE_OWNER, PAYER);
  assert.equal(p.ok, false);
  const other = clone(SOLANA_FEE_TX) as { meta: { postTokenBalances: { owner: string; mint: string }[] } };
  for (const b of other.meta.postTokenBalances) if (b.owner === FEE_OWNER) b.mint = 'So11111111111111111111111111111111111111112';
  const q = solanaCommission(other, FEE_OWNER, PAYER);
  assert.equal(q.ok, false);
  if (!q.ok) assert.match(q.reason, /autre jeton/);
});

test('unitsToCents : exact, vers le bas, jamais négatif', () => {
  assert.equal(unitsToCents(5_000_000n, 6), 500);
  assert.equal(unitsToCents(4_999_999n, 6), 499);
  assert.equal(unitsToCents(5n * 10n ** 18n, 18), 500);
  assert.equal(unitsToCents(0n, 6), 0);
  assert.equal(unitsToCents(-5n, 6), 0);
});

const REFEREE = '0x8f98fdf1e267959cd50d1690d7141b5abee8e0e1';
const FEE_EVM = '0x7411b6a0b4df0f3a0bab9fe2c5d5cb47ddbdb69b';
const USDC_BASE = '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913';
const pad = (a: string) => `0x${'0'.repeat(24)}${a.slice(2).toLowerCase()}`;
const word = (n: bigint) => `0x${n.toString(16).padStart(64, '0')}`;
const transfer = (token: string, to: string, units: bigint) => ({ address: token, topics: [TRANSFER_TOPIC, pad(REFEREE), pad(to)], data: word(units) });

test('EVM : transfert USDC vers le portefeuille de commission', () => {
  const rc = { status: '0x1', logs: [transfer(USDC_BASE, FEE_EVM, 7_500_000n), transfer(USDC_BASE, '0x1111111111111111111111111111111111111111', 99_000_000n)] };
  const p = evmCommission(rc, REFEREE.toUpperCase().replace('0X', '0x'), 8453, FEE_EVM, REFEREE);
  assert.deepEqual(p, { ok: true, cents: 750, micros: 7_500_000, detail: '7500000 unités USDC' });
});

test('EVM : jeton inconnu, mauvais destinataire, mauvais expéditeur, échec : rien ne compte', () => {
  const fake = '0x2222222222222222222222222222222222222222';
  assert.equal(evmCommission({ status: '0x1', logs: [transfer(fake, FEE_EVM, 9_000_000n)] }, REFEREE, 8453, FEE_EVM, REFEREE).ok, false);
  assert.equal(evmCommission({ status: '0x1', logs: [transfer(USDC_BASE, '0x3333333333333333333333333333333333333333', 9_000_000n)] }, REFEREE, 8453, FEE_EVM, REFEREE).ok, false);
  assert.equal(evmCommission({ status: '0x1', logs: [transfer(USDC_BASE, FEE_EVM, 9_000_000n)] }, '0x4444444444444444444444444444444444444444', 8453, FEE_EVM, REFEREE).ok, false);
  assert.equal(evmCommission({ status: '0x0', logs: [transfer(USDC_BASE, FEE_EVM, 9_000_000n)] }, REFEREE, 8453, FEE_EVM, REFEREE).ok, false);
  assert.equal(evmCommission(null, REFEREE, 8453, FEE_EVM, REFEREE).ok, false);
  assert.equal(evmCommission({ status: '0x1', logs: [transfer(USDC_BASE, FEE_EVM, 9_000_000n)] }, REFEREE, 999, FEE_EVM, REFEREE).ok, false);
});

test('EVM : BNB compte 18 décimales, un faux « Transfer » mal formé est ignoré', () => {
  const USDT_BNB = '0x55d398326f99059fF775485246999027B3197955';
  const rc = { status: '0x1', logs: [transfer(USDT_BNB, FEE_EVM, 5n * 10n ** 18n), { address: USDT_BNB, topics: [TRANSFER_TOPIC, pad(REFEREE)], data: word(10n ** 30n) }, { address: USDT_BNB, topics: [TRANSFER_TOPIC, pad(REFEREE), pad(FEE_EVM)], data: '0x12' }] };
  assert.deepEqual(evmCommission(rc, REFEREE, 56, FEE_EVM, REFEREE), { ok: true, cents: 500, micros: 5_000_000, detail: `${5n * 10n ** 18n} unités USDT` });
});

test('EVM : le filleul ne peut pas être le portefeuille de commission', () => {
  assert.equal(evmCommission({ status: '0x1', logs: [transfer(USDC_BASE, FEE_EVM, 9_000_000n)] }, FEE_EVM, 8453, FEE_EVM, FEE_EVM).ok, false);
});
