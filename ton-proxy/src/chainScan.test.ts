// node --experimental-strip-types --test src/chainScan.test.ts
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { etherscanFunding, etherscanScan, evmFunding, evmScan, firstBlockAtOrAfter, solanaFunding, solanaScan, type RelayGet, type Rpc } from './chainScan.ts';
import { SOLANA_FEE_TX } from './commissionProof.fixtures.ts';
import { TRANSFER_TOPIC } from './commissionProof.ts';

const FEE = '46L3QPmk7daHeDgegZCPCTkXegotaoRpwoVpDMnxhpVP';
const PAYER = '9Xd8RtngB7mu5342Hc9kN7PYAdH4uwRP7sN8MK6C2ECc';
const REF = '0x8f98fdf1e267959cd50d1690d7141b5abee8e0e1';
const PARTNER = '0x5555555555555555555555555555555555555555';
const FEE_EVM = '0x7411b6a0b4df0f3a0bab9fe2c5d5cb47ddbdb69b';
const START = Date.parse('2026-12-10T00:00:00Z');
const END = Date.parse('2027-01-10T00:00:00Z');
const clone = <T>(x: T): T => JSON.parse(JSON.stringify(x));

/** Transaction Solana du fixture, avec une commission de `units` unités USDC. */
const solTx = (units: number) => {
  const t = clone(SOLANA_FEE_TX) as typeof SOLANA_FEE_TX;
  t.meta.preTokenBalances = t.meta.preTokenBalances.map((b) => (b.owner === FEE ? { ...b, uiTokenAmount: { ...b.uiTokenAmount, amount: '0' } } : b));
  t.meta.postTokenBalances = t.meta.postTokenBalances.map((b) => (b.owner === FEE ? { ...b, uiTokenAmount: { ...b.uiTokenAmount, amount: String(units) } } : b));
  return t;
};

test('Solana : seules les transactions de la période et réussies comptent, et la commission est celle lue sur la chaîne', async () => {
  const inside = Math.floor((START + 86_400_000) / 1000);
  const rpc: Rpc = async (_u, method, params) => {
    if (method === 'getSignaturesForAddress') {
      return [
        { signature: 'AFTER', blockTime: Math.floor(END / 1000) + 5, err: null },
        { signature: 'FAILED', blockTime: inside, err: { x: 1 } },
        { signature: 'OK1', blockTime: inside, err: null },
        { signature: 'BEFORE', blockTime: Math.floor(START / 1000) - 5, err: null },
      ];
    }
    if (method === 'getTransaction') return (params[0] as string) === 'OK1' ? solTx(25_000) : null;
    throw new Error('inattendu ' + method);
  };
  const s = await solanaScan(rpc, 'x', FEE, [{ sol: PAYER, ref: REF }], START, END);
  assert.equal(s.received.length, 1);
  assert.deepEqual([s.received[0].tx, s.received[0].referee, s.received[0].cents, s.received[0].micros], ['OK1', REF, 2, 25_000]);
});

test('Solana : une commission reçue en SOL est signalée pour contrôle à la main, jamais comptée', async () => {
  const t = solTx(0) as unknown as { meta: { preBalances: number[]; postBalances: number[] }; transaction: { message: { accountKeys: { pubkey: string; signer?: boolean }[] } } };
  t.transaction.message.accountKeys.push({ pubkey: FEE, signer: false });
  const i = t.transaction.message.accountKeys.length - 1;
  t.meta.preBalances = Array(i + 1).fill(0);
  t.meta.postBalances = Array(i + 1).fill(0);
  t.meta.postBalances[i] = 5000;
  const inside = Math.floor((START + 86_400_000) / 1000);
  const rpc: Rpc = async (_u, m) => (m === 'getSignaturesForAddress' ? [{ signature: 'SOLFEE', blockTime: inside, err: null }] : t);
  const s = await solanaScan(rpc, 'x', FEE, [{ sol: PAYER, ref: REF }], START, END);
  assert.equal(s.received.length, 0);
  assert.equal(s.manual.length, 1);
  assert.match(s.manual[0].reason, /SOL/);
});

test('Solana : un nœud qui plante ne fait rien compter et le dit', async () => {
  const rpc: Rpc = async () => {
    throw new Error('429');
  };
  const s = await solanaScan(rpc, 'x', FEE, [{ sol: PAYER, ref: REF }], START, END);
  assert.equal(s.received.length, 0);
  assert.match(s.warnings[0], /lecture impossible/);
});

test('dichotomie : premier bloc dont l’horodatage atteint la date', async () => {
  const rpc: Rpc = async (_u, _m, p) => ({ timestamp: `0x${(1000 + Number(BigInt(p[0] as string)) * 2).toString(16)}` });
  assert.equal(await firstBlockAtOrAfter(rpc, 'x', 1000 + 2 * 40, 100), 40);
  assert.equal(await firstBlockAtOrAfter(rpc, 'x', 1000 + 2 * 40 + 1, 100), 41);
});

const pad = (a: string) => `0x${'0'.repeat(24)}${a.slice(2).toLowerCase()}`;
const word = (n: bigint) => `0x${n.toString(16).padStart(64, '0')}`;
const USDC_BASE = '0x833589fcd6edb6e08f4c7c32d4f71b54bda02913';

test('EVM : seuls les transferts venant d’un filleul sont comptés ; un inconnu est ignoré', async () => {
  const TS = Math.floor(START / 1000);
  const rpc: Rpc = async (_u, m, p) => {
    if (m === 'eth_blockNumber') return '0x64';
    if (m === 'eth_getBlockByNumber') {
      const n = p[0] === '0x0' ? 0 : Number(BigInt(p[0] as string));
      return { timestamp: `0x${(TS + n * 1000).toString(16)}` };
    }
    if (m === 'eth_getLogs') return [{ transactionHash: '0xaaa' }, { transactionHash: '0xbbb' }];
    if (m === 'eth_getTransactionByHash') return { from: p[0] === '0xaaa' ? REF : '0x9999999999999999999999999999999999999999' };
    if (m === 'eth_getTransactionReceipt') return { status: '0x1', blockNumber: '0x5', logs: [{ address: USDC_BASE, topics: [TRANSFER_TOPIC, pad(REF), pad(FEE_EVM)], data: word(25_000n) }] };
    throw new Error('inattendu ' + m);
  };
  const s = await evmScan(rpc, [{ id: 8453, name: 'Base', url: 'x' }], FEE_EVM, new Set([REF]), START, START + 50 * 1000 * 1000);
  assert.deepEqual(s.received.map((r) => [r.tx, r.referee, r.cents, r.micros]), [['0xaaa', REF, 2, 25_000]]);
});

test('financement Solana : une transaction commune avec le wallet du partenaire écarte le filleul', async () => {
  const PSOL = 'PartnerSo1anaWa11et11111111111111111111111';
  const withPartner = { transaction: { message: { accountKeys: [{ pubkey: PSOL }, { pubkey: PAYER }] } } };
  const rpc: Rpc = async (_u, m) => (m === 'getSignaturesForAddress' ? [{ signature: 'S1', blockTime: 1, err: null }] : withPartner);
  const r = await solanaFunding(rpc, 'x', new Set([PSOL]), [{ sol: PAYER, ref: REF }]);
  assert.equal(r.blocked.length, 1);
  assert.equal(r.blocked[0].address, REF);
  // Sans wallet Solana lié pour le partenaire : rien n'est contrôlable, et on le dit.
  const none = await solanaFunding(rpc, 'x', new Set(), [{ sol: PAYER, ref: REF }]);
  assert.equal(none.blocked.length, 0);
  assert.match(none.warnings[0], /aucun wallet Solana lié/);
});

test('financement EVM : un transfert de stables du partenaire vers un filleul écarte le filleul', async () => {
  const rpc: Rpc = async (_u, m, p) => {
    if (m === 'eth_blockNumber') return '0x64';
    if (m === 'eth_getBlockByNumber') return { timestamp: `0x${(Math.floor(START / 1000) + Number(BigInt(p[0] as string)) * 10).toString(16)}` };
    if (m === 'eth_getLogs') {
      const topics = (p[0] as { topics: unknown[] }).topics;
      const fromPartner = Array.isArray(topics[1]) && (topics[1] as string[]).includes(pad(PARTNER));
      return fromPartner ? [{ topics: [TRANSFER_TOPIC, pad(PARTNER), pad(REF)] }] : [];
    }
    throw new Error('inattendu ' + m);
  };
  const r = await evmFunding(rpc, [{ id: 8453, name: 'Base', url: 'x' }], new Set([PARTNER]), new Set([REF]), START, END);
  assert.deepEqual(r.blocked.map((b) => b.address), [REF]);
  assert.ok(r.warnings.some((w) => /monnaie native/.test(w)));
});

const USDC_ETH = '0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48';
const ok = (result: unknown[]) => ({ status: '1', message: 'OK', result });
const none = { status: '0', message: 'No transactions found', result: [] };
const inWin = String(Math.floor((START + 86_400_000) / 1000));

test('Etherscan : seule la transaction envoyée par un filleul compte, valeur exacte lue sur la chaîne', async () => {
  const get: RelayGet = async (path) => {
    if (path.includes('action=tokentx') && path.includes(`address=${FEE_EVM}`))
      return ok([
        { hash: '0xAAA', from: '0xrouter', to: FEE_EVM, contractAddress: USDC_ETH, value: '25000', tokenDecimal: '6', timeStamp: inWin },
        { hash: '0xBBB', from: '0xrouter', to: FEE_EVM, contractAddress: USDC_ETH, value: '99999999', tokenDecimal: '6', timeStamp: inWin }, // pas d'un filleul
        { hash: '0xCCC', from: '0xrouter', to: FEE_EVM, contractAddress: '0x2222222222222222222222222222222222222222', value: '5000000', tokenDecimal: '6', timeStamp: inWin }, // jeton inconnu
        { hash: '0xDDD', from: '0xrouter', to: FEE_EVM, contractAddress: USDC_ETH, value: '5000000', tokenDecimal: '6', timeStamp: String(Math.floor(START / 1000) - 10) }, // avant la période
      ]);
    if (path.includes('action=txlist') && path.includes(`address=${REF}`)) return ok([{ hash: '0xAAA', from: REF, isError: '0' }, { hash: '0xDDD', from: REF, isError: '0' }, { hash: '0xCCC', from: REF, isError: '1' }]);
    return none;
  };
  const s = await etherscanScan(get, [{ id: 1, name: 'Ethereum' }], FEE_EVM, new Set([REF]), START, END);
  assert.deepEqual(s.received.map((r) => [r.tx, r.referee, r.cents, r.micros]), [['0xaaa', REF, 2, 25_000]]);
});

test('Etherscan : réseau refusé (plan payant) = rien compté et signalé', async () => {
  const get: RelayGet = async () => ({ status: '0', message: 'NOTOK', result: 'Free API access is not supported for this chain.' });
  const s = await etherscanScan(get, [{ id: 10, name: 'Optimism' }], FEE_EVM, new Set([REF]), START, END);
  assert.equal(s.received.length, 0);
  assert.match(s.warnings[0], /lecture impossible/);
});

test('Etherscan : un envoi d’ETH natif du partenaire à un filleul écarte le filleul', async () => {
  const get: RelayGet = async (path) => (path.includes('action=txlist') ? ok([{ hash: '0xFUND', from: PARTNER, to: REF }]) : none);
  const r = await etherscanFunding(get, [{ id: 1, name: 'Ethereum' }], new Set([PARTNER]), new Set([REF]), START);
  assert.deepEqual(r.blocked.map((b) => b.address), [REF]);
});
