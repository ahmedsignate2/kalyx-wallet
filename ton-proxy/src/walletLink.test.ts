// node --experimental-strip-types --test src/walletLink.test.ts
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { b58encode } from './nft.ts';
import { linkMessage, parseLink, verifySolSignature } from './walletLink.ts';

const REF = '0x84E90B03E29C28B22C645AD6C0BADC9574995EB3';

async function solKey() {
  const kp = (await crypto.subtle.generateKey({ name: 'Ed25519' }, true, ['sign', 'verify'])) as CryptoKeyPair;
  const pub = new Uint8Array(await crypto.subtle.exportKey('raw', kp.publicKey));
  const sign = async (m: string) => b58encode(new Uint8Array(await crypto.subtle.sign({ name: 'Ed25519' }, kp.privateKey, new TextEncoder().encode(m))));
  return { address: b58encode(pub), sign };
}

test('message : adresse EVM en minuscules, Solana telle quelle', () => {
  assert.equal(linkMessage(REF, 'So11111111111111111111111111111111111111112'), 'Kalyx wallet link\nEVM: 0x84e90b03e29c28b22c645ad6c0badc9574995eb3\nSolana: So11111111111111111111111111111111111111112');
});

test('signature Solana : la bonne clé, le bon texte', async () => {
  const k = await solKey();
  const m = linkMessage(REF, k.address);
  const sig = await k.sign(m);
  assert.equal(await verifySolSignature(m, sig, k.address), true);
  assert.equal(await verifySolSignature(m + ' ', sig, k.address), false); // autre texte
  const other = await solKey();
  assert.equal(await verifySolSignature(m, sig, other.address), false); // autre clé
  assert.equal(await verifySolSignature(m, sig.slice(0, -2), k.address), false); // signature tronquée
  assert.equal(await verifySolSignature(m, 'pas-une-signature', k.address), false);
  assert.equal(await verifySolSignature(m, sig, 'courte'), false);
});

test('la signature de l\'adresse A ne prouve rien pour l\'adresse B (pas d\'attribution des échanges d\'autrui)', async () => {
  const victim = await solKey();
  const attacker = await solKey();
  // L'attaquant signe, avec SA clé, un lien qui désigne l'adresse Solana de la victime.
  const m = linkMessage(REF, victim.address);
  const sigByAttacker = await attacker.sign(m);
  assert.equal(await verifySolSignature(m, sigByAttacker, victim.address), false);
});

test('demande : champs validés', async () => {
  const k = await solKey();
  const sigEvm = `0x${'ab'.repeat(65)}`;
  const sigSol = await k.sign('x');
  const ok = parseLink({ ref: REF, sol: k.address, sigEvm, sigSol });
  assert.equal(ok.ok, true);
  if (ok.ok) assert.equal(ok.value.ref, REF.toLowerCase());
  assert.deepEqual(parseLink({ ref: '0x12', sol: k.address, sigEvm, sigSol }), { ok: false, error: 'bad ref' });
  assert.deepEqual(parseLink({ ref: REF, sol: 'x', sigEvm, sigSol }), { ok: false, error: 'bad sol' });
  assert.deepEqual(parseLink({ ref: REF, sol: k.address, sigEvm: '0x12', sigSol }), { ok: false, error: 'bad signature' });
  assert.deepEqual(parseLink({ ref: REF, sol: k.address, sigEvm, sigSol: 'abc' }), { ok: false, error: 'bad signature' });
  assert.deepEqual(parseLink(null), { ok: false, error: 'bad body' });
});
