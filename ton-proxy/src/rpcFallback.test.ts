// node --experimental-strip-types --test src/rpcFallback.test.ts
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PUBLIC_RPC, publicCanServe, publicNodes, raceNodes, staleAllowed, validReply } from './rpcFallback.ts';
import { ALCHEMY_SLUGS } from './rpc.ts';

const req = (id: number, method = 'eth_getBalance') => ({ jsonrpc: '2.0', id, method, params: [] });

test('nœuds publics : réseaux connus du relais, https, sans doublon', () => {
  for (const [slug, urls] of Object.entries(PUBLIC_RPC)) {
    assert.ok(slug === 'solana-mainnet' || slug in ALCHEMY_SLUGS, slug);
    assert.ok(urls.length >= 2, slug);
    assert.equal(new Set(urls).size, urls.length);
    for (const u of urls) assert.match(u, /^https:\/\/[a-z0-9.-]+(\/[\w./-]*)?$/i);
  }
  assert.deepEqual(publicNodes('inconnu'), []);
});

test('méthodes propres à Alchemy / Helius : pas de secours public', () => {
  assert.equal(publicCanServe(['eth_getBalance', 'eth_call']), true);
  assert.equal(publicCanServe(['getBalance', 'getTokenAccountsByOwner']), true);
  assert.equal(publicCanServe(['alchemy_getTokenBalances']), false);
  assert.equal(publicCanServe(['getAssetsByOwner']), false);
  assert.equal(publicCanServe(['eth_getBalance', 'alchemy_getAssetTransfers']), false);
  assert.equal(publicCanServe([]), false);
});

test('copie ancienne : affichage seulement, jamais nonce / frais / blockhash / simulation / envoi', () => {
  for (const m of ['eth_getBalance', 'alchemy_getTokenBalances', 'getBalance', 'getTokenAccountsByOwner', 'getSignaturesForAddress']) assert.equal(staleAllowed([m]), true, m);
  for (const m of ['eth_getTransactionCount', 'eth_gasPrice', 'eth_estimateGas', 'eth_feeHistory', 'getLatestBlockhash', 'getFeeForMessage', 'simulateTransaction', 'eth_call', 'eth_sendRawTransaction', 'sendTransaction']) {
    assert.equal(staleAllowed([m]), false, m);
  }
  assert.equal(staleAllowed(['eth_getBalance', 'eth_gasPrice']), false);
});

test('réponse valide : result présent, même id, pas d\'erreur', () => {
  const body = JSON.stringify(req(7));
  assert.equal(validReply(body, JSON.stringify({ jsonrpc: '2.0', id: 7, result: '0x1' })), true);
  assert.equal(validReply(body, JSON.stringify({ jsonrpc: '2.0', id: 7, result: null })), true); // null est un résultat (tx inconnue)
  assert.equal(validReply(body, JSON.stringify({ jsonrpc: '2.0', id: 7, error: { code: -32000, message: 'x' } })), false);
  assert.equal(validReply(body, JSON.stringify({ jsonrpc: '2.0', id: 8, result: '0x1' })), false);
  assert.equal(validReply(body, '<html>429</html>'), false);
  assert.equal(validReply(body, JSON.stringify({ jsonrpc: '2.0', id: 7 })), false);
});

test('lot : complet, chaque id répondu, aucune erreur', () => {
  const body = JSON.stringify([req(1), req(2)]);
  const ok = [{ id: 2, result: '0x2' }, { id: 1, result: '0x1' }];
  assert.equal(validReply(body, JSON.stringify(ok)), true);
  assert.equal(validReply(body, JSON.stringify([ok[1]])), false);
  assert.equal(validReply(body, JSON.stringify([{ id: 1, result: '0x1' }, { id: 2, error: { code: 1 } }])), false);
  assert.equal(validReply(body, JSON.stringify({ id: 1, result: '0x1' })), false);
});

const answer = (text: string, ok = true) => ({ ok, text: async () => text });

test('course : le premier nœud valide gagne, les morts et les erreurs sont ignorés', async () => {
  const body = JSON.stringify(req(1));
  const good = JSON.stringify({ jsonrpc: '2.0', id: 1, result: '0xabc' });
  const fetcher = async (url: string) => {
    if (url.includes('mort')) throw new Error('réseau');
    if (url.includes('erreur')) return answer(JSON.stringify({ jsonrpc: '2.0', id: 1, error: { code: -32000 } }));
    if (url.includes('429')) return answer('Too many', false);
    return answer(good);
  };
  const r = await raceNodes(['https://mort', 'https://erreur', 'https://429', 'https://bon'], body, fetcher, 500);
  assert.deepEqual(r, { text: good, node: 'https://bon' });
});

test('course : aucun nœud valide → null ; délai dépassé → null sans attendre indéfiniment', async () => {
  const body = JSON.stringify(req(1));
  assert.equal(await raceNodes(['https://a', 'https://b'], body, async () => answer('x', false), 200), null);
  assert.equal(await raceNodes([], body, async () => answer('x'), 200), null);
  const slow = (_u: string, init: { signal: AbortSignal }) => new Promise<never>((_, ko) => init.signal.addEventListener('abort', () => ko(new Error('abort'))));
  const t0 = Date.now();
  assert.equal(await raceNodes(['https://lent'], body, slow, 150), null);
  assert.ok(Date.now() - t0 < 1500);
});
