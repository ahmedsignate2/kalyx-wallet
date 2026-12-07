/**
 * INSCRIPTION DU PARTENAIRE — comment le relais sait que « c'est lui ».
 *
 * Le propriétaire de Kalyx crée une inscription à usage unique : un code secret `KP-XXXX-XXXX-XXXX-XXXX` que seul
 * l'empreinte (SHA-256) est gardée en base. Le partenaire le saisit dans l'app, depuis un wallet NEUF, et l'app envoie :
 *   - le code, l'adresse EVM du wallet et l'appareil,
 *   - une signature du message ci-dessous par la clé du wallet (prouve qu'il en a la clé, et lie code, wallet et appareil).
 * Le relais vérifie : code ouvert et non expiré, signature, wallet jamais utilisé (aucune transaction sortante sur les
 * 7 réseaux EVM, vérifié sur la chaîne). Il lie alors l'adresse et l'appareil à l'accord, et le code est brûlé.
 * La période de 30 jours démarre à cet instant.
 *
 * Module pur : aucun accès réseau ni base.
 */
export const PARTNER_ALPHABET = '23456789ABCDEFGHJKMNPQRSTUVWXYZ';
export const PARTNER_CODE_RE = /^KP-[2-9A-HJKMNP-Z]{4}-[2-9A-HJKMNP-Z]{4}-[2-9A-HJKMNP-Z]{4}-[2-9A-HJKMNP-Z]{4}$/;
export const DEAL_DAYS = 30;
const DAY = 86_400_000;
/** Un code d'inscription non utilisé expire après ce délai. */
export const CODE_VALID_DAYS = 7;
/** Tentatives ratées par adresse IP (empreinte) et par heure avant blocage. */
export const MAX_FAILED_PER_HOUR = 8;

export const PARTNER_SCHEMA = [
  `CREATE TABLE IF NOT EXISTS partner_deals (id TEXT PRIMARY KEY, code_hash TEXT NOT NULL UNIQUE, status TEXT NOT NULL, expires_at INTEGER NOT NULL, share_bps INTEGER NOT NULL, min_cents INTEGER NOT NULL, cap_cents INTEGER NOT NULL, partner TEXT, device TEXT, enrolled_at INTEGER, created_at INTEGER NOT NULL)`,
  `CREATE INDEX IF NOT EXISTS partner_deals_partner ON partner_deals (partner)`,
  `CREATE TABLE IF NOT EXISTS partner_attempts (who TEXT NOT NULL, at INTEGER NOT NULL)`,
  `CREATE INDEX IF NOT EXISTS partner_attempts_who ON partner_attempts (who, at)`,
];

/** Majuscules, sans espace ni tiret superflus : « kp 2abc-… » devient « KP-2ABC-… ». */
export function normalizePartnerCode(s: unknown): string {
  if (typeof s !== 'string') return '';
  const c = s.toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (!c.startsWith('KP') || c.length !== 18) return '';
  const body = c.slice(2);
  return `KP-${body.slice(0, 4)}-${body.slice(4, 8)}-${body.slice(8, 12)}-${body.slice(12, 16)}`;
}

export const isPartnerCode = (s: unknown): boolean => PARTNER_CODE_RE.test(normalizePartnerCode(s));

/** Nouveau code à usage unique, à partir d'octets aléatoires (16 caractères = 80 bits). */
export function newPartnerCode(random: Uint8Array): string {
  if (random.length < 16) throw new Error('pas assez de hasard');
  let body = '';
  for (let i = 0; i < 16; i++) body += PARTNER_ALPHABET[random[i] % PARTNER_ALPHABET.length];
  return `KP-${body.slice(0, 4)}-${body.slice(4, 8)}-${body.slice(8, 12)}-${body.slice(12, 16)}`;
}

/** Empreinte gardée en base : le code lui-même n'y est jamais. */
export async function partnerCodeHash(code: string): Promise<string> {
  const d = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`kalyx-partner:${normalizePartnerCode(code)}`)));
  return [...d].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/** Texte EXACT signé par le wallet : identique dans l'app (lib/referral.ts). */
export const enrollMessage = (code: string, address: string, device: string): string =>
  `Kalyx partner enrollment\nCode: ${normalizePartnerCode(code)}\nWallet: ${address.trim().toLowerCase()}\nDevice: ${device}`;

const EVM_RE = /^0x[0-9a-fA-F]{40}$/;
const DEVICE_RE = /^[A-Za-z0-9-]{16,64}$/;
const SIG_RE = /^0x[0-9a-fA-F]{130}$/;

export type EnrollRequest = { code: string; address: string; device: string; sig: string };

export function parseEnroll(body: unknown): { ok: true; value: EnrollRequest } | { ok: false; error: string } {
  if (!body || typeof body !== 'object') return { ok: false, error: 'bad body' };
  const b = body as Record<string, unknown>;
  const code = normalizePartnerCode(b.code);
  if (!code) return { ok: false, error: 'bad code' };
  if (typeof b.address !== 'string' || !EVM_RE.test(b.address)) return { ok: false, error: 'bad address' };
  if (typeof b.device !== 'string' || !DEVICE_RE.test(b.device)) return { ok: false, error: 'bad device' };
  if (typeof b.sig !== 'string' || !SIG_RE.test(b.sig)) return { ok: false, error: 'bad signature' };
  return { ok: true, value: { code, address: b.address.toLowerCase(), device: b.device, sig: b.sig } };
}

export type DealRow = { status: string; expires_at: number };
export type Verdict = 'ok' | 'unknown' | 'used' | 'expired' | 'revoked';

export function enrollVerdict(row: DealRow | null | undefined, now: number): Verdict {
  if (!row) return 'unknown';
  if (row.status === 'used') return 'used';
  if (row.status !== 'open') return 'revoked';
  if (!(now < row.expires_at)) return 'expired';
  return 'ok';
}

/**
 * Wallet neuf : AUCUNE transaction sortante sur aucun des réseaux contrôlés. Un réseau injoignable (null) ou un
 * résultat illisible refuse l'inscription : dans le doute, non.
 */
export function walletIsFresh(nonces: (number | null)[], expected: number): boolean {
  return nonces.length === expected && expected > 0 && nonces.every((n) => typeof n === 'number' && Number.isInteger(n) && n === 0);
}

export const dealWindow = (enrolledAt: number) => ({ startMs: enrolledAt, endMs: enrolledAt + DEAL_DAYS * DAY });
export const codeExpiry = (now: number) => now + CODE_VALID_DAYS * DAY;
