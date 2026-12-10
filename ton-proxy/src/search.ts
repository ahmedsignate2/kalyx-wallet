/**
 * Recherche web de l'assistant (route POST /search) — Tavily, avec cache et limites.
 *
 * Ordre : cache (rien n'est compté) → limite de l'appareil → limite globale du jour → quota Tavily → Tavily.
 * Une même question (mêmes mots, dans n'importe quel ordre, accents et ponctuation ignorés) ne coûte qu'UNE
 * recherche tant que le cache est valide : 30 min pour l'actualité, 24 h pour le reste.
 * Quand une limite est atteinte, le relais répond 429 avec `reason` : l'app passe alors à la recherche du
 * fournisseur d'IA, sinon à DuckDuckGo + Wikipédia.
 */
export const TAVILY_SEARCH_URL = 'https://api.tavily.com/search';
/** Recherches par appareil et par jour (UTC). */
export const SEARCH_PER_DEVICE_PER_DAY = 15;
/** Recherches Tavily par jour pour tout Kalyx (≈ 900 / mois, sous l'offre gratuite de 1 000). Réglable : SEARCH_DAILY_MAX. */
export const SEARCH_GLOBAL_PER_DAY = 30;
export const NEWS_TTL_S = 30 * 60;
export const GENERAL_TTL_S = 24 * 3600;
export const MAX_QUERY_CHARS = 200;

export const SEARCH_SCHEMA = [
  `CREATE TABLE IF NOT EXISTS search_cache (key TEXT PRIMARY KEY, body TEXT NOT NULL, expires INTEGER NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS search_usage (day TEXT NOT NULL, who TEXT NOT NULL, n INTEGER NOT NULL, PRIMARY KEY (day, who))`,
];

const STOP = new Set([
  'le', 'la', 'les', 'un', 'une', 'des', 'du', 'de', 'd', 'l', 'et', 'ou', 'a', 'au', 'aux', 'en', 'est', 'ce', 'que', 'qui', 'quoi',
  'qu', 'est-ce', 'c', 's', 'n', 'y', 'ca', 'cest',
  'the', 'a', 'an', 'of', 'and', 'or', 'is', 'are', 'to', 'in', 'on', 'for', 'what', 'about', 'stp', 'svp', 'moi', 'me', 'tu', 'il',
]);

/** Clé de cache : minuscules, sans accents ni ponctuation, mots vides retirés, mots triés et dédoublonnés. */
export function normalizeQuery(q: string): string {
  const words = q
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9$€%.\s-]/g, ' ')
    .split(/\s+/)
    .map((w) => w.replace(/^[.-]+|[.-]+$/g, ''))
    .filter((w) => w && !STOP.has(w));
  return [...new Set(words)].sort().join(' ').slice(0, MAX_QUERY_CHARS);
}

const NEWS = /\b(actu|actualite|news|aujourd|today|hier|yesterday|semaine|week|pourquoi|why|baisse|chute|crash|hausse|pump|dump|monte|descend|annonce|announce|hack|etf|sec|regul|latest|dernier|recent|maintenant|now|prix|price|cours)\w*/i;
export function isNewsQuery(q: string): boolean {
  return NEWS.test(q.normalize('NFKD').replace(/[̀-ͯ]/g, ''));
}

export interface SearchRequest {
  q: string;
  lang: string;
}
export function parseSearchRequest(body: unknown): SearchRequest | null {
  const b = body as { q?: unknown; lang?: unknown } | null;
  if (!b || typeof b.q !== 'string') return null;
  const q = b.q.replace(/\s+/g, ' ').trim().slice(0, MAX_QUERY_CHARS);
  if (q.length < 2 || !normalizeQuery(q)) return null;
  const lang = typeof b.lang === 'string' && /^[a-z]{2}$/.test(b.lang) ? b.lang : 'en';
  return { q, lang };
}

export function tavilyBody(r: SearchRequest): Record<string, unknown> {
  const news = isNewsQuery(r.q);
  return { query: r.q, search_depth: 'basic', max_results: 6, include_answer: true, ...(news ? { topic: 'news', time_range: 'week' } : { topic: 'general' }) };
}

export interface SearchResult {
  title: string;
  url: string;
  content: string;
  published?: string;
}
export interface SearchReply {
  answer?: string;
  results: SearchResult[];
}

/** Garde le strict nécessaire de la réponse Tavily (titres, liens, extraits bornés). */
export function trimTavily(json: unknown): SearchReply | null {
  const j = json as { answer?: unknown; results?: { title?: unknown; url?: unknown; content?: unknown; published_date?: unknown }[] } | null;
  if (!j || !Array.isArray(j.results)) return null;
  const results = j.results
    .filter((r) => typeof r?.url === 'string' && /^https?:\/\//.test(r.url as string) && typeof r.title === 'string')
    .slice(0, 6)
    .map((r) => ({
      title: String(r.title).slice(0, 200),
      url: String(r.url).slice(0, 500),
      content: typeof r.content === 'string' ? r.content.slice(0, 600) : '',
      ...(typeof r.published_date === 'string' ? { published: r.published_date.slice(0, 40) } : {}),
    }));
  return { ...(typeof j.answer === 'string' && j.answer ? { answer: j.answer.slice(0, 800) } : {}), results };
}

export type LimitReason = 'device_limit' | 'daily_limit' | 'quota';
/** Verdict des limites, avant d'appeler Tavily. */
export function limitVerdict(deviceCount: number, globalCount: number, globalMax: number, quota: boolean): LimitReason | null {
  if (quota) return 'quota';
  if (deviceCount >= SEARCH_PER_DEVICE_PER_DAY) return 'device_limit';
  if (globalCount >= globalMax) return 'daily_limit';
  return null;
}

/** Réponse de Tavily qui veut dire « plus de quota » (432 plan, 433 paiement à l'usage, 429 débit). */
export function quotaSeconds(status: number, retryAfter: string | null): number {
  if (status === 432 || status === 433) return 6 * 3600;
  if (status === 429) return Math.min(3600, Math.max(30, Number(retryAfter) || 60));
  if (status === 401 || status === 403) return 3600;
  return 0;
}

export const dayOf = (ms: number) => new Date(ms).toISOString().slice(0, 10);
