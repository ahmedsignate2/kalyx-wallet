/**
 * Création des NFT Kalyx sur Solana (Metaplex Core), une seule fois.
 *
 *   node --experimental-strip-types ton-proxy/scripts/nft-setup.mjs <dossier> <adresse-solana-du-fondateur>
 *
 * 1. Crée dans <dossier> (hors dépôt !) deux clés : `payer.json` (paie l'installation,
 *    ~0,011 SOL à y envoyer) et `relay.json` (clé déléguée, à mettre en secret
 *    NFT_AUTHORITY_KEY du relais). Relancé, le script réutilise ces clés.
 * 2. Crée les 3 collections (launch, ambassador, beta) : autorité de mise à jour =
 *    le fondateur (il garde la main), délégué = la clé du relais (ajoute des NFT, rien d'autre).
 *    Royalties : 5 % de chaque revente pour le fondateur.
 * 3. Frappe le NFT Founder (1 sur 1) directement sur l'adresse du fondateur.
 *
 * Écrit l'avancement dans <dossier>/state.json : relancé après une coupure, il reprend.
 */
import fs from 'node:fs';
import path from 'node:path';
import { Connection, Keypair, PublicKey, VersionedTransaction } from '@solana/web3.js';
import * as N from '../src/nft.ts';

const [dir, founder] = process.argv.slice(2);
if (!dir || !N.isSolAddress(founder)) {
  console.error('usage: nft-setup.mjs <dossier-hors-depot> <adresse-solana-du-fondateur>');
  process.exit(1);
}
const RPC = process.env.SOLANA_RPC ?? 'https://api.mainnet-beta.solana.com';
const META = process.env.NFT_META_BASE ?? 'https://kalyx-ton-proxy.ahamedsignate2.workers.dev/kalyx-nft/meta/';
fs.mkdirSync(dir, { recursive: true, mode: 0o700 });

const keyFile = (name) => {
  const f = path.join(dir, `${name}.json`);
  if (!fs.existsSync(f)) fs.writeFileSync(f, JSON.stringify([...Keypair.generate().secretKey]), { mode: 0o600 });
  return Keypair.fromSecretKey(Uint8Array.from(JSON.parse(fs.readFileSync(f, 'utf8'))));
};
const payer = keyFile('payer');
const relay = keyFile('relay');
const stateFile = path.join(dir, 'state.json');
const state = fs.existsSync(stateFile) ? JSON.parse(fs.readFileSync(stateFile, 'utf8')) : {};
const save = () => fs.writeFileSync(stateFile, JSON.stringify(state, null, 2));

const conn = new Connection(RPC, 'confirmed');
const need = 13_000_000; // 0,013 SOL : 3 collections (avec royalties) + Founder ≈ 0,0119, et le payeur doit garder 0,00089 SOL (loyer minimum)
const bal = await conn.getBalance(payer.publicKey);
console.log(`payeur ${payer.publicKey.toBase58()} : ${bal / 1e9} SOL`);
console.log(`relais (délégué) ${relay.publicKey.toBase58()}`);
if (bal < need) {
  console.log(`Envoie au moins ${need / 1e9} SOL au payeur, puis relance.`);
  process.exit(2);
}

/** Envoie une instruction Core signée par le payeur et la paire jetable du compte créé. */
async function run(ix, fresh) {
  const { blockhash } = await conn.getLatestBlockhash('confirmed');
  const { message, signers } = N.compileMessage(payer.publicKey.toBase58(), [ix], blockhash);
  const tx = VersionedTransaction.deserialize(N.serializeTx(message, signers, { [fresh.address]: await N.sign(fresh.key, message) }));
  tx.sign([payer]);
  const sig = await conn.sendRawTransaction(tx.serialize(), { maxRetries: 3 });
  const res = await conn.confirmTransaction({ signature: sig, blockhash, lastValidBlockHeight: (await conn.getLatestBlockhash()).lastValidBlockHeight }, 'confirmed');
  if (res.value.err) throw new Error(`échec ${sig} ${JSON.stringify(res.value.err)}`);
  return sig;
}
const exists = async (a) => !!a && (await conn.getAccountInfo(new PublicKey(a)))?.owner.toBase58() === N.CORE_PROGRAM;

state.collections ??= {};
for (const kind of N.NFT_KINDS) {
  if (await exists(state.collections[kind])) continue;
  const c = await N.freshSigner();
  const ix = {
    program: N.CORE_PROGRAM,
    keys: [
      { key: c.address, signer: true, writable: true },
      { key: founder, signer: false, writable: false },
      { key: payer.publicKey.toBase58(), signer: true, writable: true },
      { key: N.SYSTEM_PROGRAM, signer: false, writable: false },
    ],
    data: N.createCollectionData(N.NFT_NAMES[kind].replace('Kalyx · ', 'Kalyx '), `${META}${kind}-collection.json`, relay.publicKey.toBase58(), { creator: founder, bps: N.ROYALTY_BPS }),
  };
  console.log(`collection ${kind} : ${await run(ix, c)}`);
  state.collections[kind] = c.address;
  save();
}

if (!(await exists(state.founder))) {
  const f = await N.freshSigner();
  const none = { key: N.CORE_PROGRAM, signer: false, writable: false };
  const ix = {
    program: N.CORE_PROGRAM,
    keys: [
      { key: f.address, signer: true, writable: true },
      none,
      none,
      { key: payer.publicKey.toBase58(), signer: true, writable: true },
      { key: founder, signer: false, writable: false },
      { key: founder, signer: false, writable: false },
      { key: N.SYSTEM_PROGRAM, signer: false, writable: false },
      none,
    ],
    data: N.createAssetData(N.NFT_NAMES.founder, `${META}founder.json`),
  };
  console.log(`founder : ${await run(ix, f)}`);
  state.founder = f.address;
  save();
}

console.log('\nCollections à recopier dans src/nft.ts (COLLECTIONS) :');
console.log(JSON.stringify(state.collections, null, 2));
console.log(`Founder : ${state.founder}`);
console.log(`Secret NFT_AUTHORITY_KEY : contenu base58 de ${path.join(dir, 'relay.json')} (ne jamais le committer).`);
