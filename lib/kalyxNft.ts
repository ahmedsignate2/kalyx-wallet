/**
 * NFT Kalyx (Solana, Metaplex Core) : Beta, Ambassador, I was there.
 *
 * Le relais décide qui y a droit (ton-proxy/src/nft.ts) et co-signe la frappe
 * avec sa clé déléguée ; l'utilisateur la paie (~0,0035 SOL) et la signe ici.
 * Avant de signer, l'app vérifie que la transaction ne fait QU'UNE chose :
 * créer ce NFT, payé et reçu par son propre wallet.
 */
import { PublicKey, VersionedTransaction } from '@solana/web3.js';
import { base64 } from '@scure/base';
import { api, deviceId, RELAY_BASE } from './referral';
import { useWallet, type Unlock } from './walletStore';
import { submitSolanaSigned } from './solanaSubmit';

export const CORE_PROGRAM = 'CoREENxT6tW1HoK8ypY1SxRMZTcVPm7R94rH4PZNhX7d';
const SYSTEM_PROGRAM = '11111111111111111111111111111111';
export const NFT_KINDS = ['launch', 'ambassador', 'beta'] as const;
export type KalyxNftKind = (typeof NFT_KINDS)[number];
/** Coût de la frappe pour l'utilisateur (compte du NFT, frais Metaplex Core, signatures). */
export const MINT_COST_SOL = 0.0035;

export type Verdict = 'ok' | 'not registered' | 'closed' | 'sold out' | 'friends' | 'code';
export type KalyxNftState = { verdict: Verdict; claimed: boolean; asset: string | null; pending: boolean };
export type KalyxNftStatus = { open: boolean; launchStart: number; launchLeft: number; friends: number; nfts: Record<KalyxNftKind, KalyxNftState> };

/** Même texte que le relais (claimMessage) : signé par le wallet EVM du parrainage. */
export const claimMessage = (kind: KalyxNftKind, owner: string) => `Kalyx NFT claim\nNFT: ${kind}\nSolana: ${owner}`;

export const BETA_CODE_RE = /^KB-[23456789ABCDEFGHJKMNPQRSTUVWXYZ]{8}$/;
export const normalizeBetaCode = (s: string) => {
  const c = s.toUpperCase().replace(/[^A-Z0-9]/g, '');
  return c.startsWith('KB') ? `KB-${c.slice(2)}` : `KB-${c}`;
};

/** Visuel servi par le relais (le même que celui des métadonnées on-chain). */
export const kalyxNftImage = (kind: KalyxNftKind) => `${RELAY_BASE}/kalyx-nft/img/${kind}.png`;

export async function fetchKalyxNfts(address: string) {
  return api<KalyxNftStatus>(`/kalyx-nft/status?address=${encodeURIComponent(address)}`);
}

/**
 * La transaction préparée par le relais fait-elle exactement ce qui est annoncé ?
 * Une seule instruction Metaplex Core « Create » ; je paie, je reçois ; le
 * NFT et la collection sont ceux annoncés. Renvoie l'erreur, ou null.
 */
export function checkMintTx(txB64: string, owner: string, expect: { asset: string; collection: string; authority: string }): string | null {
  let tx: VersionedTransaction;
  try {
    tx = VersionedTransaction.deserialize(base64.decode(txB64));
  } catch {
    return 'unreadable';
  }
  const m = tx.message;
  if (m.addressTableLookups.length) return 'lookups';
  const keys = m.staticAccountKeys.map((k) => k.toBase58());
  if (keys[0] !== owner) return 'payer';
  if (m.compiledInstructions.length !== 1) return 'instructions';
  const ix = m.compiledInstructions[0];
  if (keys[ix.programIdIndex] !== CORE_PROGRAM) return 'program';
  if (ix.data[0] !== 0) return 'not create';
  const acc = ix.accountKeyIndexes.map((i) => keys[i]);
  if (acc.length !== 8) return 'accounts';
  const [asset, collection, authority, payer, recv, upd, sys, log] = acc;
  if (asset !== expect.asset || collection !== expect.collection || authority !== expect.authority) return 'target';
  if (payer !== owner || recv !== owner) return 'owner';
  if (upd !== CORE_PROGRAM || log !== CORE_PROGRAM || sys !== SYSTEM_PROGRAM) return 'accounts';
  // Signataires : moi (payeur), le compte du NFT, la clé du relais. Rien d'autre.
  const signers = keys.slice(0, m.header.numRequiredSignatures).sort();
  if (signers.join() !== [owner, expect.asset, expect.authority].sort().join()) return 'signers';
  return null;
}

export class ClaimError extends Error {
  constructor(public code: string) {
    super(code);
  }
}

/**
 * Réclame un NFT Kalyx : preuve EVM si besoin, préparation par le relais,
 * contrôle, signature, diffusion. Renvoie l'adresse du NFT.
 */
export async function claimKalyxNft(unlock: Unlock, p: { kind: KalyxNftKind; refAddress: string; solAddress: string; code?: string }): Promise<string> {
  const w = useWallet.getState();
  const isEvm = /^0x[0-9a-fA-F]{40}$/.test(p.refAddress);
  const sig = isEvm ? await w.signMessage(unlock, claimMessage(p.kind, p.solAddress), { appFlow: true }) : undefined;
  const r = await api<{ tx: string; asset: string; collection: string; authority: string }>('/kalyx-nft/prepare', {
    method: 'POST',
    body: JSON.stringify({ kind: p.kind, address: p.refAddress, owner: p.solAddress, device: await deviceId(), sig, code: p.code }),
  });
  if (!r.ok) throw new ClaimError(r.error);
  const bad = checkMintTx(r.data.tx, p.solAddress, r.data);
  if (bad) throw new ClaimError(`check:${bad}`);
  new PublicKey(r.data.asset); // adresse lisible, sinon exception
  const signed = await w.signSolanaTransaction(unlock, r.data.tx, false, { appFlow: true });
  await submitSolanaSigned(signed);
  await api('/kalyx-nft/confirm', { method: 'POST', body: JSON.stringify({ kind: p.kind, address: p.refAddress }) });
  return r.data.asset;
}
