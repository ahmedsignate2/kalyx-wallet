/**
 * Outils « en direct » de l'assistant, demandés par balises (comme <DIAGNOSTIC/>), donc utilisables avec
 * TOUS les fournisseurs, y compris Anthropic et les modèles sans appel de fonction :
 *
 *   <MARCHE>btc, pepe</MARCHE>   cours, variations 24 h / 7 j / 30 j et capitalisation de n'importe quelle crypto
 *   <MARCHE>top</MARCHE>         les 10 plus grosses cryptos et les tendances du moment
 *   <FRAIS/>                     frais réseau d'un envoi simple, mesurés à l'instant sur les réseaux de l'utilisateur
 *   <RECHERCHE>texte</RECHERCHE> recherche web (Wikipédia + DuckDuckGo), sans adresse ni donnée du wallet
 *
 * Chaque outil passe par le budget (lib/aiToolBudget.ts) : 3 appels par réponse, 20 par heure, cache 30 s.
 * Ce module ne fait que mesurer et mettre en forme ; il ne signe ni n'envoie rien.
 */
import { getMarkets, getMarketsByIds, getPrices, getTrendingIds, searchCoins, type MarketCoin, type SearchCoin } from '../src/domain/prices/coingecko';
import { requestBillableCall, rememberResult, TOOL_TIMEOUT_MS } from './aiToolBudget';
import { relaySearch, searchWeb } from './webSearch';
import { RELAY_URL } from '../src/domain/net/relay';

export type LiveTool = 'market' | 'fees' | 'search';
export interface LiveRequest {
  tool: LiveTool;
  arg: string;
}

const TAGS: { tool: LiveTool; re: RegExp }[] = [
  { tool: 'market', re: /<MARCHE>([\s\S]{0,200}?)<\/MARCHE>/gi },
  { tool: 'fees', re: /<FRAIS\s*\/>()/gi },
  { tool: 'search', re: /<RECHERCHE>([\s\S]{0,200}?)<\/RECHERCHE>/gi },
];

/** Balises d'outils trouvées dans une réponse du modèle (3 au plus, sans doublon). */
export function parseLiveRequests(text: string): LiveRequest[] {
  const out: LiveRequest[] = [];
  for (const { tool, re } of TAGS) {
    for (const m of text.matchAll(re)) {
      const arg = (m[1] ?? '').trim().slice(0, 120);
      if (tool !== 'fees' && !arg) continue;
      if (!out.some((r) => r.tool === tool && r.arg.toLowerCase() === arg.toLowerCase())) out.push({ tool, arg });
    }
  }
  return out.slice(0, 3);
}

/** Retire toutes les balises d'outils d'un texte (y compris une balise ouverte et jamais fermée). */
export function stripLiveTags(text: string): string {
  return text
    .replace(/<MARCHE>[\s\S]*?<\/MARCHE>/gi, '')
    .replace(/<RECHERCHE>[\s\S]*?<\/RECHERCHE>/gi, '')
    .replace(/<FRAIS\s*\/>/gi, '')
    .replace(/<\/?(MARCHE|RECHERCHE)>/gi, '');
}

const pct = (v: number | undefined) => (v == null || !Number.isFinite(v) ? 'n.c.' : `${v >= 0 ? '+' : ''}${v.toFixed(2)} %`);
export function fmtAmount(v: number): string {
  if (!Number.isFinite(v)) return 'n.c.';
  if (v >= 1000) return Math.round(v).toLocaleString('fr-FR').replace(/ | /g, ' ');
  if (v >= 1) return v.toFixed(2);
  return v.toPrecision(3);
}
const big = (v?: number) => (v == null ? '' : v >= 1e9 ? `${(v / 1e9).toFixed(1)} Md` : v >= 1e6 ? `${(v / 1e6).toFixed(1)} M` : fmtAmount(v));

export function coinLine(c: MarketCoin, cur: string): string {
  const ch = c.changes ?? {};
  return `${c.symbol.toUpperCase()} (${c.name}) : ${fmtAmount(c.price)} ${cur}, 24 h ${pct(ch.h24 ?? c.change24h)}, 7 j ${pct(ch.d7)}, 30 j ${pct(ch.d30)}${c.marketCap ? `, capitalisation ${big(c.marketCap)} ${cur}` : ''}`;
}

/** Meilleure correspondance d'une recherche CoinGecko : symbole exact le mieux classé, sinon le premier résultat. */
export function bestCoin(term: string, found: SearchCoin[]): SearchCoin | null {
  const t = term.trim().toUpperCase();
  const exact = found.filter((c) => c.symbol === t || c.name.toUpperCase() === t || c.id.toUpperCase() === t);
  const pool = exact.length ? exact : found;
  return [...pool].sort((a, b) => (a.rank ?? 1e9) - (b.rank ?? 1e9))[0] ?? null;
}

async function market(arg: string, vs: string): Promise<string> {
  const cur = vs.toUpperCase();
  if (/^(top|march[ée]|global|tout|all)$/i.test(arg)) {
    const [top, trending] = await Promise.all([getMarkets(vs, 10), getTrendingIds().catch(() => [] as string[])]);
    const lines = top.map((c) => `- ${coinLine(c, cur)}`);
    return `MARCHÉ (CoinGecko, à l'instant) — 10 plus grosses cryptos :\n${lines.join('\n')}${trending.length ? `\nTendances CoinGecko du moment : ${trending.slice(0, 7).join(', ')}` : ''}`;
  }
  const terms = arg.split(/[,;]+/).map((s) => s.trim()).filter(Boolean).slice(0, 5);
  const ids: string[] = [];
  const missing: string[] = [];
  for (const term of terms) {
    const hit = bestCoin(term, await searchCoins(term).catch(() => []));
    if (hit) ids.push(hit.id);
    else missing.push(term);
  }
  const coins = ids.length ? await getMarketsByIds(vs, ids) : [];
  const lines = coins.map((c) => `- ${coinLine(c, cur)}`);
  return `MARCHÉ (CoinGecko, à l'instant) :\n${lines.join('\n') || '- aucun cours trouvé'}${missing.length ? `\nIntrouvable sur CoinGecko : ${missing.join(', ')}` : ''}`;
}

export interface FeeChain {
  name: string;
  family: string;
  nativeSymbol: string;
  nativeDecimals: number;
  coingeckoId?: string;
  /** Frais d'un envoi simple, en unité brute du natif ; null = non mesuré. */
  measure: () => Promise<bigint | null>;
}

async function fees(chains: FeeChain[], vs: string): Promise<string> {
  const cur = vs.toUpperCase();
  const ids = [...new Set(chains.map((c) => c.coingeckoId).filter((x): x is string => !!x))];
  const [prices, raws] = await Promise.all([
    getPrices(ids, vs).catch(() => ({} as Record<string, { price: number }>)),
    Promise.all(chains.map((c) => c.measure().catch(() => null))),
  ]);
  const lines = chains.map((c, i) => {
    const raw = raws[i];
    if (raw == null) return `- ${c.name} : non mesuré (réseau injoignable)`;
    const amount = Number(raw) / 10 ** c.nativeDecimals;
    const price = c.coingeckoId ? prices[c.coingeckoId]?.price : undefined;
    return `- ${c.name} : ${amount.toPrecision(3)} ${c.nativeSymbol}${price ? ` ≈ ${fmtAmount(amount * price)} ${cur}` : ''}`;
  });
  return `FRAIS RÉSEAU d'un envoi simple, mesurés à l'instant (un swap ou un contrat coûte plus ; le montant exact s'affiche avant validation) :\n${lines.join('\n')}`;
}

export interface SearchCtx {
  lang: string;
  /** Le fournisseur d'IA a sa propre recherche web (Anthropic, OpenRouter). */
  providerSearch: boolean;
  /** Appelé quand la recherche Kalyx est épuisée et que celle du fournisseur doit prendre le relais. */
  useProviderSearch?: () => void;
  device?: () => Promise<string | null>;
}

/**
 * Recherche web, dans cet ordre : Tavily par le relais (cache partagé, limites du jour) → recherche du
 * fournisseur d'IA s'il en a une → DuckDuckGo + Wikipédia.
 */
async function search(arg: string, ctx: SearchCtx): Promise<string> {
  const device = ctx.device ? await ctx.device().catch(() => null) : null;
  const viaRelay = await relaySearch(arg, ctx.lang, RELAY_URL, device);
  if (viaRelay.kind === 'ok' && viaRelay.results.length) {
    return `RECHERCHE WEB « ${arg} » (Tavily${viaRelay.cached ? ', déjà cherché récemment' : ''} ; cite la source quand tu t'en sers, avec sa date si elle est donnée) :\n${viaRelay.answer ? `Résumé : ${viaRelay.answer.slice(0, 600)}\n` : ''}${viaRelay.results.slice(0, 6).map((r) => `- ${r.title}${r.published ? ` (${r.published.slice(0, 16)})` : ''} : ${r.snippet.slice(0, 400)} (${r.url})`).join('\n')}`;
  }
  if (ctx.providerSearch && ctx.useProviderSearch) {
    ctx.useProviderSearch();
    return `RECHERCHE « ${arg} » : la recherche Kalyx est épuisée pour aujourd'hui. Ta propre recherche web est activée pour cette réponse : utilise-la.`;
  }
  const results = await searchWeb(arg, ctx.lang);
  if (!results.length) return `RECHERCHE « ${arg} » : aucun résultat. Dis-le, n'invente rien.`;
  return `RECHERCHE « ${arg} » (Wikipédia / DuckDuckGo ; cite la source quand tu t'en sers) :\n${results.slice(0, 6).map((r) => `- ${r.title} : ${r.snippet.slice(0, 300)} (${r.url})`).join('\n')}`;
}

function withTimeout<T>(p: Promise<T>): Promise<T> {
  return Promise.race([p, new Promise<T>((_, rej) => setTimeout(() => rej(new Error('délai dépassé')), TOOL_TIMEOUT_MS))]);
}

/** Exécute les outils demandés, sous budget ; rend un bloc de texte par outil, jamais d'exception. */
export async function runLiveTools(reqs: LiveRequest[], ctx: { vs: string; lang: string; feeChains: () => FeeChain[]; search?: Omit<SearchCtx, 'lang'> }): Promise<string[]> {
  return Promise.all(reqs.map(async (r) => {
    const key = `live:${r.tool}:${r.arg.toLowerCase()}`;
    const verdict = requestBillableCall(key);
    if (verdict.cached != null) return String(verdict.cached);
    if (!verdict.allowed) return `${r.tool} : ${verdict.reason ?? 'limite atteinte'}`;
    try {
      const text = await withTimeout(r.tool === 'market' ? market(r.arg, ctx.vs) : r.tool === 'fees' ? fees(ctx.feeChains(), ctx.vs) : search(r.arg, { providerSearch: false, ...ctx.search, lang: ctx.lang }));
      rememberResult(key, text);
      return text;
    } catch (e) {
      return `${r.tool === 'market' ? 'MARCHÉ' : r.tool === 'fees' ? 'FRAIS' : 'RECHERCHE'} : échec (${e instanceof Error ? e.message : 'inconnu'}). Dis-le, n'invente rien.`;
    }
  }));
}

/** Consigne des outils pour le modèle. */
export function liveToolsGuide(webAllowed: boolean): string {
  return [
    'OUTILS EN DIRECT (même règle : réponds UNIQUEMENT par la balise, l\'app charge puis te repose la question) :',
    '- <MARCHE>btc, pepe</MARCHE> : cours, variations 24 h / 7 j / 30 j et capitalisation de N\'IMPORTE QUELLE crypto (5 au plus, par symbole ou nom). <MARCHE>top</MARCHE> : les 10 plus grosses et les tendances. À utiliser pour toute question sur un actif non détenu ou sur « le marché ».',
    '- <FRAIS/> : frais réseau d\'un envoi simple, mesurés à l\'instant sur les réseaux de l\'utilisateur. Pour « combien coûte un envoi », « les frais sont-ils élevés ».',
    webAllowed
      ? '- <RECHERCHE>mots-clés</RECHERCHE> : vraie recherche web (actualité, « pourquoi ça baisse », protocoles, projets, définitions). 2 à 4 mots-clés, sans date ni formule de question (ex. « bitcoin baisse », pas « pourquoi le bitcoin baisse en décembre 2026 ») : une recherche déjà faite est alors réutilisée sans rien coûter. Si elle ne trouve rien, dis-le, sans inventer de cause. Jamais d\'adresse ni de montant de l\'utilisateur dans la requête.'
      : '- Recherche web : DÉSACTIVÉE par l\'utilisateur (Réglages IA → Outils). Si elle serait utile, dis-lui qu\'il peut l\'activer.',
    'Tu peux combiner plusieurs balises dans la même réponse (3 au plus).',
  ].join('\n');
}
