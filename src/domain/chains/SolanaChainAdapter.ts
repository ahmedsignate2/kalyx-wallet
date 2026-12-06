/**
 * Adapter Solana (mainnet-beta, adresses base58 ed25519).
 *
 * Périmètre : dérivation d'adresse, solde, historique, tokens SPL, et envoi
 * (SOL natif via `sendSolana`, tokens SPL via `sendSplToken`). L'envoi Solana
 * repose sur un modèle de compte + transaction ed25519 propre à Solana ; les
 * méthodes génériques EVM (prepare/sign/broadcast) lèvent donc NOT_SUPPORTED.
 */
import type {
  Account,
  Balance,
  ChainAdapter,
  ChainConfig,
  TransferIntent,
  TransferParams,
  TxSummary,
  TxParsed,
  UnsignedTx,
} from './types';
import { deriveSolanaAccount, isValidSolanaAddress } from '../../crypto/solana';
import { parseAmount } from '../validation/amount';
import { WalletError } from '../errors';
import { tryInOrder, withTimeout, withRetry } from './net';
import { buildTransferMessage, signAndSerialize } from './solTx';
import { parseSolanaTx, tokenDeltaTx, type SolTxResponse } from './solHistory';
import {
  parseTokenAccounts,
  mergeTokenAccounts,
  capSplTokens,
  SPL_TOKEN_PROGRAM,
  SPL_TOKEN_2022_PROGRAM,
  type SplToken,
} from '../tokens/splTokens';
import { fetchSplMetadata } from '../tokens/splMetadata';
import { parseTransferFeeConfig, type TransferFeeConfig } from '../tokens/token2022';
import { buildSplTransferMessage } from './solSpl';
import {
  priorityInstructions,
  pickPriorityFee,
  CU_SOL_TRANSFER,
  CU_SPL_TRANSFER,
  sendComputeUnits,
} from './solPriority';
import { technicalLogger } from '../../../lib/technicalLogger';
import { RELAY_QUOTE_TIMEOUT_MS, RELAY_URL, relayOrDirect } from '../net/relay';

/**
 * Réessais pour une LECTURE d'historique.
 *
 * Deux tentatives et 300 ms d'attente, là où le défaut de `withRetry` en fait
 * trois avec un repli exponentiel à partir d'une seconde. Ce défaut est juste
 * pour une DIFFUSION de transaction, où abandonner coûte un envoi perdu. Pour une
 * lecture, il transformait un fournisseur muet en vingt-sept secondes d'attente —
 * et l'adaptateur en essaie jusqu'à quatre à la suite, ce qui dépassait la
 * minute. Une lecture qui échoue n'a rien perdu : le cache garde la valeur
 * précédente, et le prochain rafraîchissement retentera.
 */
const READ_RETRIES = 2;
const READ_BACKOFF_MS = 300;

const API_TIMEOUT_MS = 12_000;

/**
 * Commitment pour récupérer le blockhash d'une transaction à émettre.
 *
 * `confirmed` et non `finalized` : le blockhash finalisé a une douzaine de
 * secondes de retard, prises directement sur les ~60 s de validité. On partait
 * donc avec un quart de la fenêtre déjà consommé, pour rien — `finalized` ne
 * sert qu'à LIRE un état définitif, pas à préparer un envoi.
 */
const SEND_COMMITMENT = 'confirmed';

/** Intervalle entre deux relevés d'état d'une transaction émise. */
const CONFIRM_POLL_MS = 1_500;

/**
 * Au-delà, on arrête d'attendre. ~60 s correspond à la durée de validité d'un
 * blockhash : passé ce délai, la transaction ne peut plus être incluse, donc
 * continuer à interroger ne renseignerait sur rien.
 */
const CONFIRM_TIMEOUT_MS = 60_000;

/**
 * Compléments Solana Pay portés par un transfert.
 *
 * `references` sont des comptes en lecture seule non signataires, sans effet
 * sur le transfert : c'est le seul moyen pour le marchand de retrouver CETTE
 * transaction. `memo` est inscrit on-chain via le programme SPL Memo.
 */
export interface SolanaPayExtras {
  references?: string[];
  memo?: string;
}

export class SolanaChainAdapter implements ChainAdapter {
  readonly config: ChainConfig;

  constructor(config: ChainConfig) {
    if (config.family !== 'solana') {
      throw new Error(`Config non-Solana passée à SolanaChainAdapter: ${config.id}`);
    }
    this.config = config;
  }

  deriveAccount(seed: Uint8Array, index = 0): Account {
    const { address, path } = deriveSolanaAccount(seed, index);
    return { chain: this.config.id, address, index, path };
  }

  /** Appel JSON-RPC Solana avec timeout + repli sur les RPC de secours. */
  async rpc<T = unknown>(method: string, params: unknown[]): Promise<T> {
    const started = Date.now();
    const body = JSON.stringify({ jsonrpc: '2.0', id: 1, method, params });
    try {
      const result = await tryInOrder(
        this.config.rpcUrls,
        async (base) => {
          const res = await withTimeout(
            fetch(base, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body }),
            API_TIMEOUT_MS,
            () => new Error('timeout'),
          );
          // Statut d'échec ou corps illisible (page HTML de refus) : la faute de CE serveur, on passe au suivant.
          // Statut d'échec, corps illisible (page HTML de refus) ou erreur du relais lui-même
          // (`{ error: "quota" }`) : la faute de CE serveur, on passe au suivant.
          const json = (await res.json().catch(() => null)) as { result?: T; error?: string | { message?: string } } | null;
          if (!res.ok || !json || typeof json.error === 'string') {
            throw Object.assign(new Error(`HTTP ${res.status}${typeof json?.error === 'string' ? ` : ${json.error}` : json ? '' : ' : réponse illisible'}`), { code: 'SERVER_ERROR' });
          }
          if (json.error) throw new Error(json.error.message ?? 'Erreur RPC Solana');
          return json.result as T;
        },
        { timeoutMs: API_TIMEOUT_MS, key: `sol:${this.config.id}` },
      );
      technicalLogger.logRpc(method, 200, undefined, { chain: this.config.name, elapsedMs: Date.now() - started });
      return result;
    } catch (err) {
      const errorMsg = err instanceof Error ? err.message : String(err);
      technicalLogger.logRpc(method, 500, errorMsg, { chain: this.config.name, elapsedMs: Date.now() - started });
      throw err;
    }
  }

  async getBalance(address: string): Promise<Balance> {
    if (!isValidSolanaAddress(address)) {
      throw new WalletError('INVALID_ADDRESS', 'Adresse Solana invalide');
    }
    const result = await this.rpc<{ value?: number }>('getBalance', [address]);
    return {
      raw: BigInt(result?.value ?? 0), // lamports (1 SOL = 1e9 lamports)
      decimals: this.config.nativeDecimals,
      symbol: this.config.nativeSymbol,
    };
  }

  /**
   * Historique du compte, chaque ligne ESTAMPILLÉE de sa chaîne.
   *
   * L'estampillage se fait ici et nulle part ailleurs : les analyseurs lisent la
   * réponse d'un indexeur et ignorent de quel réseau il s'agit, alors que
   * l'adaptateur ne parle que du sien. Un seul point de passage, donc aucune
   * liste ne peut ressortir sans sa chaîne — et l'accueil cesse de deviner les
   * décimales d'après le réseau affiché.
   */
  async getHistory(address: string): Promise<TxSummary[]> {
    const base = await this.fetchHistory(address);
    // Versements qui ne touchent QUE un compte de jeton (commission Jupiter, distribution d'un programme) :
    // absents de l'historique de l'adresse. Échec ou lenteur : l'historique de base reste servi tel quel.
    const extra = await this.tokenAccountOnlyHistory(address, new Set(base.map((t) => t.hash))).catch(() => []);
    return [...base, ...extra].sort((a, b) => b.timestamp - a.timestamp).map((tx) => ({ ...tx, chain: this.config.id }));
  }

  /**
   * Mouvements de jetons vus UNIQUEMENT par les comptes de jeton de l'adresse.
   * Au plus 5 comptes (les premiers rendus par le nœud) et 6 signatures chacun ;
   * chaque transaction n'est lue qu'une fois, trois à la fois, et lue du point de
   * vue du propriétaire du compte (`tokenDeltaTx`).
   */
  private async tokenAccountOnlyHistory(address: string, known: Set<string>): Promise<TxParsed[]> {
    if (!isValidSolanaAddress(address)) return [];
    const res = await this.rpc<{ value?: Array<{ pubkey: string; account?: { data?: { parsed?: { info?: { mint?: string } } } } }> }>('getTokenAccountsByOwner', [
      address,
      { programId: 'TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA' },
      { encoding: 'jsonParsed' },
    ]);
    const accounts = (res?.value ?? []).slice(0, 5);
    const todo = new Map<string, string>(); // signature → mint
    for (const acc of accounts) {
      const mint = acc.account?.data?.parsed?.info?.mint;
      if (!mint) continue;
      const sigs = await this.rpc<Array<{ signature: string; err?: unknown }>>('getSignaturesForAddress', [acc.pubkey, { limit: 6 }]).catch(() => []);
      for (const x of Array.isArray(sigs) ? sigs : []) if (!known.has(x.signature) && !todo.has(x.signature)) todo.set(x.signature, mint);
    }
    const out: TxParsed[] = [];
    const entries = [...todo.entries()].slice(0, 12);
    for (let i = 0; i < entries.length; i += 3) {
      const batch = await Promise.all(
        entries.slice(i, i + 3).map(([sig]) =>
          withRetry(() => this.rpc<SolTxResponse>('getTransaction', [sig, { encoding: 'jsonParsed', maxSupportedTransactionVersion: 1 }]), 2, 700).catch(() => null),
        ),
      );
      batch.forEach((tx, k) => {
        if (!tx) return;
        const [sig, mint] = entries[i + k];
        const row = tokenDeltaTx(address, mint, sig, tx);
        if (row) out.push(row);
      });
    }
    return out;
  }

  /**
   * HISTORIQUE D'UN JETON SPL. Un jeton vit sur un COMPTE DE JETON (l'ATA), pas
   * sur l'adresse : un versement qui ne touche que ce compte (commission
   * Jupiter, distribution d'un programme) n'apparaît jamais dans l'historique
   * de l'adresse. On lit donc les signatures des comptes du jeton, puis le même
   * parseur que l'historique RPC, du point de vue du propriétaire.
   */
  async getTokenHistory(address: string, mint: string, limit = 20, symbol?: string): Promise<TxSummary[]> {
    if (!isValidSolanaAddress(address) || !isValidSolanaAddress(mint)) return [];
    const res = await this.rpc<{ value?: Array<{ pubkey: string }> }>('getTokenAccountsByOwner', [address, { mint }, { encoding: 'jsonParsed' }]);
    const accounts = (res?.value ?? []).map((a) => a.pubkey).slice(0, 3);
    const sigs: Array<{ signature: string; blockTime?: number | null }> = [];
    for (const acc of accounts) {
      const list = await this.rpc<Array<{ signature: string; blockTime?: number | null }>>('getSignaturesForAddress', [acc, { limit }]).catch(() => []);
      for (const x of Array.isArray(list) ? list : []) if (!sigs.some((y) => y.signature === x.signature)) sigs.push(x);
    }
    sigs.sort((a, b) => (b.blockTime ?? 0) - (a.blockTime ?? 0));
    // Trois requêtes à la fois : un nœud public refuse (429) une rafale de 20.
    const picked = sigs.slice(0, limit);
    const out: TxSummary[] = [];
    for (let i = 0; i < picked.length; i += 3) {
      const batch = await Promise.all(
        picked.slice(i, i + 3).map((x) =>
          withRetry(() => this.rpc<SolTxResponse>('getTransaction', [x.signature, { encoding: 'jsonParsed', maxSupportedTransactionVersion: 1 }]), 3, 900).catch(() => null),
        ),
      );
      batch.forEach((tx, k) => {
        if (!tx) return;
        const sum = tokenDeltaTx(address, mint, picked[i + k].signature, tx, symbol);
        if (sum) out.push({ ...sum, chain: this.config.id });
      });
    }
    return out;
  }

  /** Historique brut : Helius si disponible, sinon les signatures RPC. */
  private async fetchHistory(address: string): Promise<TxParsed[]> {
    if (!isValidSolanaAddress(address)) return [];
    
    const HELIUS_KEY = process.env.EXPO_PUBLIC_HELIUS_KEY;
    // Clé locale, sinon le relais Kalyx (clé côté serveur) ; ni l'un ni l'autre → signatures RPC.
    if (HELIUS_KEY || RELAY_URL) {
      try {
        return await withRetry(async () => {
          const res = await withTimeout(
            HELIUS_KEY
              ? fetch(`https://api.helius.xyz/v0/addresses/${address}/transactions?api-key=${HELIUS_KEY}`)
              : relayOrDirect('heliusapi', `/helius/v0/addresses/${address}/transactions`, null),
            API_TIMEOUT_MS,
            () => new Error('timeout')
          );
          if (!res) throw new Error('Helius indisponible');
          if (res.ok) {
            const json = await res.json();
            if (Array.isArray(json)) {
              return json.map((tx: any) => {
                const isOut = tx.feePayer === address || (tx.tokenTransfers && tx.tokenTransfers.some((t: any) => t.fromUserAccount === address));
                const nativeTransfers = Array.isArray(tx.nativeTransfers) ? tx.nativeTransfers : [];
                const received = nativeTransfers
                  .filter((t: any) => t.toUserAccount === address)
                  .reduce((sum: bigint, t: any) => sum + BigInt(t.amount || 0), 0n);
                const sent = nativeTransfers
                  .filter((t: any) => t.fromUserAccount === address)
                  .reduce((sum: bigint, t: any) => sum + BigInt(t.amount || 0), 0n);
                const nativeValue = isOut ? sent : received;
                return {
                  hash: tx.signature,
                  timestamp: tx.timestamp,
                  from: isOut ? address : tx.feePayer,
                  to: isOut ? (tx.tokenTransfers?.[0]?.toUserAccount || nativeTransfers.find((t: any) => t.toUserAccount !== address)?.toUserAccount || 'Unknown') : address,
                  value: nativeValue,
                  status: tx.transactionError ? 'failed' : 'success',
                  direction: isOut ? 'out' : 'in',
                  type: tx.type,
                  description: tx.description
                };
              });
            }
          }
          throw new Error('Helius invalid format');
        }, READ_RETRIES, READ_BACKOFF_MS);
      } catch (e) {
        // Fallback to RPC if Helius fails
      }
    }

    // 1) Dernières signatures de l'adresse.
    const sigs = await this.rpc<Array<{ signature: string }>>('getSignaturesForAddress', [address, { limit: 15 }]);
    if (!Array.isArray(sigs) || sigs.length === 0) return [];
    // 2) Détail de chaque tx (jsonParsed) → TxSummary via le parseur pur.
    const txs = await Promise.all(
      sigs.map((s) =>
        this.rpc<SolTxResponse>('getTransaction', [
          s.signature,
          { encoding: 'jsonParsed', maxSupportedTransactionVersion: 1 },
        ]).catch(() => null),
      ),
    );
    return txs
      .map((tx) => (tx ? parseSolanaTx(address, tx) : null))
      .filter((x): x is TxParsed => x !== null);
  }

  /** Tokens SPL détenus par l'adresse (solde + mint), triés par solde. */
  /**
   * Programme propriétaire d'un mint : historique ou Token-2022.
   *
   * L'information est on-chain — c'est le `owner` du compte du mint — et elle
   * fait autorité. On ne la devine pas : se tromper de programme calcule un ATA
   * faux et vise la mauvaise instruction, donc un envoi qui échoue, ou pire,
   * qui part vers un compte que personne ne contrôle.
   */
  async getMintProgram(mint: string): Promise<string> {
    if (!isValidSolanaAddress(mint)) throw new WalletError('INVALID_ADDRESS', 'Mint invalide');
    const res = await this.rpc<{ value?: { owner?: string } | null }>('getAccountInfo', [
      mint,
      { encoding: 'jsonParsed' },
    ]);
    const owner = res?.value?.owner;
    if (owner === SPL_TOKEN_PROGRAM || owner === SPL_TOKEN_2022_PROGRAM) return owner;
    if (!owner) throw new WalletError('INVALID_ADDRESS', 'Mint introuvable sur ce réseau');
    throw new WalletError('NOT_SUPPORTED', `Programme de jeton non géré : ${owner}`);
  }

  /**
   * Frais de transfert d'un mint Token-2022, ou null s'il n'en prélève pas.
   *
   * Sert à ne pas MENTIR sur le montant reçu : le programme retient un
   * pourcentage à l'arrivée, donc le destinataire reçoit moins que ce qu'on
   * envoie. Ne lève jamais — un mint sans extension, un RPC muet ou un réseau
   * qui ne connaît pas Token-2022 valent tous « pas de frais connus ».
   */
  async getTransferFeeConfig(mint: string): Promise<TransferFeeConfig | null> {
    if (!isValidSolanaAddress(mint)) return null;
    try {
      const [info, epoch] = await Promise.all([
        this.rpc<unknown>('getAccountInfo', [mint, { encoding: 'jsonParsed' }]),
        this.rpc<{ epoch?: number }>('getEpochInfo', []).then((e) => e?.epoch ?? 0),
      ]);
      return parseTransferFeeConfig(info, epoch);
    } catch {
      return null;
    }
  }

  /**
   * Solde STRICT d'un mint (SPL et Token-2022, tous comptes du propriétaire) :
   * LÈVE si le RPC échoue ou répond de travers — là où `getSplTokens` rend une
   * liste partielle. Pour tout ce qui décide d'un montant (swap).
   */
  async getSplTokenBalanceStrict(owner: string, mint: string): Promise<bigint> {
    const res = await this.rpc<{ value?: { account?: { data?: { parsed?: { info?: { tokenAmount?: { amount?: string } } } } } }[] }>(
      'getTokenAccountsByOwner',
      [owner, { mint }, { encoding: 'jsonParsed', commitment: 'confirmed' }],
    );
    if (!res || !Array.isArray(res.value)) throw new Error('Réponse Solana illisible');
    return res.value.reduce((sum, acc) => {
      const amount = acc.account?.data?.parsed?.info?.tokenAmount?.amount;
      // Compte non décodé (nœud dégradé) : illisible, pas 0.
      if (typeof amount !== 'string' || !/^\d+$/.test(amount)) throw new Error('Compte de jeton illisible');
      return sum + BigInt(amount);
    }, 0n);
  }

  async getSplTokens(address: string): Promise<SplToken[]> {
    if (!isValidSolanaAddress(address)) return [];

    /*
     * LES DEUX programmes. On n'interrogeait que l'historique, si bien que tout
     * jeton Token-2022 — PYUSD en tête, et une part croissante des nouveaux
     * mints — était purement INVISIBLE : l'utilisateur ne voyait pas un solde
     * qu'il détenait bel et bien.
     *
     * Les deux appels sont indépendants : si l'un échoue, l'autre reste utile,
     * et mieux vaut une liste partielle qu'un portefeuille vide.
     */
    const query = async (programId: string): Promise<SplToken[]> => {
      try {
        const res = await this.rpc<{ value?: unknown[] }>('getTokenAccountsByOwner', [
          address,
          { programId },
          { encoding: 'jsonParsed' },
        ]);
        return parseTokenAccounts((res?.value ?? []) as never, programId);
      } catch {
        return [];
      }
    };

    const tokens = capSplTokens(
      mergeTokenAccounts(...(await Promise.all([query(SPL_TOKEN_PROGRAM), query(SPL_TOKEN_2022_PROGRAM)]))),
    );

    // Enrichit les mints hors table curée (nom/symbole/logo réels via Jupiter).
    // Best-effort : si le réseau échoue, les tokens gardent leur mint tronqué.
    const meta = await fetchSplMetadata(tokens.map((t) => t.mint));
    if (Object.keys(meta).length === 0) return tokens;
    return tokens.map((t) => {
      const m = meta[t.mint];
      return m ? { ...t, symbol: m.symbol, name: m.name, logo: t.logo ?? m.logo } : t;
    });
  }

  /** Validation HORS-LIGNE d'un envoi SOL : adresse base58 valide + montant > 0. */
  buildTransfer(params: TransferParams): TransferIntent {
    if (!isValidSolanaAddress(params.to)) {
      throw new WalletError('INVALID_ADDRESS', 'Adresse Solana invalide');
    }
    const value = parseAmount(params.amount, this.config.nativeDecimals).raw;
    if (value <= 0n) throw new WalletError('INVALID_AMOUNT', 'Montant invalide');
    return { to: params.to, value, evmChainId: 0 };
  }

  // Envoi Solana = `sendSolana` (appelé par walletStore selon la famille).
  async prepareTransfer(): Promise<UnsignedTx> {
    throw new WalletError('NOT_SUPPORTED', 'Utiliser sendSolana pour l’envoi Solana');
  }
  async signTransaction(): Promise<string> {
    throw new WalletError('NOT_SUPPORTED', 'Utiliser sendSolana pour l’envoi Solana');
  }
  async broadcast(): Promise<string> {
    throw new WalletError('NOT_SUPPORTED', 'Utiliser sendSolana pour l’envoi Solana');
  }

  /**
   * ENVOI SOL natif : récupère un blockhash récent, construit + signe la
   * transaction (transfert System Program), la diffuse en base64. Renvoie la
   * signature (= identifiant de tx Solana). La clé transite, n'est jamais stockée.
   */

  /**
   * Prix de priorité à appliquer, en micro-lamports par unité de calcul.
   *
   * Interroge les frais récemment observés sur le réseau et retient le centile
   * 75 (cf. solPriority). Ne lève JAMAIS : un RPC muet ne doit pas empêcher
   * d'envoyer, il fait simplement retomber sur le plancher.
   */
  private async priorityFee(): Promise<bigint> {
    try {
      const samples = await this.rpc<unknown>('getRecentPrioritizationFees', [[]]);
      return pickPriorityFee(samples);
    } catch {
      return pickPriorityFee(null);
    }
  }

  /** Blockhash récent + hauteur de bloc au-delà de laquelle il expire. */
  private async recentBlockhash(): Promise<{ blockhash: string; lastValidBlockHeight?: number }> {
    const latest = await this.rpc<{
      value?: { blockhash?: string; lastValidBlockHeight?: number };
    }>('getLatestBlockhash', [{ commitment: SEND_COMMITMENT }]);
    const blockhash = latest?.value?.blockhash;
    if (!blockhash) throw new WalletError('RPC_UNAVAILABLE', 'Blockhash Solana indisponible');
    return { blockhash, lastValidBlockHeight: latest?.value?.lastValidBlockHeight };
  }

  /**
   * Attend qu'une transaction émise soit RÉELLEMENT prise en compte.
   *
   * Sans cette étape, `sendSolana` rendait une signature et on en déduisait que
   * l'envoi avait réussi. Or sur Solana une transaction acceptée par un RPC
   * n'est pas une transaction incluse : elle peut être abandonnée en silence si
   * elle n'a pas assez de priorité, ou échouer à l'exécution. L'utilisateur
   * voyait « envoyé », l'argent n'avait pas bougé, et rien dans l'app ne le
   * contredisait jamais.
   *
   * Lève `TX_FAILED` si la chaîne rejette la transaction, `TX_EXPIRED` si le
   * blockhash périme sans inclusion.
   */
  async confirmSignature(signature: string, lastValidBlockHeight?: number): Promise<void> {
    const deadline = Date.now() + CONFIRM_TIMEOUT_MS;

    for (;;) {
      try {
        const res = await this.rpc<{
          value?: ({ err?: unknown; confirmationStatus?: string } | null)[];
        }>('getSignatureStatuses', [[signature], { searchTransactionHistory: false }]);
        const status = res?.value?.[0];
        if (status) {
          if (status.err) {
            throw new WalletError(
              'TX_FAILED',
              `Transaction rejetée par le réseau : ${JSON.stringify(status.err).slice(0, 120)}`,
            );
          }
          if (status.confirmationStatus === 'confirmed' || status.confirmationStatus === 'finalized') {
            return;
          }
        }
      } catch (e) {
        // Une erreur de lecture n'est pas un échec de la transaction : on
        // retentera. Seul un `err` explicite de la chaîne est définitif.
        if (e instanceof WalletError && e.code === 'TX_FAILED') throw e;
      }

      if (Date.now() >= deadline) break;

      /*
       * Le blockhash a-t-il expiré ? C'est la seule preuve qu'une transaction
       * non vue ne passera JAMAIS — sinon on ne saurait pas distinguer « pas
       * encore incluse » de « abandonnée ».
       */
      if (lastValidBlockHeight !== undefined) {
        try {
          const height = await this.rpc<number>('getBlockHeight', [{ commitment: SEND_COMMITMENT }]);
          if (typeof height === 'number' && height > lastValidBlockHeight) {
            throw new WalletError(
              'TX_EXPIRED',
              'Transaction abandonnée par le réseau (blockhash expiré). Les fonds n\'ont pas bougé.',
            );
          }
        } catch (e) {
          if (e instanceof WalletError && e.code === 'TX_EXPIRED') throw e;
        }
      }

      await new Promise((r) => setTimeout(r, CONFIRM_POLL_MS));
    }

    /*
     * Délai d'attente écoulé SANS preuve d'abandon (blockhash encore valide, ou
     * hauteur inconnue) : la transaction peut encore passer. « Expirée »
     * invitait à renvoyer — et les deux pouvaient être incluses.
     */
    throw new WalletError(
      'TX_UNCONFIRMED',
      'Transaction non confirmée dans le délai imparti. Vérifie l\'explorateur avant de réessayer.',
    );
  }

  async sendSolana(
    from: string,
    to: string,
    amount: string,
    signer: { secretKey: Uint8Array; publicKey: Uint8Array },
    opts?: SolanaPayExtras,
  ): Promise<string> {
    if (!isValidSolanaAddress(to)) throw new WalletError('INVALID_ADDRESS', 'Adresse destinataire invalide');
    const lamports = parseAmount(amount, this.config.nativeDecimals).raw;
    if (lamports <= 0n) throw new WalletError('INVALID_AMOUNT', 'Montant invalide');

    const [{ blockhash, lastValidBlockHeight }, microLamports] = await Promise.all([
      this.recentBlockhash(),
      this.priorityFee(),
    ]);

    const message = buildTransferMessage({
      from,
      to,
      lamports,
      recentBlockhash: blockhash,
      prefix: priorityInstructions(sendComputeUnits(CU_SOL_TRANSFER, opts?.memo), microLamports),
      references: opts?.references,
      memo: opts?.memo,
    });
    const wireTx = signAndSerialize(message, signer.secretKey);

    const sig = await this.rpc<string>('sendTransaction', [
      wireTx,
      { encoding: 'base64', preflightCommitment: SEND_COMMITMENT, maxRetries: 3 },
    ]);
    if (!sig) throw new WalletError('BROADCAST_FAILED', 'Diffusion refusée par le réseau Solana');

    await this.confirmSignature(sig, lastValidBlockHeight);
    return sig;
  }

  /**
   * ENVOI d'un token SPL : crée l'ATA du destinataire si besoin (idempotent)
   * puis transfère `amount` (unités brutes du token). Renvoie la signature.
   */
  async sendSplToken(
    from: string,
    to: string,
    amount: bigint,
    mint: string,
    decimals: number,
    signer: { secretKey: Uint8Array; publicKey: Uint8Array },
    opts?: SolanaPayExtras,
  ): Promise<string> {
    if (!isValidSolanaAddress(to)) throw new WalletError('INVALID_ADDRESS', 'Adresse destinataire invalide');
    if (!isValidSolanaAddress(mint)) throw new WalletError('INVALID_ADDRESS', 'Mint invalide');
    if (amount <= 0n) throw new WalletError('INVALID_AMOUNT', 'Montant invalide');

    const [{ blockhash, lastValidBlockHeight }, microLamports, tokenProgram] = await Promise.all([
      this.recentBlockhash(),
      this.priorityFee(),
      // Le programme du mint fait autorité on-chain : il entre dans les seeds
      // de l'ATA et dans l'instruction, on ne le devine pas.
      this.getMintProgram(mint),
    ]);

    const message = buildSplTransferMessage({
      from,
      to,
      mint,
      amount,
      decimals,
      recentBlockhash: blockhash,
      prefix: priorityInstructions(sendComputeUnits(CU_SPL_TRANSFER, opts?.memo), microLamports),
      tokenProgram,
      references: opts?.references,
      memo: opts?.memo,
    });
    const wireTx = signAndSerialize(message, signer.secretKey);

    const sig = await this.rpc<string>('sendTransaction', [
      wireTx,
      { encoding: 'base64', preflightCommitment: SEND_COMMITMENT, maxRetries: 3 },
    ]);
    if (!sig) throw new WalletError('BROADCAST_FAILED', 'Diffusion refusée par le réseau Solana');

    await this.confirmSignature(sig, lastValidBlockHeight);
    return sig;
  }

  /**
   * Simule/décode une transaction Solana avant signature via Helius.
   * Utile pour la sécurité (WalletConnect/Browser dApp).
   */
  async simulateTransaction(base64Tx: string): Promise<any> {
    const HELIUS_KEY = process.env.EXPO_PUBLIC_HELIUS_KEY;
    if (!HELIUS_KEY && !RELAY_URL) throw new WalletError('RPC_UNAVAILABLE', 'Clé Helius manquante pour la simulation');

    const init = {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        transactions: [base64Tx],
        commitment: 'finalized'
      })
    };
    const res = HELIUS_KEY
      ? await fetch(`https://api.helius.xyz/v0/transactions/simulate?api-key=${HELIUS_KEY}`, init)
      : await relayOrDirect('heliusapi', '/helius/v0/transactions/simulate', null, init, RELAY_QUOTE_TIMEOUT_MS);

    if (!res || !res.ok) throw new WalletError('RPC_UNAVAILABLE', 'Erreur lors de la simulation Helius');
    return await res.json();
  }
}
