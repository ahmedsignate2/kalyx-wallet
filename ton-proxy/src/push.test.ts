// node --experimental-strip-types --test src/push.test.ts
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chunk, countEvmReceived, deadTokens, evmTransfersBody, isExpoToken, lookbackBlocks, parseBtcReceived, parseHex, parseRegistration, parseSolSigs, parseTonReceived, receivedMessage, pollEveryMs, solReceived, solSigsBody, tonRaw } from './push.ts';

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

test('inscription : réseaux et adresses contrôlés, doublons fusionnés, borne de 8', () => {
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
  assert.equal(bad(Array.from({ length: 9 }, () => ({ chain: 'eth-mainnet', address: EVM }))), false);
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

const TON_FRIENDLY = 'EQCD39VS5jcptHL8vMjEXrzGaRcCVYto7HUn4bpAOg8xqB2N';
const TON_RAW = '0:83dfd552e63729b472fcbcc8c45ebcc6691702558b68ec7527e1ba403a0f31a8';

test('TON : adresse conviviale → brute, brute acceptée, le reste refusé', () => {
  assert.equal(tonRaw(TON_FRIENDLY), TON_RAW);
  assert.equal(tonRaw(TON_RAW.toUpperCase().replace('0:', '0:')), TON_RAW);
  assert.equal(tonRaw('trop-court'), null);
  assert.equal(tonRaw('!'.repeat(48)), null);
  const ok = parseRegistration({ token: TOKEN, watch: [{ chain: 'ton-mainnet', address: TON_FRIENDLY }] });
  assert.ok(ok.ok && ok.value.watch[0].address === TON_FRIENDLY);
  assert.equal(parseRegistration({ token: TOKEN, watch: [{ chain: 'ton-mainnet', address: EVM }] }).ok, false);
  assert.match(receivedMessage(TOKEN, 'fr', ['ton-mainnet']).body, /sur TON\./);
});

test('notification : priorité haute (Android la retarde sinon quand le téléphone dort)', () => {
  assert.equal(receivedMessage(TOKEN, 'en', ['eth-mainnet']).priority, 'high');
});

const ev = (timestamp: number, action: unknown, extra: object = {}) => ({ timestamp, in_progress: false, actions: [action], ...extra });
const tonIn = (amount: number, to = TON_RAW) => ({ type: 'TonTransfer', status: 'ok', TonTransfer: { recipient: { address: to }, amount } });
const jetIn = (verification: string, to = TON_RAW) => ({ type: 'JettonTransfer', status: 'ok', JettonTransfer: { recipient: { address: to }, jetton: { verification } } });

test('TON : TON reçu au-dessus de la poussière oui, jeton de liste blanche oui, spam / poussière / envoi / échec non', () => {
  const r = (events: unknown[], after = 100) => parseTonReceived(TON_RAW, { events }, after);
  assert.deepEqual(r([ev(200, tonIn(500_000_000))]), { newest: 200, received: true });
  assert.equal(r([ev(200, jetIn('whitelist'))]).received, true);
  assert.equal(r([ev(200, jetIn('none'))]).received, false); // jeton de spam
  assert.equal(r([ev(200, tonIn(10_000))]).received, false); // poussière
  assert.equal(r([ev(200, tonIn(500_000_000, '0:' + 'a'.repeat(64)))]).received, false); // pas pour nous
  assert.equal(r([ev(200, { ...tonIn(500_000_000), status: 'failed' })]).received, false);
  assert.equal(r([ev(90, tonIn(500_000_000))]).received, false); // avant le curseur
  assert.equal(r([ev(200, tonIn(500_000_000), { in_progress: true })]).newest, null); // pas encore terminé : on attend
  assert.deepEqual(r([]), { newest: null, received: false });
  assert.deepEqual(parseTonReceived(TON_RAW, null, 0), { newest: null, received: false });
});

test('première vérification : seuls les transferts postérieurs à l\'inscription comptent (EVM et Solana)', () => {
  const since = Date.parse('2026-12-07T00:10:00Z');
  const reply = { result: { transfers: [
    { to: EVM, category: 'external', value: 1, metadata: { blockTimestamp: '2026-12-07T00:12:00.000Z' }, rawContract: {} },
    { to: EVM, category: 'external', value: 2, metadata: { blockTimestamp: '2026-12-07T00:05:00.000Z' }, rawContract: {} },
  ] } };
  assert.equal(countEvmReceived('eth-mainnet', EVM, reply, since), 1);
  assert.equal(countEvmReceived('eth-mainnet', EVM, reply), 2); // sans date : tout compte (vérifications suivantes)
  assert.ok(lookbackBlocks('eth-mainnet') > 0 && lookbackBlocks('inconnu') > 0);
  assert.equal(JSON.parse(evmTransfersBody(EVM, 5)).params[0].withMetadata, true);
  const sigs = { result: [{ signature: 'S2', err: null, blockTime: Math.floor(since / 1000) + 60 }, { signature: 'S1', err: null, blockTime: Math.floor(since / 1000) - 600 }] };
  assert.deepEqual(parseSolSigs(sigs, since), { newest: 'S2', ok: ['S2'] });
  assert.deepEqual(parseSolSigs(sigs), { newest: 'S2', ok: ['S2', 'S1'] });
});

const BTC = 'bc1qar0srrr7xfkvy5l643lydnw9re59gtzzwf5mdq';
const btcTx = (txid: string, o: { to?: string; value?: number; from?: string; confirmed?: boolean; time?: number }) => ({
  txid,
  vin: [{ prevout: { scriptpubkey_address: o.from ?? 'bc1qautre0000000000000000000000000000000000' } }],
  vout: [{ scriptpubkey_address: o.to ?? BTC, value: o.value ?? 50_000 }],
  status: { confirmed: o.confirmed ?? false, block_time: o.time },
});

test('BTC : reçu oui (même non confirmé), dépense avec monnaie rendue non, poussière non, déjà vu non', () => {
  const r = (txs: unknown, seen: string[] = [], since = 0) => parseBtcReceived(BTC, txs, seen, since);
  assert.equal(r([btcTx('a1', {})]).received, true);
  assert.equal(r([btcTx('a1', { from: BTC })]).received, false); // l'utilisateur dépense : le reste lui revient
  assert.equal(r([btcTx('a1', { value: 546 })]).received, false); // poussière
  assert.equal(r([btcTx('a1', { to: 'bc1qautre0000000000000000000000000000000000' })]).received, false);
  assert.equal(r([btcTx('a1', {})], ['a1']).received, false);
  assert.deepEqual(r([btcTx('b2', {}), btcTx('a1', {})], ['a1']).seen, ['b2', 'a1']);
  assert.deepEqual(r(null), { received: false, seen: [] });
  assert.equal(r(Array.from({ length: 30 }, (_, i) => btcTx('t' + i, { from: BTC }))).seen.length, 20);
});

test('BTC : première vérification, les transactions confirmées avant l\'inscription sont ignorées', () => {
  const since = Date.parse('2026-12-07T00:10:00Z');
  const before = Math.floor(since / 1000) - 3600;
  const after = Math.floor(since / 1000) + 60;
  assert.equal(parseBtcReceived(BTC, [btcTx('old', { confirmed: true, time: before })], [], since).received, false);
  assert.equal(parseBtcReceived(BTC, [btcTx('new', { confirmed: true, time: after })], [], since).received, true);
  assert.equal(parseBtcReceived(BTC, [btcTx('mem', {})], [], since).received, true);
});

test('inscription BTC : adresses bech32 et classiques, EVM refusée', () => {
  assert.ok(parseRegistration({ token: TOKEN, watch: [{ chain: 'btc-mainnet', address: BTC }] }).ok);
  assert.ok(parseRegistration({ token: TOKEN, watch: [{ chain: 'btc-mainnet', address: '1BvBMSEYstWetqTFn5Au4m4GFg7xJaNVN2' }] }).ok);
  assert.equal(parseRegistration({ token: TOKEN, watch: [{ chain: 'btc-mainnet', address: EVM }] }).ok, false);
  assert.match(receivedMessage(TOKEN, 'fr', ['btc-mainnet']).body, /sur Bitcoin\./);
});

test('rythme : chaque minute si l\'app a été ouverte il y a moins de 15 min, toutes les 5 min sinon', () => {
  const now = 10_000_000_000;
  assert.ok(pollEveryMs(now - 60_000, now) < 60_000);
  assert.ok(pollEveryMs(now - 3_600_000, now) > 280_000);
});
