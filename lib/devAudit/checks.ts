/**
 * VÉRIFICATIONS AUTOMATIQUES de l'audit de développement. Le code mesure,
 * l'IA ne fait qu'interpréter (même règle que l'analyse du portefeuille).
 *
 * Aucune donnée secrète : ni phrase, ni clé, ni PIN, ni adresse complète
 * (masquée). Le rapport texte passe en plus par le détecteur de secrets avant
 * de partir vers l'IA.
 */
import { listChains, type ChainConfig } from '../../src';
import { technicalLogger } from '../technicalLogger';
import { useSettings } from '../settingsStore';
import { useWallet, backupStaleNow } from '../walletStore';
import { usePortfolioStore } from '../portfolio';
import { usePendingTx } from '../pendingTx';
import { useWhitelist, loadWhitelist } from '../whitelistStore';
import { addressForChain } from '../accountAddress';
import { netEntries, type NetEntry } from './netWatch';
import { routeLog } from './routeLog';

export type Severity = 'high' | 'medium' | 'low' | 'ok';
export interface Finding { area: string; severity: Severity; title: string; detail: string }
export interface AuditReport { at: number; findings: Finding[]; text: string }

const mask = (s: string) => (s.length > 12 ? `${s.slice(0, 6)}…${s.slice(-4)}` : s);

/** Toutes les adresses du wallet (pour repérer les fuites dans le réseau). */
export function walletAddresses(): string[] {
  const out = new Set<string>();
  const chains = listChains({ includeTestnets: false });
  for (const a of useWallet.getState().accounts) {
    for (const v of [a.evmAddress, a.btcAddress, a.solAddress]) if (v) out.add(v);
    const ton = chains.find((c) => c.family === 'ton');
    if (ton) {
      const v = addressForChain(a, ton);
      if (v) out.add(v);
    }
  }
  return [...out];
}

const withTimeout = <T,>(p: Promise<T>, ms: number) => Promise.race([p, new Promise<never>((_, r) => setTimeout(() => r(new Error('timeout')), ms))]);

/** Un serveur RPC répond-il ? (EVM : numéro de bloc ; Solana : slot.) */
async function pingRpc(chain: ChainConfig, url: string): Promise<{ ok: boolean; ms: number; status: string }> {
  const started = Date.now();
  const body = chain.family === 'solana' ? { jsonrpc: '2.0', id: 1, method: 'getSlot', params: [] } : { jsonrpc: '2.0', id: 1, method: 'eth_blockNumber', params: [] };
  try {
    const res = await withTimeout(fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }), 7000);
    const json = (await res.json().catch(() => null)) as { result?: unknown; error?: { message?: string } } | null;
    const ok = res.ok && json?.result !== undefined;
    return { ok, ms: Date.now() - started, status: ok ? 'ok' : `${res.status}${json?.error?.message ? ` ${json.error.message.slice(0, 60)}` : ''}` };
  } catch (e) {
    return { ok: false, ms: Date.now() - started, status: e instanceof Error ? e.message.slice(0, 40) : 'erreur' };
  }
}

async function checkRpc(): Promise<Finding[]> {
  const chains = listChains({ includeTestnets: false }).filter((c) => c.family === 'evm' || c.family === 'solana');
  const out: Finding[] = [];
  const queue = [...chains];
  const run = async () => {
    for (let c = queue.shift(); c; c = queue.shift()) {
      const results = await Promise.all(c.rpcUrls.slice(0, 3).map(async (u) => ({ u, r: await pingRpc(c, u) })));
      const bad = results.filter((x) => !x.r.ok);
      const slow = results.filter((x) => x.r.ok && x.r.ms > 3000);
      const host = (u: string) => { try { return new URL(u).host; } catch { return u; } };
      if (bad.length === results.length) out.push({ area: 'Réseaux', severity: 'high', title: `${c.name} : aucun serveur RPC ne répond`, detail: bad.map((b) => `${host(b.u)} → ${b.r.status}`).join(' ; ') });
      else if (bad.length) out.push({ area: 'Réseaux', severity: 'low', title: `${c.name} : ${bad.length} serveur(s) de secours en échec`, detail: bad.map((b) => `${host(b.u)} → ${b.r.status}`).join(' ; ') });
      if (slow.length) out.push({ area: 'Réseaux', severity: 'low', title: `${c.name} : serveur lent`, detail: slow.map((s) => `${host(s.u)} ${s.r.ms} ms`).join(' ; ') });
    }
  };
  await Promise.all(Array.from({ length: 6 }, run));
  return out;
}

function checkPrices(): Finding[] {
  const hs = usePortfolioStore.getState().holdings;
  const out: Finding[] = [];
  const noPrice = hs.filter((h) => h.verified && !(h.price > 0));
  const noChange = hs.filter((h) => h.verified && h.price > 0 && h.change24h == null);
  if (noPrice.length) out.push({ area: 'Prix', severity: 'medium', title: `${noPrice.length} jeton(s) vérifié(s) sans prix`, detail: noPrice.map((h) => `${h.symbol} (${h.chainId})`).join(', ') });
  if (noChange.length) out.push({ area: 'Prix', severity: 'medium', title: `${noChange.length} jeton(s) sans variation 24 h (analyse du portefeuille incomplète)`, detail: noChange.map((h) => `${h.symbol} (${h.chainId}${h.contract ? ` ${mask(h.contract)}` : ''})`).join(', ') });
  return out;
}

async function checkSecurity(): Promise<Finding[]> {
  await loadWhitelist().catch(() => undefined);
  const s = useSettings.getState();
  const out: Finding[] = [];
  if (!s.backupVerified) out.push({ area: 'Sécurité', severity: 'high', title: 'Phrase de récupération non vérifiée', detail: 'Le rappel de sauvegarde doit rester visible sur l’accueil.' });
  if (backupStaleNow()) out.push({ area: 'Sécurité', severity: 'medium', title: 'Sauvegarde chiffrée obsolète', detail: `Dernière : ${s.encryptedBackupAt ?? 'aucune'} ; Drive : ${s.driveBackupAt ?? 'aucune'}` });
  if (!s.biometricEnabled) out.push({ area: 'Sécurité', severity: 'low', title: 'Biométrie désactivée', detail: '' });
  if (!s.autoLockMinutes || s.autoLockMinutes > 15) out.push({ area: 'Sécurité', severity: 'low', title: `Verrouillage automatique : ${s.autoLockMinutes || 'jamais'} min`, detail: '' });
  const wl = useWhitelist.getState();
  out.push({ area: 'Sécurité', severity: 'ok', title: `Liste blanche : ${wl.loaded ? (wl.wl.enabled ? 'activée' : 'désactivée') : 'non chargée'}`, detail: '' });
  return out;
}

function checkLogs(): Finding[] {
  const errs = technicalLogger.getRecentLogs(300).filter((l) => l.isError);
  const by = new Map<string, number>();
  for (const l of errs) by.set(`[${l.category}${l.chain ? ` ${l.chain}` : ''}] ${l.message.slice(0, 90)}`, (by.get(`[${l.category}${l.chain ? ` ${l.chain}` : ''}] ${l.message.slice(0, 90)}`) ?? 0) + 1);
  return [...by.entries()].sort((a, b) => b[1] - a[1]).slice(0, 12).map(([msg, n]) => ({ area: 'Journal', severity: n >= 5 ? 'medium' : 'low', title: `${n}× ${msg}`, detail: '' }));
}

function checkNetwork(entries: NetEntry[]): Finding[] {
  const out: Finding[] = [];
  const byHost = new Map<string, { n: number; err: number; slow: number; addr: number; codes: Map<string, number> }>();
  for (const e of entries) {
    const v = byHost.get(e.host) ?? { n: 0, err: 0, slow: 0, addr: 0, codes: new Map<string, number>() };
    v.n++;
    if (e.status === 'error' || (typeof e.status === 'number' && e.status >= 400)) {
      v.err++;
      const k = `${e.status} ${e.path.split('?')[0].slice(0, 40)}`;
      v.codes.set(k, (v.codes.get(k) ?? 0) + 1);
    }
    if (e.ms > 4000) v.slow++;
    if (e.carriesAddress) v.addr++;
    byHost.set(e.host, v);
  }
  for (const [host, v] of byHost) {
    if (v.addr && !/devnet|testnet|sepolia|holesky|amoy|fuji/i.test(host)) out.push({ area: 'Confidentialité', severity: 'medium', title: `${host} reçoit une adresse du wallet (${v.addr}/${v.n} requêtes)`, detail: 'Normal pour un serveur RPC, un explorateur ou le relais Kalyx ; anormal pour un service de prix, d’images ou d’analyse.' });
    if (v.err >= 3 || (v.err && /anthropic|openai|groq|googleapis|mistral|x\.ai|openrouter/.test(host))) out.push({ area: 'Réseau', severity: v.err / v.n > 0.5 ? 'medium' : 'low', title: `${host} : ${v.err}/${v.n} requêtes en échec`, detail: [...v.codes.entries()].map(([k, n]) => `${n}× ${k}`).join(' ; ') });
    if (v.slow >= 2) out.push({ area: 'Réseau', severity: 'low', title: `${host} : ${v.slow} requêtes de plus de 4 s`, detail: '' });
  }
  out.push({ area: 'Réseau', severity: 'ok', title: `${entries.length} requêtes observées vers ${byHost.size} hôtes`, detail: [...byHost.entries()].sort((a, b) => b[1].n - a[1].n).slice(0, 15).map(([h, v]) => `${h} (${v.n})`).join(', ') });
  return out;
}

function checkPending(): Finding[] {
  const old = usePendingTx.getState().items.filter((i) => i.status === 'pending' && Date.now() - i.at > 30 * 60_000);
  return old.length ? [{ area: 'Transactions', severity: 'medium', title: `${old.length} transaction(s) en attente depuis plus de 30 min`, detail: old.map((i) => `${i.kind} ${i.short} sur ${i.chainId}`).join(' ; ') }] : [];
}

const ORDER: Record<Severity, number> = { high: 0, medium: 1, low: 2, ok: 3 };

export async function runAudit(opts: { rpc: boolean }): Promise<AuditReport> {
  const findings = [
    ...(opts.rpc ? await checkRpc() : []),
    ...checkPrices(),
    ...(await checkSecurity()),
    ...checkLogs(),
    ...checkNetwork(netEntries()),
    ...checkPending(),
  ].sort((a, b) => ORDER[a.severity] - ORDER[b.severity]);
  const routes = routeLog().slice(-25).join(' → ');
  const text = [
    `AUDIT KALYX (version test), ${new Date().toISOString()}`,
    ...findings.map((f) => `[${f.severity.toUpperCase()}] ${f.area} — ${f.title}${f.detail ? ` : ${f.detail}` : ''}`),
    routes ? `Écrans visités récemment : ${routes}` : '',
  ].filter(Boolean).join('\n');
  return { at: Date.now(), findings, text };
}
