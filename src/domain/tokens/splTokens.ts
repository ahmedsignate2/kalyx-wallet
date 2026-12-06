/**
 * Tokens SPL (équivalent Solana des ERC-20).
 *
 * Les comptes de tokens sont lus via `getTokenAccountsByOwner` (jsonParsed).
 * Le solde et le mint sont on-chain ; le symbole/nom ne le sont pas dans le
 * compte de token → on s'appuie sur une petite table des mints répandus
 * (approche curée, comme pour le swap EVM), avec repli sur le mint tronqué.
 */
export const SPL_TOKEN_PROGRAM = 'TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA';
export const SPL_TOKEN_2022_PROGRAM = 'TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb';

interface KnownMint {
  symbol: string;
  name: string;
  logo?: string;
}

const CG = 'https://assets.coingecko.com/coins/images';

/** Mints SPL répandus (mainnet). */
export const KNOWN_MINTS: Record<string, KnownMint> = {
  // SOL « emballé » (compte de jeton) : à ne pas confondre avec le SOL natif de la même adresse.
  So11111111111111111111111111111111111111112: { symbol: 'wSOL', name: 'Wrapped SOL', logo: `${CG}/4128/large/solana.png` },
  EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v: { symbol: 'USDC', name: 'USD Coin', logo: `${CG}/6319/large/usdc.png` },
  Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB: { symbol: 'USDT', name: 'Tether USD', logo: `${CG}/325/large/Tether.png` },
  JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN: { symbol: 'JUP', name: 'Jupiter', logo: `${CG}/34188/large/jup.png` },
  DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263: { symbol: 'BONK', name: 'Bonk', logo: `${CG}/28600/large/bonk.jpg` },
  EKpQGSJtjMFqKZ9KQanSqYXRcF8fBopzLHYxdM65zcjm: { symbol: 'WIF', name: 'dogwifhat', logo: `${CG}/33566/large/dogwifhat.jpg` },
  J1toso1uCk3RLmjorhTtrVwY9HJ7X8V9yYac6Y7kGCPn: { symbol: 'JitoSOL', name: 'Jito Staked SOL' },
  mSoLzYCxHdYgdzU16g5QSh3i5K3z3KZK7ytfqcJm7So: { symbol: 'mSOL', name: 'Marinade Staked SOL' },
  '4k3Dyjzvzp8eMZWUXbBCjEvwSkkk59S5iCNLY3QrkX6R': { symbol: 'RAY', name: 'Raydium' },
  HZ1JovNiVvGrGNiiYvEozEVgZ58xaU3RKwX8eACQBCt3: { symbol: 'PYTH', name: 'Pyth Network' },
  jtojtomepa8beP8AuQc6eXt5FriJwfFMwQx2v2f9mCL: { symbol: 'JTO', name: 'Jito' },
};

export interface SplToken {
  mint: string;
  ata: string; // adresse du compte de token associé
  raw: bigint;
  decimals: number;
  symbol: string;
  name: string;
  logo?: string;
  /**
   * Programme propriétaire du compte : historique ou Token-2022.
   *
   * Indispensable, et pas seulement informatif : il entre dans les seeds de
   * l'ATA et dans l'instruction de transfert. Sans lui, on ne peut pas renvoyer
   * un jeton Token-2022 qu'on vient pourtant d'afficher.
   */
  programId: string;
}

interface RawTokenAccount {
  pubkey?: string;
  account?: {
    /** Programme propriétaire du compte, tel que le renvoie le RPC. */
    owner?: string;
    data?: {
      parsed?: {
        info?: {
          mint?: string;
          tokenAmount?: { amount?: string; decimals?: number };
        };
      };
    };
  };
}

/**
 * Parse la réponse `getTokenAccountsByOwner` → liste de tokens non nuls.
 *
 * `fallbackProgram` sert quand le RPC n'expose pas `account.owner` : on sait de
 * quel programme on a demandé les comptes, c'est donc celui-là.
 */
export function parseTokenAccounts(
  value: RawTokenAccount[] | null | undefined,
  fallbackProgram: string = SPL_TOKEN_PROGRAM,
): SplToken[] {
  if (!Array.isArray(value)) return [];
  const out: SplToken[] = [];
  for (const acc of value) {
    const info = acc?.account?.data?.parsed?.info;
    const mint = info?.mint;
    const amount = info?.tokenAmount?.amount;
    const decimals = info?.tokenAmount?.decimals;
    if (!mint || amount == null || decimals == null) continue;
    const raw = BigInt(amount);
    if (raw === 0n) continue; // on masque les comptes vides
    const known = KNOWN_MINTS[mint];
    out.push({
      mint,
      ata: acc.pubkey ?? '',
      raw,
      decimals,
      symbol: known?.symbol ?? `${mint.slice(0, 4)}…`,
      name: known?.name ?? 'Token SPL',
      logo: known?.logo,
      programId: acc?.account?.owner ?? fallbackProgram,
    });
  }
  // Soldes les plus élevés d'abord (heuristique simple, sans prix).
  return out.sort((a, b) => (b.raw > a.raw ? 1 : b.raw < a.raw ? -1 : 0));
}

/**
 * Fusionne les comptes des deux programmes de jetons.
 *
 * Déduplique par MINT : un même mint ne peut appartenir qu'à un programme, mais
 * un RPC qui répondrait deux fois ne doit pas doubler le solde affiché.
 */
export function mergeTokenAccounts(...lists: SplToken[][]): SplToken[] {
  const byMint = new Map<string, SplToken>();
  for (const list of lists) {
    for (const t of list) if (!byMint.has(t.mint)) byMint.set(t.mint, t);
  }
  return [...byMint.values()].sort((a, b) => (b.raw > a.raw ? 1 : b.raw < a.raw ? -1 : 0));
}

/** Jetons SPL gardés au plus : une grosse adresse en a des milliers (dont beaucoup de poussière). */
export const MAX_SPL_TOKENS = 100;

/**
 * Borne la liste : les jetons CONNUS d'abord (USDC, USDT, JUP…), puis les plus
 * gros soldes bruts. Sans borne, une adresse avec des milliers de comptes de
 * jetons envoyait des milliers de mints à la recherche de métadonnées et de
 * prix, et l'accueil s'effondrait.
 */
export function capSplTokens(tokens: SplToken[], max = MAX_SPL_TOKENS): SplToken[] {
  if (tokens.length <= max) return tokens;
  const known = tokens.filter((t) => KNOWN_MINTS[t.mint]);
  // Montant EN UNITÉS (raw / 10^décimales) : comparer des bruts favorisait les jetons à 9 décimales.
  const units = (t: SplToken) => Number(t.raw) / 10 ** t.decimals;
  const rest = tokens.filter((t) => !KNOWN_MINTS[t.mint]).sort((a, b) => units(b) - units(a));
  return [...known, ...rest].slice(0, max);
}
