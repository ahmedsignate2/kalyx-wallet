/**
 * Recherche web de l'assistant, sans clé : Wikipédia (langue de l'utilisateur, puis anglais) et les réponses
 * instantanées de DuckDuckGo. Les cours ne passent plus par ici : l'outil <MARCHE> (lib/aiLiveTools.ts) les lit
 * sur CoinGecko pour n'importe quelle crypto. Rien n'est journalisé : la requête peut être personnelle.
 */
export interface WebSearchResult {
  title: string;
  snippet: string;
  url: string;
}

interface DuckDuckGoResponse {
  AbstractText?: string;
  AbstractURL?: string;
  Heading?: string;
  RelatedTopics?: unknown[];
}

const WIKI_LANGS = new Set(['fr', 'en', 'es', 'de', 'it', 'pt', 'nl', 'pl', 'ru', 'tr', 'ar', 'ja', 'zh', 'ko', 'hi', 'id', 'vi', 'uk']);

function flattenTopics(topics: unknown[], output: WebSearchResult[]): void {
  for (const topic of topics) {
    if (!topic || typeof topic !== 'object') continue;
    const item = topic as { FirstURL?: unknown; Text?: unknown; Topics?: unknown };
    if (Array.isArray(item.Topics)) flattenTopics(item.Topics, output);
    else if (typeof item.FirstURL === 'string' && typeof item.Text === 'string') {
      output.push({ title: item.Text.split(' - ')[0] || item.Text, snippet: item.Text, url: item.FirstURL });
    }
  }
}

/** Retire le balisage HTML des extraits Wikipédia (`<span class="searchmatch">`). */
export function stripHtml(s: string): string {
  return s.replace(/<[^>]*>/g, '').replace(/&quot;/g, '"').replace(/&amp;/g, '&').replace(/&#0?39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/\s+/g, ' ').trim();
}

export function parseWikipedia(json: unknown, lang: string): WebSearchResult[] {
  const list = (json as { query?: { search?: { title?: string; snippet?: string }[] } } | null)?.query?.search;
  if (!Array.isArray(list)) return [];
  return list
    .filter((r) => typeof r?.title === 'string')
    .map((r) => ({
      title: r.title!,
      snippet: stripHtml(r.snippet ?? ''),
      url: `https://${lang}.wikipedia.org/wiki/${encodeURIComponent(r.title!.replace(/ /g, '_'))}`,
    }));
}

async function wikipedia(query: string, lang: string): Promise<WebSearchResult[]> {
  const res = await fetch(`https://${lang}.wikipedia.org/w/api.php?action=query&list=search&srsearch=${encodeURIComponent(query)}&srlimit=4&format=json&origin=*`, {
    // Règle Wikimedia : un client identifié (sinon limité très vite).
    headers: { 'Api-User-Agent': 'KalyxWallet/1.0 (https://kalyxwallet.com)' },
  });
  if (!res.ok) return [];
  return parseWikipedia(await res.json().catch(() => null), lang);
}

async function duckduckgo(query: string): Promise<WebSearchResult[]> {
  const res = await fetch(`https://api.duckduckgo.com/?q=${encodeURIComponent(query)}&format=json&no_html=1&skip_disambig=1`);
  if (!res.ok) return [];
  const data = (await res.json().catch(() => null)) as DuckDuckGoResponse | null;
  if (!data) return [];
  const out: WebSearchResult[] = [];
  if (data.AbstractText && data.AbstractURL) out.push({ title: data.Heading || query, snippet: data.AbstractText, url: data.AbstractURL });
  flattenTopics(data.RelatedTopics ?? [], out);
  return out.slice(0, 4);
}

export type RelaySearch =
  | { kind: 'ok'; answer?: string; results: (WebSearchResult & { published?: string })[]; cached: boolean }
  | { kind: 'limited'; reason: string };

/**
 * Recherche Tavily par le relais Kalyx (cache partagé, limites par appareil et par jour).
 * `limited` : limite du jour, quota épuisé ou relais absent — l'appelant passe à la recherche suivante.
 */
export async function relaySearch(query: string, lang: string, relayUrl: string, device: string | null): Promise<RelaySearch> {
  if (!relayUrl) return { kind: 'limited', reason: 'no_relay' };
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 10_000);
  try {
    const res = await fetch(`${relayUrl}/search`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...(device ? { 'x-kalyx-device': device } : {}) },
      body: JSON.stringify({ q: query.slice(0, 200), lang }),
      signal: ctrl.signal,
    });
    const j = (await res.json().catch(() => null)) as { reason?: string; answer?: string; cached?: boolean; results?: { title?: string; url?: string; content?: string; published?: string }[] } | null;
    if (!res.ok || !j || !Array.isArray(j.results)) return { kind: 'limited', reason: j?.reason ?? `http_${res.status}` };
    const results = j.results
      .filter((r) => typeof r.url === 'string' && typeof r.title === 'string')
      .map((r) => ({ title: r.title!, url: r.url!, snippet: r.content ?? '', ...(r.published ? { published: r.published } : {}) }));
    return { kind: 'ok', ...(j.answer ? { answer: j.answer } : {}), results, cached: j.cached === true };
  } catch {
    return { kind: 'limited', reason: 'unreachable' };
  } finally {
    clearTimeout(timer);
  }
}

/** Recherche sans clé ; un service en panne n'empêche pas les autres de répondre. */
export async function searchWeb(query: string, lang = 'fr'): Promise<WebSearchResult[]> {
  const q = query.trim().slice(0, 200);
  if (!q) throw new Error('Requête de recherche vide.');
  const l = WIKI_LANGS.has(lang) ? lang : 'en';
  const settled = await Promise.allSettled([duckduckgo(q), wikipedia(q, l), l === 'en' ? Promise.resolve([]) : wikipedia(q, 'en')]);
  const seen = new Set<string>();
  const out: WebSearchResult[] = [];
  for (const s of settled) {
    if (s.status !== 'fulfilled') continue;
    for (const r of s.value) {
      if (seen.has(r.url)) continue;
      seen.add(r.url);
      out.push(r);
    }
  }
  if (!out.length && settled.every((s) => s.status === 'rejected')) throw new Error('Recherche indisponible (hors ligne ?).');
  return out.slice(0, 8);
}
