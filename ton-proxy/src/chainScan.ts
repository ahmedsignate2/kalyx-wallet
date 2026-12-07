/**
 * LECTURE DE LA BLOCKCHAIN POUR L'ACCORD PARTENAIRE — la commission ne compte que si elle est ARRIVÉE sur un compte Kalyx.
 *
 * On ne part jamais de ce que l'app a déclaré : on lit la chaîne.
 *  - Solana : les transactions de chaque wallet Solana d'un filleul (lié par les deux clés) dans la période ; la commission
 *    est la hausse du solde USDC / USDT du portefeuille de commission dans cette transaction (solanaCommission).
 *  - EVM : les transferts USDC / USDT reçus par le portefeuille de commission dans la période ; l'expéditeur de la
 *    transaction doit être un filleul (evmCommission).
 * Le réseau est injecté (`rpc`) : tout le reste est testable sans connexion.
 */
import { EVM_STABLES, evmCommission, solanaCommission, TRANSFER_TOPIC, unitsToCents, unitsToMicros } from './commissionProof.ts';

export type Rpc = (url: string, method: string, params: unknown[]) => Promise<unknown>;

export type Received = { tx: string; chain: string; payer: string; referee: string; at: number; cents: number; micros: number; detail: string };
export type Manual = { tx: string; chain: string; payer: string; reason: string };
export type Scan = { received: Received[]; manual: Manual[]; warnings: string[] };

const pad = (a: string) => `0x${a.toLowerCase().replace(/^0x/, '').padStart(64, '0')}`;
const hexToNum = (h: unknown): number => (typeof h === 'string' && /^0x[0-9a-fA-F]+$/.test(h) ? Number(BigInt(h)) : NaN);

/* ── Solana ─────────────────────────────────────────────────────────────── */

export type SolWallet = { sol: string; ref: string };

type SigInfo = { signature?: string; blockTime?: number | null; err?: unknown };
type ParsedTx = { blockTime?: number | null; meta?: { err?: unknown; preBalances?: number[]; postBalances?: number[] } | null; transaction?: { message?: { accountKeys?: { pubkey?: string }[] } } };

/** Signatures d'un compte entre deux dates, de la plus récente à la plus ancienne (par pages de 1000). */
export async function solanaSignatures(rpc: Rpc, url: string, address: string, startMs: number, endMs: number, maxPages = 10): Promise<SigInfo[]> {
  const out: SigInfo[] = [];
  let before: string | undefined;
  for (let page = 0; page < maxPages; page++) {
    const r = (await rpc(url, 'getSignaturesForAddress', [address, { limit: 1000, ...(before ? { before } : {}) }])) as SigInfo[] | null;
    if (!Array.isArray(r) || r.length === 0) break;
    let reachedStart = false;
    for (const s of r) {
      const t = typeof s.blockTime === 'number' ? s.blockTime * 1000 : NaN;
      if (!Number.isFinite(t) || !s.signature) continue;
      if (t < startMs) reachedStart = true;
      else if (t < endMs && s.err == null) out.push(s);
    }
    if (reachedStart || r.length < 1000) break;
    before = r[r.length - 1].signature;
  }
  return out;
}

/** Hausse du solde SOL du portefeuille de commission dans cette transaction (en lamports), 0 si aucune. */
function solGain(tx: ParsedTx, feeOwner: string): number {
  const keys = tx.transaction?.message?.accountKeys ?? [];
  const i = keys.findIndex((k) => k.pubkey === feeOwner);
  if (i < 0) return 0;
  const d = (tx.meta?.postBalances?.[i] ?? 0) - (tx.meta?.preBalances?.[i] ?? 0);
  return d > 0 ? d : 0;
}

export async function solanaScan(rpc: Rpc, url: string, feeOwner: string, wallets: SolWallet[], startMs: number, endMs: number): Promise<Scan> {
  const scan: Scan = { received: [], manual: [], warnings: [] };
  const seen = new Set<string>();
  for (const w of wallets) {
    let sigs: SigInfo[];
    try {
      sigs = await solanaSignatures(rpc, url, w.sol, startMs, endMs);
    } catch (e) {
      scan.warnings.push(`Solana ${w.sol} : lecture impossible (${String(e).slice(0, 80)}), ses échanges ne sont pas comptés`);
      continue;
    }
    for (const s of sigs) {
      const sig = s.signature!;
      if (seen.has(sig)) continue;
      seen.add(sig);
      let tx: ParsedTx | null;
      try {
        tx = (await rpc(url, 'getTransaction', [sig, { encoding: 'jsonParsed', maxSupportedTransactionVersion: 0, commitment: 'confirmed' }])) as ParsedTx | null;
      } catch (e) {
        scan.warnings.push(`Solana ${sig} : lecture impossible, échange non compté`);
        continue;
      }
      const p = solanaCommission(tx, feeOwner, w.sol);
      const at = (s.blockTime as number) * 1000;
      if (p.ok) scan.received.push({ tx: sig, chain: 'solana', payer: w.sol, referee: w.ref, at, cents: p.cents, micros: p.micros, detail: p.detail });
      else if (/à contrôler/.test(p.reason)) scan.manual.push({ tx: sig, chain: 'solana', payer: w.sol, reason: p.reason });
      else if (tx && solGain(tx, feeOwner) > 0 && /^aucune commission/.test(p.reason)) scan.manual.push({ tx: sig, chain: 'solana', payer: w.sol, reason: `commission reçue en SOL (${solGain(tx, feeOwner)} lamports) : à contrôler à la main` });
    }
  }
  return scan;
}

/* ── EVM ────────────────────────────────────────────────────────────────── */

export type EvmChain = { id: number; name: string; url: string };

/**
 * Premier bloc dont l'horodatage est ≥ `ts` (secondes). On part du bloc le plus récent et on recule par pas doublés,
 * puis dichotomie : on ne touche jamais aux vieux blocs, que les nœuds publics ont souvent supprimés.
 */
export async function firstBlockAtOrAfter(rpc: Rpc, url: string, ts: number, latest: number): Promise<number> {
  const stamp = async (n: number) => {
    const t = hexToNum(((await rpc(url, 'eth_getBlockByNumber', [`0x${n.toString(16)}`, false])) as { timestamp?: string } | null)?.timestamp);
    if (!Number.isFinite(t)) throw new Error('bloc illisible');
    return t;
  };
  let hi = latest;
  if ((await stamp(hi)) < ts) return latest + 1; // la date est dans le futur
  let lo = hi;
  for (let step = 1000; lo > 0; step *= 2) {
    lo = Math.max(0, hi - step);
    if ((await stamp(lo)) < ts) break;
    hi = lo;
  }
  while (lo < hi) {
    const mid = Math.floor((lo + hi) / 2);
    if ((await stamp(mid)) < ts) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

type EvmLog = { transactionHash?: string; address?: string; topics?: string[] };

/** Plus grande plage de blocs acceptée par chaque nœud, apprise au fil des refus : on ne la redécouvre pas à chaque requête. */
const learnedSpan = new Map<string, number>();

/** `eth_getLogs` par tranches de blocs, réduites quand le nœud refuse la plage (limites des nœuds publics). */
export async function logsChunked(rpc: Rpc, url: string, filter: { address: string; topics: unknown[] }, from: number, to: number, span = 1_000_000): Promise<EvmLog[]> {
  const out: EvmLog[] = [];
  let a = from;
  span = Math.min(span, learnedSpan.get(url) ?? span);
  while (a <= to) {
    const b = Math.min(a + span - 1, to);
    try {
      const r = (await rpc(url, 'eth_getLogs', [{ fromBlock: `0x${a.toString(16)}`, toBlock: `0x${b.toString(16)}`, ...filter }])) as EvmLog[] | null;
      if (!Array.isArray(r)) throw new Error('réponse invalide');
      out.push(...r);
      a = b + 1;
    } catch (e) {
      if (span <= 1000) throw e;
      // Le nœud dit souvent sa limite (« exceed maximum block range: 50000 ») : on la prend telle quelle.
      const said = Number(/(?:range|limit|blocks?)\D{0,40}?(\d{4,9})/i.exec(String((e as Error)?.message ?? e))?.[1]);
      span = Number.isFinite(said) && said >= 1000 && said < span ? said : Math.max(1000, Math.floor(span / 4));
      learnedSpan.set(url, span);
    }
  }
  return out;
}

/** Transferts de stables vers le portefeuille de commission dans [from, to]. */
export const evmLogs = (rpc: Rpc, url: string, token: string, feeOwner: string, from: number, to: number): Promise<EvmLog[]> =>
  logsChunked(rpc, url, { address: token, topics: [TRANSFER_TOPIC, null, pad(feeOwner)] }, from, to);

export async function evmScan(rpc: Rpc, chains: EvmChain[], feeOwner: string, referees: Set<string>, startMs: number, endMs: number): Promise<Scan> {
  const one = async (c: EvmChain): Promise<Scan> => {
    const scan: Scan = { received: [], manual: [], warnings: [] };
    const tokens = Object.keys(EVM_STABLES[c.id] ?? {});
    if (tokens.length === 0) return scan;
    try {
      const latest = hexToNum(await rpc(c.url, 'eth_blockNumber', []));
      if (!Number.isFinite(latest)) throw new Error('bloc courant illisible');
      const from = await firstBlockAtOrAfter(rpc, c.url, Math.floor(startMs / 1000), latest);
      const to = Math.min(latest, (await firstBlockAtOrAfter(rpc, c.url, Math.floor(endMs / 1000), latest)) - 1);
      if (to < from) return scan;
      const hashes = new Set<string>();
      for (const token of tokens) for (const l of await evmLogs(rpc, c.url, token, feeOwner, from, to)) if (l.transactionHash) hashes.add(l.transactionHash.toLowerCase());
      for (const h of hashes) {
        const t = (await rpc(c.url, 'eth_getTransactionByHash', [h])) as { from?: string } | null;
        const payer = typeof t?.from === 'string' ? t.from.toLowerCase() : '';
        if (!referees.has(payer)) continue; // pas un filleul : ne regarde pas ce partenariat
        const receipt = (await rpc(c.url, 'eth_getTransactionReceipt', [h])) as { blockNumber?: string } | null;
        const block = (await rpc(c.url, 'eth_getBlockByNumber', [receipt?.blockNumber ?? '0x0', false])) as { timestamp?: string } | null;
        const at = hexToNum(block?.timestamp) * 1000;
        const p = evmCommission(receipt, payer, c.id, feeOwner, payer);
        if (p.ok && Number.isFinite(at)) scan.received.push({ tx: h, chain: c.name, payer, referee: payer, at, cents: p.cents, micros: p.micros, detail: p.detail });
        else if (!p.ok && /à contrôler/.test(p.reason)) scan.manual.push({ tx: h, chain: c.name, payer, reason: p.reason });
      }
    } catch (e) {
      scan.warnings.push(`${c.name} : lecture impossible (${String(e).slice(0, 80)}), les commissions de ce réseau ne sont pas comptées`);
    }
    return scan;
  };
  // Un réseau = un hôte : on les lit en parallèle.
  const parts = await Promise.all(chains.map(one));
  return { received: parts.flatMap((p) => p.received), manual: parts.flatMap((p) => p.manual), warnings: parts.flatMap((p) => p.warnings) };
}

/* ── Contrôle « le partenaire n'a jamais financé un filleul » ────────────── */

export type Funding = { address: string; reason: string };

/**
 * Solana : toute transaction où un wallet Solana du partenaire ET un wallet Solana d'un filleul apparaissent ensemble
 * (envoi de SOL ou de jetons, dans un sens ou dans l'autre) fait écarter ce filleul. On regarde toute l'historique récent
 * du filleul, pas seulement la période : un wallet financé avant le code reste un wallet financé.
 */
export async function solanaFunding(rpc: Rpc, url: string, partnerSol: Set<string>, wallets: SolWallet[], maxSigs = 300): Promise<{ blocked: Funding[]; warnings: string[] }> {
  const blocked: Funding[] = [];
  const warnings: string[] = [];
  if (partnerSol.size === 0) warnings.push("aucun wallet Solana lié pour le partenaire : un envoi Solana du partenaire vers un filleul ne peut pas être détecté");
  for (const w of wallets) {
    if (partnerSol.has(w.sol)) {
      blocked.push({ address: w.ref, reason: 'son wallet Solana est celui du partenaire' });
      continue;
    }
    if (partnerSol.size === 0) continue;
    try {
      const sigs = ((await rpc(url, 'getSignaturesForAddress', [w.sol, { limit: maxSigs }])) as SigInfo[] | null) ?? [];
      for (const s of sigs) {
        if (!s.signature) continue;
        const tx = (await rpc(url, 'getTransaction', [s.signature, { encoding: 'jsonParsed', maxSupportedTransactionVersion: 0, commitment: 'confirmed' }])) as ParsedTx | null;
        const keys = tx?.transaction?.message?.accountKeys ?? [];
        if (keys.some((k) => k.pubkey && partnerSol.has(k.pubkey))) {
          blocked.push({ address: w.ref, reason: `transaction Solana en commun avec le partenaire (${s.signature.slice(0, 12)}…)` });
          break;
        }
      }
    } catch {
      warnings.push(`Solana ${w.sol} : historique illisible, le contrôle de financement n'a pas pu être fait pour ce filleul`);
    }
  }
  return { blocked, warnings };
}

/**
 * EVM : transferts de USDC / USDT du partenaire (ou de ses adresses liées) vers un filleul, dans la période, sur chaque réseau.
 * Les envois en monnaie native (ETH, BNB…) ne laissent pas de trace dans les journaux : ils ne sont PAS vus ici.
 */
export async function evmFunding(rpc: Rpc, chains: EvmChain[], partnerEvm: Set<string>, referees: Set<string>, startMs: number, endMs: number): Promise<{ blocked: Funding[]; warnings: string[] }> {
  const warnings = ["envois en monnaie native (ETH, BNB, POL…) du partenaire vers un filleul : non détectables ici, à vérifier à la main sur un explorateur"];
  const refTopics = [...referees].map(pad);
  const parTopics = [...partnerEvm].map(pad);
  if (refTopics.length === 0 || parTopics.length === 0) return { blocked: [], warnings };
  const one = async (c: EvmChain): Promise<{ blocked: Funding[]; warnings: string[] }> => {
    const res = { blocked: [] as Funding[], warnings: [] as string[] };
    const tokens = Object.keys(EVM_STABLES[c.id] ?? {});
    if (tokens.length === 0) return res;
    try {
      const latest = hexToNum(await rpc(c.url, 'eth_blockNumber', []));
      const from = await firstBlockAtOrAfter(rpc, c.url, Math.floor(startMs / 1000), latest);
      for (const token of tokens) {
        for (const [a, b] of [[parTopics, refTopics], [refTopics, parTopics]] as const) {
          const logs = await logsChunked(rpc, c.url, { address: token, topics: [TRANSFER_TOPIC, a as unknown as string[], b as unknown as string[]] }, from, latest);
          for (const l of logs) {
            const other = `0x${(l.topics?.[a === parTopics ? 2 : 1] ?? '').slice(26)}`.toLowerCase();
            if (referees.has(other)) res.blocked.push({ address: other, reason: `transfert de stables avec le partenaire sur ${c.name}` });
          }
        }
      }
    } catch (e) {
      res.warnings.push(`${c.name} : contrôle de financement impossible (${String(e).slice(0, 80)})`);
    }
    return res;
  };
  const parts = await Promise.all(chains.map(one));
  return { blocked: parts.flatMap((p) => p.blocked), warnings: [...warnings, ...parts.flatMap((p) => p.warnings)] };
}

/* ── Etherscan (par le relais) : réseaux où les nœuds publics refusent l'historique ───────────────────────────────── */

/** Lecture JSON d'un chemin du relais, ex. `/etherscan/v2/api?chainid=1&…`. */
export type RelayGet = (path: string) => Promise<unknown>;
type EsRow = { hash?: string; from?: string; to?: string; contractAddress?: string; value?: string; tokenDecimal?: string; timeStamp?: string; isError?: string; txreceipt_status?: string };

/** Toutes les lignes d'une liste Etherscan (de la plus récente à la plus ancienne) jusqu'à `startMs`. « Aucune transaction » = liste vide. */
async function esList(get: RelayGet, chainId: number, action: 'txlist' | 'tokentx', address: string, startMs: number, maxPages = 20): Promise<EsRow[]> {
  const out: EsRow[] = [];
  for (let page = 1; page <= maxPages; page++) {
    const r = (await get(`/etherscan/v2/api?chainid=${chainId}&module=account&action=${action}&address=${address}&page=${page}&offset=1000&sort=desc`)) as { status?: string; message?: string; result?: unknown } | null;
    if (!r || !Array.isArray(r.result)) {
      if (r?.message === 'No transactions found') break;
      throw new Error(typeof r?.result === 'string' ? r.result.slice(0, 80) : 'réponse invalide');
    }
    const rows = r.result as EsRow[];
    out.push(...rows);
    const last = Number(rows[rows.length - 1]?.timeStamp) * 1000;
    if (rows.length < 1000 || (Number.isFinite(last) && last < startMs)) break;
  }
  return out;
}

/**
 * Commissions reçues en USDC / USDT, lues sur Etherscan : les transferts vers le portefeuille de commission dans la période,
 * dont la transaction a été envoyée PAR un filleul (liste des transactions du filleul, réussies).
 */
export async function etherscanScan(get: RelayGet, chains: { id: number; name: string }[], feeOwner: string, referees: Set<string>, startMs: number, endMs: number): Promise<Scan> {
  const scan: Scan = { received: [], manual: [], warnings: [] };
  const fee = feeOwner.toLowerCase();
  for (const c of chains) {
    const stables = EVM_STABLES[c.id] ?? {};
    try {
      // 1) transferts de stables reçus par le portefeuille de commission dans la période, par transaction
      const byTx = new Map<string, { units: bigint; decimals: number; at: number }>();
      for (const r of await esList(get, c.id, 'tokentx', fee, startMs)) {
        const token = stables[String(r.contractAddress ?? '').toLowerCase()];
        const at = Number(r.timeStamp) * 1000;
        if (!token || String(r.to ?? '').toLowerCase() !== fee || !r.hash || !(at >= startMs && at < endMs) || !/^\d+$/.test(r.value ?? '')) continue;
        const cur = byTx.get(r.hash.toLowerCase()) ?? { units: 0n, decimals: token.decimals, at };
        if (cur.decimals !== token.decimals) continue; // deux jetons de décimales différentes dans la même transaction : jamais mélangés
        cur.units += BigInt(r.value!);
        byTx.set(r.hash.toLowerCase(), cur);
      }
      if (byTx.size === 0) continue;
      // 2) la transaction vient-elle d'un filleul ? (ses transactions réussies, envoyées par lui)
      for (const ref of referees) {
        const mine = new Set((await esList(get, c.id, 'txlist', ref, startMs)).filter((t) => String(t.from ?? '').toLowerCase() === ref && t.isError === '0' && t.hash).map((t) => t.hash!.toLowerCase()));
        for (const [hash, v] of byTx) {
          if (!mine.has(hash)) continue;
          const cents = unitsToCents(v.units, v.decimals);
          scan.received.push({ tx: hash, chain: c.name, payer: ref, referee: ref, at: v.at, cents, micros: unitsToMicros(v.units, v.decimals), detail: `${v.units} unités (Etherscan)` });
        }
      }
    } catch (e) {
      scan.warnings.push(`${c.name} (Etherscan) : lecture impossible (${String(e).slice(0, 80)}), les commissions de ce réseau ne sont pas comptées`);
    }
  }
  return scan;
}

/** Financement sur Etherscan : toute transaction, native ou de jeton, entre le partenaire et un filleul écarte le filleul. */
export async function etherscanFunding(get: RelayGet, chains: { id: number; name: string }[], partnerEvm: Set<string>, referees: Set<string>, startMs: number): Promise<{ blocked: Funding[]; warnings: string[] }> {
  const blocked: Funding[] = [];
  const warnings: string[] = [];
  for (const c of chains) {
    try {
      for (const ref of referees) {
        for (const action of ['txlist', 'tokentx'] as const) {
          for (const r of await esList(get, c.id, action, ref, 0, 3)) {
            const a = String(r.from ?? '').toLowerCase();
            const b = String(r.to ?? '').toLowerCase();
            if ((partnerEvm.has(a) && b === ref) || (partnerEvm.has(b) && a === ref)) {
              blocked.push({ address: ref, reason: `transaction avec le partenaire sur ${c.name} (${String(r.hash).slice(0, 12)}…)` });
              break;
            }
          }
        }
      }
    } catch (e) {
      warnings.push(`${c.name} (Etherscan) : contrôle de financement impossible (${String(e).slice(0, 80)})`);
    }
  }
  return { blocked, warnings };
}
