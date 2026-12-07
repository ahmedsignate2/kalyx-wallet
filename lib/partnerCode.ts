/**
 * Partie pure (sans React Native) de l'inscription partenaire : forme des codes et texte signé.
 * IDENTIQUE à ton-proxy/src/partnerEnroll.ts : si l'un change, l'autre doit changer.
 */
/** « kp 2345-6789 … » devient « KP-2345-6789-… » ; '' si ce n'est pas un code d'inscription. IDENTIQUE au relais. */
export function normalizePartnerCode(s: string): string {
  const c = s.toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (!c.startsWith('KP') || c.length !== 18) return '';
  const b = c.slice(2);
  return `KP-${b.slice(0, 4)}-${b.slice(4, 8)}-${b.slice(8, 12)}-${b.slice(12, 16)}`;
}
export const PARTNER_CODE_RE = /^KP-[2-9A-HJKMNP-Z]{4}-[2-9A-HJKMNP-Z]{4}-[2-9A-HJKMNP-Z]{4}-[2-9A-HJKMNP-Z]{4}$/;
export const isPartnerCode = (s: string) => PARTNER_CODE_RE.test(normalizePartnerCode(s));

/** Texte EXACT signé : le relais le reconstruit à l'identique. */
export const partnerMessage = (code: string, address: string, device: string): string =>
  `Kalyx partner enrollment\nCode: ${normalizePartnerCode(code)}\nWallet: ${address.trim().toLowerCase()}\nDevice: ${device}`;
