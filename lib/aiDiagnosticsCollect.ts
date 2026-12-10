/**
 * Mesure, sur le téléphone, ce que l'assistant reçoit comme diagnostic (lib/aiDiagnostics.ts).
 * Rapide et sans effet : lecture de l'autorisation (jamais de demande), un appel /health au relais (3 s au plus),
 * la mémoire de santé des RPC et le dernier diagnostic des soldes. Tout échec donne « non mesuré », jamais une erreur.
 */
import { getAdapter } from '../src';
import { rpcHealthSnapshot } from '../src/domain/chains/net';
import { RELAY_URL, relayPaused, type RelayService } from '../src/domain/net/relay';
import { useSettings } from './settingsStore';
import { usePortfolioStore } from './portfolio';
import { usePortfolioDiag } from './portfolio/diagnostics';
import { healthKeyOf } from './rpcOverridesStore';
import { probePushToken } from './notifications';
import type { Diagnostics, PermissionState } from './aiDiagnostics';

const SERVICES: RelayService[] = ['alchemy', 'helius', 'coingecko', 'lifi', 'relaylink', 'etherscan', 'heliusapi', 'nft'];
const within = <T,>(p: Promise<T>, ms: number, fallback: T): Promise<T> => Promise.race([p.catch(() => fallback), new Promise<T>((r) => setTimeout(() => r(fallback), ms))]);
const noKey = (s: string) => s.replace(/\/v2\/[A-Za-z0-9_-]{16,}/g, '/v2/•••').replace(/api-key=[A-Za-z0-9_-]+/g, 'api-key=•••').slice(0, 120);

async function permission(): Promise<PermissionState> {
  try {
    const m = require('expo-notifications') as { getPermissionsAsync: () => Promise<{ status: string }> };
    return (await m.getPermissionsAsync()).status === 'granted' ? 'granted' : 'denied';
  } catch {
    return 'unavailable';
  }
}

async function relay(): Promise<Diagnostics['relay']> {
  const pausedServices = SERVICES.filter((s) => relayPaused(s));
  if (!RELAY_URL) return { configured: false, reachable: null, ms: null, pausedServices };
  const t0 = Date.now();
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 3000);
  try {
    const res = await fetch(`${RELAY_URL}/health`, { signal: ctrl.signal });
    return { configured: true, reachable: res.ok, ms: Date.now() - t0, ...(res.ok ? {} : { error: `HTTP ${res.status}` }), pausedServices };
  } catch (e) {
    return { configured: true, reachable: false, ms: null, error: ctrl.signal.aborted ? 'pas de réponse en 3 s' : noKey(String((e as Error)?.message ?? e)), pausedServices };
  } finally {
    clearTimeout(timer);
  }
}

function rpc(activeChain: string): Diagnostics['rpc'] {
  let held: string[] = [];
  try {
    held = usePortfolioStore.getState().holdings.filter((h) => h.raw > 0n).map((h) => h.chainId);
  } catch {
    /* pas de soldes chargés */
  }
  const out: Diagnostics['rpc'] = [];
  for (const id of [...new Set([activeChain, ...held])].slice(0, 10)) {
    try {
      const c = getAdapter(id as never)?.config;
      const key = c ? healthKeyOf(c) : null;
      if (!c || !key || !c.rpcUrls?.length) continue;
      const snap = rpcHealthSnapshot(key, c.rpcUrls.length);
      out.push({ network: c.name, total: snap.length, failed: snap.filter((s) => s.state === 'failed').length, good: snap.some((s) => s.state === 'good'), pinned: snap.some((s) => s.pinned) });
    } catch {
      /* réseau inconnu : ignoré */
    }
  }
  return out;
}

function balances(): Diagnostics['balances'] {
  const d = usePortfolioDiag.getState().last;
  if (!d) return null;
  const tokenErrors = [
    ...Object.entries(d.erc20).filter(([, v]) => typeof v === 'string').map(([c, v]) => `${c} : ${noKey(String(v))}`),
    ...(typeof d.spl === 'string' ? [`Solana (SPL) : ${noKey(d.spl)}`] : []),
    ...Object.entries(d.jettons ?? {}).filter(([, v]) => typeof v === 'string').map(([c, v]) => `${c} (jettons) : ${noKey(String(v))}`),
  ];
  return { at: d.at, ...(d.error ? { error: noKey(d.error) } : {}), nativesFailed: d.nativesFailed, tokenErrors, prices: { asked: d.prices.asked, got: d.prices.got } };
}

export async function collectDiagnostics(activeChain: string): Promise<Diagnostics> {
  const st = useSettings.getState();
  const [perm, rel] = await Promise.all([permission(), relay()]);
  // Le jeton n'est demandé que si l'autorisation est déjà accordée : jamais de fenêtre d'autorisation surprise.
  const probe = perm === 'granted' ? await within(probePushToken(), 4000, { ok: false as const, cause: 'network' as const }) : null;
  const token = probe ? probe.ok : null;
  const why = probe && !probe.ok ? { tokenCause: probe.cause, ...(probe.detail ? { tokenDetail: noKey(probe.detail) } : {}) } : {};
  return { at: Date.now(), notif: { permission: perm, notifTx: st.notifTx, notifPrice: st.notifPrice, token, ...why }, relay: rel, rpc: rpc(activeChain), balances: balances() };
}
