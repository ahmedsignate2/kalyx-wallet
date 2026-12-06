/**
 * Envoi robuste d'une transaction Solana DÉJÀ SIGNÉE (swap, bridge, Earn) :
 * simulation obligatoire → diffusion → attente de confirmation (poll).
 * Ne résout QUE si la chaîne a confirmé ; lève sinon avec un message clair.
 */
import { getAdapter, SolanaChainAdapter, WalletError, checkSolanaBalanceDeltas, balancesFromSimulation, type SolanaBalanceExpect } from '../src';

export type SolanaSubmitStatus = 'sending' | 'confirming';

/*
 * Erreur TYPÉE, traduite par friendlyTxError dans la langue de l'utilisateur.
 * Les phrases françaises renvoyées ici s'affichaient telles quelles dans les
 * quinze langues (ou retombaient sur « Transaction échouée »).
 */
export function solanaSimError(err: unknown, logs: string[]): Error {
  const logsStr = logs.join('\n');
  const errStr = JSON.stringify(err ?? '');
  const m = logsStr.match(/insufficient lamports (\d+), need (\d+)/);
  if (m) return new WalletError('INSUFFICIENT_FUNDS', `missing ${((Number(m[2]) - Number(m[1])) / 1e9).toFixed(4)} SOL (fees + rent)`);
  if (errStr.includes('InsufficientFundsForRent')) return new WalletError('SOL_RENT_SENDER', 'InsufficientFundsForRent');
  if (/0x1771|slippage|exceeds desired slippage|SlippageToleranceExceeded/i.test(logsStr + errStr)) return new Error('slippage exceeded');
  if (/blockhash/i.test(errStr + logsStr)) return new Error('blockhash not found');
  if (/insufficient funds|Insufficient/i.test(logsStr)) return new WalletError('INSUFFICIENT_FUNDS', 'insufficient funds (amount + fees)');
  return new WalletError('SWAP_SIMULATION_FAILED', `Solana simulation refused: ${errStr.slice(0, 100)}`);
}

/**
 * `expect` : pour un échange, ce que l'utilisateur a demandé (adresse, jeton et montant d'entrée).
 * La simulation renvoie alors les soldes du compte et ils sont comparés à la demande :
 * une transaction qui ferait sortir plus que le montant (transfert caché) n'est jamais envoyée.
 */
export async function submitSolanaSigned(
  signedBase64: string,
  onStatus?: (s: SolanaSubmitStatus) => void,
  opts: { confirmTimeoutMs?: number; chainId?: string; expect?: SolanaBalanceExpect & { owner: string } } = {},
): Promise<string> {
  // Le réseau de la transaction (Devnet compris) : diffusée ailleurs, elle serait refusée.
  const rpc = getAdapter(opts.chainId ?? 'solana') as SolanaChainAdapter;

  onStatus?.('sending');
  const { expect } = opts;
  let tokenAccounts: string[] = [];
  let pre: { lamports: bigint; tokens: bigint } | null = null;
  if (expect) {
    try {
      const bal = await rpc.rpc<{ value?: number }>('getBalance', [expect.owner, { commitment: 'processed' }]);
      let tokens = 0n;
      if (expect.fromMint !== null) {
        const res = await rpc.rpc<{ value?: Array<{ pubkey: string; account?: { data?: { parsed?: { info?: { tokenAmount?: { amount?: string } } } } } }> }>('getTokenAccountsByOwner', [expect.owner, { mint: expect.fromMint }, { encoding: 'jsonParsed' }]);
        for (const a of res?.value ?? []) {
          tokenAccounts.push(a.pubkey);
          tokens += BigInt(a.account?.data?.parsed?.info?.tokenAmount?.amount ?? '0');
        }
      }
      if (typeof bal?.value === 'number') pre = { lamports: BigInt(bal.value), tokens };
    } catch {
      pre = null; // lecture avant impossible : le contrôle de soldes est sauté (la simulation d'échec reste)
      tokenAccounts = [];
    }
  }
  const sim = await rpc.rpc<{ value?: { err?: unknown; logs?: string[]; accounts?: unknown } }>('simulateTransaction', [
    signedBase64,
    { encoding: 'base64', commitment: 'processed', ...(pre && expect ? { accounts: { encoding: 'jsonParsed', addresses: [expect.owner, ...tokenAccounts] } } : {}) },
  ]);
  if (sim?.value?.err) throw solanaSimError(sim.value.err, sim.value.logs ?? []);
  if (pre && expect) {
    const post = balancesFromSimulation(sim?.value?.accounts, tokenAccounts.length);
    // Réponse sans soldes (nœud qui ignore `accounts`) : on ne peut pas conclure, la simulation d'échec a passé.
    if (post) {
      const verdict = checkSolanaBalanceDeltas(pre, post, expect);
      if (!verdict.ok) throw new WalletError('NOT_SUPPORTED', `Échange refusé : la transaction ferait sortir plus que le montant demandé (${verdict.reason})`);
    } else {
      console.warn('[solana-guard] simulation sans soldes : contrôle des mouvements sauté');
    }
  }

  const hash = await rpc.rpc<string>('sendTransaction', [signedBase64, { encoding: 'base64', maxRetries: 3 }]);
  // `WalletError` et non `Error` nu : le code est ce qui permet de traduire.
  // Une phrase française jetée ici ressortait telle quelle dans toutes les langues.
  if (!hash) throw new WalletError('BROADCAST_FAILED', 'Diffusion refusée par le réseau Solana');

  onStatus?.('confirming');
  const deadline = Date.now() + (opts.confirmTimeoutMs ?? 75_000);
  while (Date.now() < deadline) {
    await new Promise((r) => setTimeout(r, 2_000));
    try {
      const st = await rpc.rpc<{ value?: ({ err?: unknown; confirmationStatus?: string } | null)[] }>('getSignatureStatuses', [[hash]]);
      const s = st?.value?.[0];
      if (s?.err) throw new WalletError('TX_FAILED', `Transaction échouée on-chain : ${JSON.stringify(s.err).slice(0, 100)}`);
      if (s?.confirmationStatus === 'confirmed' || s?.confirmationStatus === 'finalized') return hash;
    } catch (e) {
      if (e instanceof Error && e.message.startsWith('Transaction échouée')) throw e;
      /* RPC muet : on réessaie */
    }
  }
  throw new WalletError('TX_UNCONFIRMED', `Confirmation non reçue après ${Math.round((opts.confirmTimeoutMs ?? 75_000) / 1000)} s. Vérifiez sur l’explorateur : ${hash}`);
}
