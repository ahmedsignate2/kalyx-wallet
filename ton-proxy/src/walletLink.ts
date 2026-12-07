/**
 * LIEN ENTRE LES ADRESSES D'UN MÊME WALLET (EVM ↔ Solana), prouvé par les DEUX clés.
 *
 * Le parrainage identifie un wallet par son adresse EVM ; un échange Solana est signé par l'adresse Solana, que rien ne
 * reliait à l'EVM. Sans lien, impossible de dire à qui appartient un échange Solana. Un lien déclaré sans preuve
 * permettrait de s'attribuer les échanges (et donc les commissions) de n'importe qui : il est donc accepté seulement si
 *   - la clé EVM a signé « Kalyx wallet link / EVM / Solana » (le propriétaire de l'EVM approuve cette adresse Solana),
 *   - ET la clé Solana a signé le MÊME texte (le propriétaire de la Solana approuve cette adresse EVM).
 * Module pur (WebCrypto, aucun accès réseau ni base).
 */
import { b58decode } from './nft.ts';

export const LINK_SCHEMA = [
  `CREATE TABLE IF NOT EXISTS ref_wallets (sol TEXT PRIMARY KEY, ref TEXT NOT NULL UNIQUE, linked_at INTEGER NOT NULL)`,
];

/** Texte EXACT signé par les deux clés : identique dans l'app (lib/walletLink.ts). */
export const linkMessage = (ref: string, sol: string): string => `Kalyx wallet link\nEVM: ${ref.trim().toLowerCase()}\nSolana: ${sol.trim()}`;

const EVM_RE = /^0x[0-9a-fA-F]{40}$/;
const SOL_RE = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;
const EVM_SIG_RE = /^0x[0-9a-fA-F]{130}$/;
const SOL_SIG_RE = /^[1-9A-HJ-NP-Za-km-z]{80,90}$/;

export type LinkRequest = { ref: string; sol: string; sigEvm: string; sigSol: string };

export function parseLink(body: unknown): { ok: true; value: LinkRequest } | { ok: false; error: string } {
  if (!body || typeof body !== 'object') return { ok: false, error: 'bad body' };
  const b = body as Record<string, unknown>;
  if (typeof b.ref !== 'string' || !EVM_RE.test(b.ref)) return { ok: false, error: 'bad ref' };
  if (typeof b.sol !== 'string' || !SOL_RE.test(b.sol)) return { ok: false, error: 'bad sol' };
  if (typeof b.sigEvm !== 'string' || !EVM_SIG_RE.test(b.sigEvm)) return { ok: false, error: 'bad signature' };
  if (typeof b.sigSol !== 'string' || !SOL_SIG_RE.test(b.sigSol)) return { ok: false, error: 'bad signature' };
  return { ok: true, value: { ref: b.ref.toLowerCase(), sol: b.sol, sigEvm: b.sigEvm, sigSol: b.sigSol } };
}

/** Signature ed25519 (base58) d'un message texte par l'adresse Solana (sa clé publique, 32 octets). Faux au moindre doute. */
export async function verifySolSignature(message: string, signatureB58: string, solAddress: string): Promise<boolean> {
  try {
    const pub = b58decode(solAddress);
    const sig = b58decode(signatureB58);
    if (pub.length !== 32 || sig.length !== 64) return false;
    const key = await crypto.subtle.importKey('raw', pub as BufferSource, { name: 'Ed25519' }, false, ['verify']);
    return await crypto.subtle.verify({ name: 'Ed25519' }, key, sig as BufferSource, new TextEncoder().encode(message) as BufferSource);
  } catch {
    return false;
  }
}
