/**
 * NFT Kalyx (Metaplex Core, Solana) : qui a droit à quoi, et la transaction de frappe.
 *
 * Le relais ne détient qu'une clé « déléguée » des collections : elle peut
 * ajouter un NFT à une collection Kalyx, rien d'autre (pas de fonds, pas de
 * transfert). L'utilisateur paie la frappe (~0,003 SOL) et la signe sur son
 * téléphone ; le relais ne fait que co-signer quand la règle est remplie.
 *
 * Aucune dépendance : base58, encodage borsh et message Solana écrits à la main,
 * signature Ed25519 par WebCrypto (disponible dans les Workers).
 */

export const CORE_PROGRAM = 'CoREENxT6tW1HoK8ypY1SxRMZTcVPm7R94rH4PZNhX7d';
export const SYSTEM_PROGRAM = '11111111111111111111111111111111';

export const NFT_KINDS = ['launch', 'ambassador', 'beta'] as const;
export type NftKind = (typeof NFT_KINDS)[number];
export const isNftKind = (k: unknown): k is NftKind => typeof k === 'string' && (NFT_KINDS as readonly string[]).includes(k);

/** Collections créées le 03/12/2026 par `scripts/nft-setup.mjs` (adresses publiques). Founder : 7LLYUxzgZRSKxX7q4Aff1RsRgCiHoc9Dh3UscGqwaeyL. */
export const COLLECTIONS: Record<NftKind, string> = {
  launch: 'CRufzRnzUGSyWy7XyjYkv8R7FdH1fKx9X364QxBvYs9u',
  ambassador: 'F8ci44kpSz7wAeZdGbPU2e25ApAvwfQyHezrZBrrk68N',
  beta: '7GTx7cWSUbEdFSdwRWRthCDeXpxumSYjPzkvmPQX7X9D',
};

export const NFT_NAMES: Record<NftKind | 'founder', string> = {
  launch: 'Kalyx · I was there',
  ambassador: 'Kalyx · Ambassador',
  beta: 'Kalyx · Beta',
  founder: 'Kalyx · Founder',
};
export const NFT_DESCRIPTIONS: Record<NftKind | 'founder', string> = {
  launch: 'The wallet that protects you and that you understand. For the people who were there at launch.',
  ambassador: 'Three or more friends joined Kalyx thanks to you.',
  beta: 'Early tester. Thank you for building Kalyx with us.',
  founder: 'Built Kalyx from the first line of code. 1 of 1.',
};

/* ── Règles ─────────────────────────────────────────────────────────────── */

/** Lancement public : 16 juillet 2027. Les 6 mois qui suivent comptent 200 places. */
export const LAUNCH_START = Date.UTC(2027, 6, 16);
export const LAUNCH_END = Date.UTC(2028, 0, 16);
export const LAUNCH_CAP = 200;
export const AMBASSADOR_MIN = 3;
/** Une frappe préparée non diffusée expire avec son blockhash (~1 min) : au-delà, on peut en refaire une. */
export const PENDING_MS = 120_000;

export type Verdict = 'ok' | 'not registered' | 'closed' | 'sold out' | 'friends' | 'code';

/**
 * « I was there » : tout wallet ouvert avant le lancement ; ensuite les 200
 * premiers à le réclamer parmi ceux arrivés dans les 6 mois.
 */
export function launchVerdict(registeredAt: number | null, windowClaims: number): Verdict {
  if (registeredAt === null) return 'not registered';
  if (registeredAt < LAUNCH_START) return 'ok';
  if (registeredAt >= LAUNCH_END) return 'closed';
  return windowClaims >= LAUNCH_CAP ? 'sold out' : 'ok';
}
export const inLaunchWindow = (registeredAt: number) => registeredAt >= LAUNCH_START && registeredAt < LAUNCH_END;
export const ambassadorVerdict = (activeFriends: number): Verdict => (activeFriends >= AMBASSADOR_MIN ? 'ok' : 'friends');

/** Code Beta remis par le bot Telegram aux membres du groupe testeurs. */
export const BETA_CODE_RE = /^KB-[23456789ABCDEFGHJKMNPQRSTUVWXYZ]{8}$/;
export const isBetaCode = (c: unknown): c is string => typeof c === 'string' && BETA_CODE_RE.test(c);

/** Message signé (EIP-191) par le wallet EVM pour lier le parrainage à l'adresse Solana qui reçoit. */
export const claimMessage = (kind: NftKind, owner: string) => `Kalyx NFT claim\nNFT: ${kind}\nSolana: ${owner}`;

/* ── base58 ─────────────────────────────────────────────────────────────── */

const B58 = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';

export function b58encode(bytes: Uint8Array): string {
  let zeros = 0;
  while (zeros < bytes.length && bytes[zeros] === 0) zeros++;
  const digits: number[] = [];
  for (let i = zeros; i < bytes.length; i++) {
    let carry = bytes[i];
    for (let j = 0; j < digits.length; j++) {
      carry += digits[j] << 8;
      digits[j] = carry % 58;
      carry = (carry / 58) | 0;
    }
    while (carry) {
      digits.push(carry % 58);
      carry = (carry / 58) | 0;
    }
  }
  return '1'.repeat(zeros) + digits.reverse().map((d) => B58[d]).join('');
}

export function b58decode(s: string): Uint8Array {
  let zeros = 0;
  while (zeros < s.length && s[zeros] === '1') zeros++;
  const bytes: number[] = [];
  for (let i = zeros; i < s.length; i++) {
    const v = B58.indexOf(s[i]);
    if (v < 0) throw new Error('bad base58');
    let carry = v;
    for (let j = 0; j < bytes.length; j++) {
      carry += bytes[j] * 58;
      bytes[j] = carry & 0xff;
      carry >>= 8;
    }
    while (carry) {
      bytes.push(carry & 0xff);
      carry >>= 8;
    }
  }
  return new Uint8Array([...new Array(zeros).fill(0), ...bytes.reverse()]);
}

/** Clé publique Solana valide (32 octets en base58). */
export function isSolAddress(a: unknown): a is string {
  if (typeof a !== 'string' || !/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(a)) return false;
  try {
    return b58decode(a).length === 32;
  } catch {
    return false;
  }
}

/* ── Encodage ───────────────────────────────────────────────────────────── */

const enc = new TextEncoder();
const u32 = (n: number) => new Uint8Array([n & 0xff, (n >> 8) & 0xff, (n >> 16) & 0xff, (n >>> 24) & 0xff]);
const str = (s: string) => {
  const b = enc.encode(s);
  return concat(u32(b.length), b);
};
function concat(...parts: Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let o = 0;
  for (const p of parts) {
    out.set(p, o);
    o += p.length;
  }
  return out;
}
function shortvec(n: number): Uint8Array {
  const out: number[] = [];
  for (;;) {
    let b = n & 0x7f;
    n >>= 7;
    if (n) b |= 0x80;
    out.push(b);
    if (!n) return new Uint8Array(out);
  }
}

/** Core `CreateV1` : discriminant 0, état « compte », nom, URI, sans plugin. */
export const createAssetData = (name: string, uri: string) => concat(new Uint8Array([0, 0]), str(name), str(uri), new Uint8Array([0]));

/**
 * Core `CreateCollectionV1`. Plugins optionnels : UpdateDelegate tenu par `delegate`
 * (la clé du relais ajoute des NFT), Royalties (part de chaque revente pour `creator`).
 */
export function createCollectionData(name: string, uri: string, delegate: string | null, royalty?: { creator: string; bps: number }): Uint8Array {
  const plugins: Uint8Array[] = [];
  // PluginAuthorityPair { plugin: Royalties { basis_points, creators: [{ address, 100 % }], rule_set: None }, authority: Some(UpdateAuthority) }
  if (royalty) plugins.push(concat(new Uint8Array([0, royalty.bps & 0xff, royalty.bps >> 8]), u32(1), b58decode(royalty.creator), new Uint8Array([100, 0]), new Uint8Array([1, 2])));
  // PluginAuthorityPair { plugin: UpdateDelegate { additional_delegates: [] }, authority: Some(Address { delegate }) }
  if (delegate) plugins.push(concat(new Uint8Array([4]), u32(0), new Uint8Array([1, 3]), b58decode(delegate)));
  const opt = plugins.length ? concat(new Uint8Array([1]), u32(plugins.length), ...plugins) : new Uint8Array([0]);
  return concat(new Uint8Array([1]), str(name), str(uri), opt);
}

/** Royalties des collections Kalyx : 5 % de chaque revente. */
export const ROYALTY_BPS = 500;

export type Meta = { key: string; signer: boolean; writable: boolean };
export type Ix = { program: string; keys: Meta[]; data: Uint8Array };

/** Message Solana « legacy » : payeur d'abord, puis signataires, puis le reste. */
export function compileMessage(payer: string, ixs: Ix[], blockhash: string): { message: Uint8Array; signers: string[] } {
  const acc = new Map<string, { signer: boolean; writable: boolean }>();
  const add = (key: string, signer: boolean, writable: boolean) => {
    const cur = acc.get(key);
    acc.set(key, { signer: !!cur?.signer || signer, writable: !!cur?.writable || writable });
  };
  add(payer, true, true);
  for (const ix of ixs) {
    for (const k of ix.keys) add(k.key, k.signer, k.writable);
    add(ix.program, false, false);
  }
  const all = [...acc.entries()];
  const group = (s: boolean, w: boolean) => all.filter(([k, f]) => k !== payer && f.signer === s && f.writable === w).map(([k]) => k);
  const keys = [payer, ...group(true, true), ...group(true, false), ...group(false, true), ...group(false, false)];
  const signers = keys.filter((k) => acc.get(k)!.signer);
  const roSigned = signers.filter((k) => !acc.get(k)!.writable).length;
  const roUnsigned = keys.filter((k) => !acc.get(k)!.signer && !acc.get(k)!.writable).length;
  const idx = (k: string) => keys.indexOf(k);
  const ixBytes = ixs.map((ix) => concat(new Uint8Array([idx(ix.program)]), shortvec(ix.keys.length), new Uint8Array(ix.keys.map((k) => idx(k.key))), shortvec(ix.data.length), ix.data));
  const message = concat(
    new Uint8Array([signers.length, roSigned, roUnsigned]),
    shortvec(keys.length),
    ...keys.map(b58decode),
    b58decode(blockhash),
    shortvec(ixs.length),
    ...ixBytes,
  );
  return { message, signers };
}

/** Transaction sérialisée, signatures absentes laissées à zéro (le téléphone complète). */
export function serializeTx(message: Uint8Array, signers: string[], sigs: Record<string, Uint8Array>): Uint8Array {
  return concat(shortvec(signers.length), ...signers.map((s) => sigs[s] ?? new Uint8Array(64)), message);
}

/** Frappe d'un NFT dans une collection Kalyx, payée et reçue par `owner`, autorisée par la clé déléguée. */
export function mintIx(p: { owner: string; asset: string; collection: string; authority: string; name: string; uri: string }): Ix {
  const none = { key: CORE_PROGRAM, signer: false, writable: false }; // compte optionnel absent
  return {
    program: CORE_PROGRAM,
    keys: [
      { key: p.asset, signer: true, writable: true },
      { key: p.collection, signer: false, writable: true },
      { key: p.authority, signer: true, writable: false },
      { key: p.owner, signer: true, writable: true }, // payeur
      { key: p.owner, signer: false, writable: false }, // propriétaire
      none, // update authority : celle de la collection
      { key: SYSTEM_PROGRAM, signer: false, writable: false },
      none, // log wrapper
    ],
    data: createAssetData(p.name, p.uri),
  };
}

/* ── Ed25519 (WebCrypto) ────────────────────────────────────────────────── */

const PKCS8_ED25519 = new Uint8Array([0x30, 0x2e, 0x02, 0x01, 0x00, 0x30, 0x05, 0x06, 0x03, 0x2b, 0x65, 0x70, 0x04, 0x22, 0x04, 0x20]);

/** Clé secrète Solana (base58, 64 octets « seed + publique », ou 32 octets de seed). */
export async function importSigner(secretB58: string): Promise<{ key: CryptoKey; address: string }> {
  const raw = b58decode(secretB58.trim());
  if (raw.length !== 64 && raw.length !== 32) throw new Error('bad key');
  const key = await crypto.subtle.importKey('pkcs8', concat(PKCS8_ED25519, raw.slice(0, 32)) as BufferSource, { name: 'Ed25519' }, true, ['sign']);
  const jwk = (await crypto.subtle.exportKey('jwk', key)) as JsonWebKey;
  const pub = Uint8Array.from(atob(jwk.x!.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (jwk.x!.length % 4)) % 4)), (c) => c.charCodeAt(0));
  return { key, address: b58encode(pub) };
}

/** Paire jetable pour le compte du NFT (sa clé ne sert qu'à cette signature). */
export async function freshSigner(): Promise<{ key: CryptoKey; address: string }> {
  const kp = (await crypto.subtle.generateKey({ name: 'Ed25519' }, false, ['sign', 'verify'])) as CryptoKeyPair;
  const pub = new Uint8Array((await crypto.subtle.exportKey('raw', kp.publicKey)) as ArrayBuffer);
  return { key: kp.privateKey, address: b58encode(pub) };
}

export const sign = async (key: CryptoKey, msg: Uint8Array) => new Uint8Array(await crypto.subtle.sign({ name: 'Ed25519' }, key, msg as BufferSource));

export const toBase64 = (b: Uint8Array) => btoa(String.fromCharCode(...b));

/** Tables D1 (même base que le parrainage). `nft_beta` est remplie par le bot Telegram. */
export const NFT_SCHEMA = [
  `CREATE TABLE IF NOT EXISTS nft_claims (kind TEXT NOT NULL, address TEXT NOT NULL, owner TEXT NOT NULL, device TEXT NOT NULL, asset TEXT NOT NULL, status TEXT NOT NULL, in_window INTEGER NOT NULL DEFAULT 0, created_at INTEGER NOT NULL, PRIMARY KEY (kind, address))`,
  `CREATE INDEX IF NOT EXISTS nft_claims_device ON nft_claims (kind, device)`,
  `CREATE INDEX IF NOT EXISTS nft_claims_owner ON nft_claims (kind, owner)`,
  `CREATE TABLE IF NOT EXISTS nft_beta (code TEXT PRIMARY KEY, telegram_id TEXT NOT NULL UNIQUE, created_at INTEGER NOT NULL, used_by TEXT)`,
];
