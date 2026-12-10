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
export const NEWS_TTL_S = 2 * 3600;
export const GENERAL_TTL_S = 24 * 3600;
export const MAX_QUERY_CHARS = 200;

export const SEARCH_SCHEMA = [
  `CREATE TABLE IF NOT EXISTS search_cache (key TEXT PRIMARY KEY, body TEXT NOT NULL, expires INTEGER NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS search_usage (day TEXT NOT NULL, who TEXT NOT NULL, n INTEGER NOT NULL, PRIMARY KEY (day, who))`,
];
/** Colonne des mots normalisés, pour retrouver une recherche PROCHE déjà payée. */
export const SEARCH_MIGRATIONS = [`ALTER TABLE search_cache ADD COLUMN words TEXT`, `ALTER TABLE search_cache ADD COLUMN news INTEGER`];
/** Part de mots communs (Jaccard) au-delà de laquelle deux recherches sont « la même ». */
export const SIMILAR_MIN = 0.6;

const STOP = new Set([
  'le', 'la', 'les', 'un', 'une', 'des', 'du', 'de', 'd', 'l', 'et', 'ou', 'a', 'au', 'aux', 'en', 'est', 'ce', 'que', 'qui', 'quoi',
  'qu', 'est-ce', 'c', 's', 'n', 'y', 'ca', 'cest', 'sur', 'par', 'pour', 'avec', 'dans', 'son', 'sa', 'ses', 'mon', 'ma', 'mes',
  'the', 'an', 'of', 'and', 'or', 'is', 'are', 'to', 'in', 'on', 'for', 'what', 'about', 'stp', 'svp', 'moi', 'me', 'tu', 'il',
  // Formulations qui ne changent pas le sujet : la cause, le moment, l'insistance.
  'pourquoi', 'why', 'cause', 'causes', 'raison', 'raisons', 'reason', 'reasons', 'explication', 'explain', 'comment', 'how',
  'aujourd', 'hui', 'aujourdhui', 'today', 'maintenant', 'now', 'actuellement', 'currently', 'recent', 'recemment', 'latest', 'dernier', 'derniere', 'derniers',
  'news', 'actu', 'actualite', 'actualites', 'info', 'infos', 'cette', 'semaine', 'week', 'mois', 'month', 'jour', 'day', 'ce',
  'janvier', 'fevrier', 'mars', 'avril', 'mai', 'juin', 'juillet', 'aout', 'septembre', 'octobre', 'novembre', 'decembre',
  'january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december',
  'crypto', 'cryptos', 'cryptomonnaie', 'cryptocurrency', 'marche', 'market',
]);

/** Synonymes ramenés à un seul mot : « BTC chute » et « bitcoin baisse » sont la même recherche. */
const CANON: Record<string, string> = {
  btc: 'bitcoin', xbt: 'bitcoin', eth: 'ethereum', ether: 'ethereum', sol: 'solana', bnb: 'binance', ton: 'toncoin', xrp: 'ripple', doge: 'dogecoin',
  chute: 'baisse', chutes: 'baisse', recul: 'baisse', crash: 'baisse', dump: 'baisse', drop: 'baisse', fall: 'baisse', falling: 'baisse', down: 'baisse', decline: 'baisse', descend: 'baisse', plonge: 'baisse', baisses: 'baisse', bear: 'baisse',
  hausse: 'hausse', monte: 'hausse', pump: 'hausse', rally: 'hausse', rise: 'hausse', rising: 'hausse', up: 'hausse', surge: 'hausse', bull: 'hausse', grimpe: 'hausse',
  prix: 'cours', price: 'cours', valeur: 'cours', value: 'cours',
  quantique: 'quantum', quantiques: 'quantum',
};

/** Mots normalisés : minuscules, sans accents ni ponctuation, synonymes ramenés, mots vides et années retirés, pluriel simple. */
export function queryWords(q: string): string[] {
  const words = q
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9$€%.\s-]/g, ' ')
    .split(/[\s-]+/)
    .map((w) => w.replace(/^[.]+|[.]+$/g, ''))
    .filter((w) => w && !STOP.has(w) && !/^(19|20)\d\d$/.test(w))
    .map((w) => CANON[w] ?? (w.length > 4 && w.endsWith('s') && !w.endsWith('ss') ? (CANON[w.slice(0, -1)] ?? w.slice(0, -1)) : w));
  return [...new Set(words)].sort();
}

/** Clé de cache exacte. */
export function normalizeQuery(q: string): string {
  return queryWords(q).join(' ').slice(0, MAX_QUERY_CHARS);
}

/** Part de mots communs entre deux recherches (0 à 1). */
export function similarity(a: string[], b: string[]): number {
  if (!a.length || !b.length) return 0;
  const sb = new Set(b);
  const common = a.filter((w) => sb.has(w)).length;
  return common / (a.length + b.length - common);
}

/** Recherche déjà payée la plus proche, si elle l'est assez (même sujet d'actualité ou non). */
export function closestCached<T extends { words: string | null; news: number | null }>(words: string[], news: boolean, rows: T[]): T | null {
  let best: T | null = null;
  let score = 0;
  for (const r of rows) {
    if (!r.words || (r.news ?? 0) !== (news ? 1 : 0)) continue;
    const sc = similarity(words, r.words.split(' '));
    if (sc > score) [best, score] = [r, sc];
  }
  return score >= SIMILAR_MIN ? best : null;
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
