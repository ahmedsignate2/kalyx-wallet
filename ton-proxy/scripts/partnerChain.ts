// Relevé FINAL de l'accord partenaire, lu sur la blockchain : on ne verse que ce que Kalyx a réellement reçu.
//   node --experimental-strip-types scripts/partnerChain.ts export.json [sortie.json]
//
// export.json (lignes lues dans D1, voir scripts/partnerExport.md) :
//   { "deal": { "partner": "0x…", "startMs": 0, "endMs": 0 },
//     "links":   [ { "address", "referrer", "device", "created_at" } ],      // ref_links
//     "wallets": [ { "sol", "ref" } ],                                      // ref_wallets (adresses Solana liées par les deux clés)
//     "partnerDevices": [ "…" ],                                            // ref_devices du partenaire + partner_deals.device
//     "swaps":   [ { "tx", "applied_bps" } ] }                              // ref_swaps (taux fixé par le relais, facultatif)
//
// Règle d'or : rien n'est compté sans une commission USDC / USDT arrivée sur le portefeuille de commission, dans la
// transaction même du filleul. Ni le montant déclaré par l'app, ni un swap non lu sur la chaîne, ne rapporte quoi que ce soit.
import { readFileSync, writeFileSync } from 'node:fs';
import { DEFAULT_DEAL, dollars, statement, type Deal } from '../src/partnerDeal.ts';
import { etherscanFunding, etherscanScan, evmFunding, evmScan, solanaFunding, solanaScan, type EvmChain, type RelayGet, type Rpc } from '../src/chainScan.ts';
import { addrKey } from '../src/referral.ts';

const FEE_SOLANA = process.env.FEE_SOLANA ?? '46L3QPmk7daHeDgegZCPCTkXegotaoRpwoVpDMnxhpVP';
const FEE_EVM = (process.env.FEE_EVM ?? '0x7411b6a0b4df0f3a0bab9fe2c5d5cb47ddbdb69b').toLowerCase();
const SOLANA_RPC = process.env.SOLANA_RPC ?? 'https://api.mainnet-beta.solana.com';
/** Taux le plus haut d'un échange standard : sert quand le relais n'a pas enregistré l'échange (repli prudent). */
const STANDARD_BPS = 50;

const CHAINS: EvmChain[] = [
  { id: 8453, name: 'Base', url: process.env.RPC_8453 ?? 'https://base-rpc.publicnode.com' },
  { id: 10, name: 'Optimism', url: process.env.RPC_10 ?? 'https://optimism-rpc.publicnode.com' },
  { id: 137, name: 'Polygon', url: process.env.RPC_137 ?? 'https://polygon-bor-rpc.publicnode.com' },
  { id: 56, name: 'BNB Chain', url: process.env.RPC_56 ?? 'https://bsc-rpc.publicnode.com' },
];

/** Réseaux dont les nœuds publics refusent l'historique : lus sur Etherscan, par le relais Kalyx (sa clé reste chez lui). */
const ES_CHAINS = [
  { id: 1, name: 'Ethereum' },
  { id: 42161, name: 'Arbitrum' },
];
const RELAY_URL = process.env.RELAY_URL ?? 'https://kalyx-ton-proxy.ahamedsignate2.workers.dev';

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
/** Appel JSON-RPC avec reprises : un nœud public refuse parfois, une réponse vide n'est jamais prise pour une preuve. */
const rpc: Rpc = async (url, method, params) => {
  let last = '';
  for (let i = 0; i < 6; i++) {
    let res: Response;
    try {
      res = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }) });
    } catch (e) {
      last = String(e);
      await sleep(600 * (i + 1));
      continue;
    }
    if (res.status === 429 || res.status >= 500) {
      last = `HTTP ${res.status}`;
      await sleep(1000 * (i + 1));
      continue;
    }
    const j = (await res.json().catch(() => null)) as { result?: unknown; error?: { message?: string } } | null;
    if (process.env.VERBOSE) console.error(`  rpc ${new URL(url).hostname} ${method}`);
    // Une erreur renvoyée par le nœud (plage trop grande…) est définitive : on la remonte tout de suite, sans insister.
    if (!j) throw new Error(`HTTP ${res.status}`);
    if (j.error) throw new Error(j.error.message ?? 'erreur RPC');
    await sleep(60);
    return j.result ?? null;
  }
  throw new Error(last);
};

/** Lecture JSON d'un chemin du relais, au rythme de sa limite de débit, avec reprises. */
const relayGet: RelayGet = async (p) => {
  let last = '';
  for (let i = 0; i < 6; i++) {
    try {
      const res = await fetch(`${RELAY_URL}${p}`);
      if (res.status === 429 || res.status === 503) {
        last = `HTTP ${res.status}`;
        await sleep(3000 * (i + 1));
        continue;
      }
      await sleep(450);
      return await res.json();
    } catch (e) {
      last = String(e);
      await sleep(1000 * (i + 1));
    }
  }
  throw new Error(last);
};

const path = process.argv[2];
if (!path) {
  console.error('usage : partnerChain.ts export.json [sortie.json]');
  process.exit(2);
}
const d = JSON.parse(readFileSync(path, 'utf8'));
const deal: Deal = { ...DEFAULT_DEAL, ...d.deal };
deal.endMs = Math.min(deal.endMs, Date.now());
const links = d.links ?? [];
const wallets: { sol: string; ref: string }[] = (d.wallets ?? []).map((w: { sol: string; ref: string }) => ({ sol: w.sol, ref: addrKey(w.ref) }));
const devices: string[] = d.partnerDevices ?? [];
const reportedBps = new Map<string, number>((d.swaps ?? []).map((s: { tx: string; applied_bps: number }) => [s.tx, s.applied_bps]));

const partner = addrKey(deal.partner);
const partnerEvm = new Set([partner]);
const partnerSol = new Set(wallets.filter((w) => w.ref === partner).map((w) => w.sol));

// 1. Qui peut être filleul ? (règles de personnes : période, appareil, boucle) — sans encore regarder les échanges.
const first = statement(deal, links, [], devices);
const eligible = new Set(first.eligibleReferees);
console.log(`Période : ${new Date(deal.startMs).toISOString()} → ${new Date(deal.endMs).toISOString()}`);
console.log(`Filleuls possibles : ${eligible.size}`);
for (const r of first.refusedReferees) console.log(`  refusé  ${r.address} : ${r.reason}`);

// 2. Le partenaire n'a-t-il jamais financé un filleul ? (lu sur la chaîne)
const refSolWallets = wallets.filter((w) => eligible.has(w.ref));
const [sf, ef, esf] = await Promise.all([
  solanaFunding(rpc, SOLANA_RPC, partnerSol, refSolWallets),
  evmFunding(rpc, CHAINS, partnerEvm, eligible, deal.startMs, deal.endMs),
  etherscanFunding(relayGet, ES_CHAINS, partnerEvm, eligible, deal.startMs),
]);
const blocked = [...sf.blocked, ...ef.blocked, ...esf.blocked];
const stillEligible = new Set([...eligible].filter((a) => !blocked.some((b) => addrKey(b.address) === a)));
for (const b of blocked) console.log(`  écarté   ${b.address} : ${b.reason}`);

// 3. Ce qui est vraiment arrivé sur le portefeuille de commission, payé par ces filleuls.
const [sol, evm, es] = await Promise.all([
  solanaScan(rpc, SOLANA_RPC, FEE_SOLANA, refSolWallets.filter((w) => stillEligible.has(w.ref)), deal.startMs, deal.endMs),
  evmScan(rpc, CHAINS, FEE_EVM, stillEligible, deal.startMs, deal.endMs),
  etherscanScan(relayGet, ES_CHAINS, FEE_EVM, stillEligible, deal.startMs, deal.endMs),
]);
const received = [...sol.received, ...evm.received, ...es.received];
const manual = [...sol.manual, ...evm.manual, ...es.manual];

// 4. Le relevé, uniquement à partir de ces preuves.
const rows = received.map((r) => ({ tx: r.tx, address: r.referee, usd: 0, applied_bps: reportedBps.get(r.tx) ?? STANDARD_BPS, created_at: r.at }));
const proofs = Object.fromEntries(received.map((r) => [r.tx, r.cents]));
const micros = Object.fromEntries(received.map((r) => [r.tx, r.micros]));
const s = statement(deal, links, rows, devices, blocked, proofs, micros);

const day = (t: number) => new Date(t).toISOString().slice(0, 16).replace('T', ' ');
const byTx = new Map(received.map((r) => [r.tx, r]));
console.log(`\nCommissions reçues de ces filleuls (USDC / USDT) : ${received.length}`);
for (const c of s.counted) {
  const r = byTx.get(c.tx)!;
  console.log(`  ${day(c.at)}  ${r.chain}  ${c.tx}\n      commission reçue ${dollars(c.commissionCents)} (${r.detail}), part ${dollars(c.shareCents)}${reportedBps.has(c.tx) ? '' : '  [taux 0,50 % supposé : échange absent du relais]'}`);
}
if (s.excluded.length) console.log(`Écartés : ${s.excluded.length}`);
for (const e of s.excluded) console.log(`  ${e.tx} : ${e.reason}`);
if (manual.length) console.log(`\nÀ contrôler à la main (JAMAIS comptés) : ${manual.length}`);
for (const m of manual) console.log(`  ${m.chain}  ${m.tx} : ${m.reason}`);

// Garde-fous finaux : on ne verse jamais plus que la moitié de ce qui est arrivé, ni plus que le plafond.
const receivedCounted = s.counted.reduce((n, c) => n + c.commissionCents, 0);
const ceiling = Math.min(Math.floor((receivedCounted * deal.shareBps) / 10_000), deal.capCents);
if (s.payoutCents > ceiling || s.commissionCents !== receivedCounted) {
  console.error('INCOHÉRENCE : le montant à verser dépasse ce qui est arrivé. Ne rien payer.');
  process.exit(1);
}
const warnings = [...new Set([...s.warnings, ...sf.warnings, ...ef.warnings, ...esf.warnings, ...sol.warnings, ...evm.warnings, ...es.warnings])];
console.log(`\nCommission réellement reçue sur ces échanges : ${dollars(s.commissionCents)}`);
console.log(`À verser au partenaire : ${dollars(s.payoutCents)}${s.capReached ? ' (plafond atteint)' : ''}   [${(deal.shareBps / 100).toFixed(0)} % de ce qui est arrivé, plafond ${dollars(deal.capCents)}]`);
for (const w of warnings) console.log(`ATTENTION : ${w}`);
if (process.argv[3]) writeFileSync(process.argv[3], JSON.stringify({ deal, counted: s.counted, excluded: s.excluded, manual, warnings, commissionCents: s.commissionCents, payoutCents: s.payoutCents }, null, 2));
