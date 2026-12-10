/**
 * Proxy TonAPI pour Kalyx (Cloudflare Worker).
 *
 * Décision du 26/09 : en production, TON passe par TonAPI, et la clé reste ICI,
 * côté serveur — jamais dans un `EXPO_PUBLIC_` que tous les utilisateurs
 * partageraient (et qui plafonnerait tout le monde au quota d'une seule clé).
 *
 *   GET/POST https://<worker>/<mainnet|testnet>/v2/…   → TonAPI, filtré
 *   GET      https://<worker>/health                    → « ok »
 *
 * Aucune donnée n'est journalisée : ni adresse, ni message, ni IP.
 */
import { BROADCAST_FALLBACK, MAX_BODY_BYTES, resolve, sanitizeBody, UPSTREAM } from './routes';
import { balancesBatch, CHAIN_ID_PROBE, chainIdMatches, extensionAllowed, nftUpstream, parsePriceRequest, parsePrices, pricesUpstream, resolveNft, solanaFallbackUrl, joinTokens, metadataBatch, nonZeroContracts, parseErc20Request, quotaPause, resolveRpc, sanitizeRpc, upstreamUrl, type Provider, type RelayToken } from './rpc';
import { etherscanError, resolveApi, sanitizeJsonBody, type ApiKeys, type ApiRoute } from './apis';
import { euRules, formBody, isSessionId, keyMode, pairsFor, pickQuote, stripeCode, stripeQuoteQuery, sessionForm, stripeError, STRIPE_API, trimSession } from './stripe';
import { lifiContractFor } from '../../src/domain/swap/lifiContracts.ts';
import { ACTIVE_USD, addrKey, DAY, codeFor, isAddress, isCode, isDeviceId, maskAddress, MAX_NEW_REFEREES_PER_DAY, JUPITER_PROGRAM, MIGRATIONS, parseSwapReport, rateFor, savedOn, SCHEMA, type RefFacts } from './referral';
import { ALCHEMY_SLUGS } from './rpc';
import { ACTIVE_EVERY_MS, ACTIVE_WINDOW_MS, btcTxsUrls, chunk, countEvmReceived, IDLE_EVERY_MS, parseBtcReceived, deadTokens, EXPO_PUSH_URL, evmHeadBody, evmTransfersBody, lookbackBlocks, MIGRATIONS as PUSH_MIGRATIONS, parseHex, parseRegistration, parseSolSigs, parseTonReceived, receivedMessage, SCHEMA as PUSH_SCHEMA, solReceived, solSigsBody, solTxBody, SUB_TTL_MS, tonEventsUrl, tonRaw, type PushMessage } from './push';
import { MAX_HOOK_BYTES, nextCursor, parseHookReceipts, parseHooks, SAFETY_EVERY_MS, UPDATE_ADDRESSES_URL, updateAddressesBody, verifyHook, hookIdOf } from './alchemyHook';
import { publicCanServe, publicNodes, raceNodes, staleAllowed, STALE_SECONDS, validReply } from './rpcFallback';
import { ambassadorVerdict, claimMessage, NFT_SCHEMA, COLLECTIONS, CORE_PROGRAM, compileMessage, freshSigner, importSigner, inLaunchWindow, isBetaCode, isNftKind, isSolAddress, launchVerdict, mintIx, NFT_DESCRIPTIONS, NFT_NAMES, PENDING_MS, serializeTx, sign, toBase64, LAUNCH_CAP, LAUNCH_START, type NftKind, type Verdict } from './nft';
import { recoverSigner } from './evmSig';
import { linkMessage, LINK_SCHEMA, parseLink, verifySolSignature } from './walletLink';
import { dealWindow, enrollMessage, enrollVerdict, MAX_FAILED_PER_HOUR, parseEnroll, partnerCodeHash, PARTNER_SCHEMA, walletIsFresh } from './partnerEnroll';
import { closestCached, queryWords, SEARCH_MIGRATIONS, dayOf, GENERAL_TTL_S, isNewsQuery, limitVerdict, NEWS_TTL_S, normalizeQuery, parseSearchRequest, quotaSeconds, SEARCH_GLOBAL_PER_DAY, SEARCH_SCHEMA, tavilyBody, TAVILY_SEARCH_URL, trimTavily } from './search';
import { API_HOST, buyParams, canonicalIp, isTxId, quoteQuery, signedBuyUrl, trimCurrencies, trimQuote, trimRegion, trimTx, type MoonpayEnvName } from './moonpay';

export interface Env {
  /** Clé TonAPI — SECRET : `wrangler secret put TONAPI_KEY`. */
  TONAPI_KEY: string;
  /** Origines web autorisées (séparées par des virgules). L'app native n'envoie pas d'Origin. */
  ALLOWED_ORIGINS?: string;
  /** Limiteurs Cloudflare (optionnels) : lectures, et envois — plus strict. */
  LIMITER?: { limit(opts: { key: string }): Promise<{ success: boolean }> };
  LIMITER_WRITE?: { limit(opts: { key: string }): Promise<{ success: boolean }> };
  /** MoonPay : clé PUBLIQUE (pk_test_… / pk_live_…), dans wrangler.toml. */
  MOONPAY_PUBLISHABLE_KEY?: string;
  /** MoonPay : clé SECRÈTE — `wrangler secret put MOONPAY_SECRET_KEY`. */
  MOONPAY_SECRET_KEY?: string;
  /** `sandbox` (défaut) ou `production`. */
  MOONPAY_ENV?: string;
  /** `off` pour ne pas lier l'URL à l'IP (diagnostic seulement). */
  MOONPAY_IP_MATCH?: string;
  /** Page HTTPS de fin d'achat, interceptée par l'app. */
  MOONPAY_REDIRECT_URL?: string;
  /** Stripe (achat, page hébergée) : clé SECRÈTE — `wrangler secret put STRIPE_SECRET_KEY` (sk_test_… = test, sk_live_… = réel). */
  STRIPE_SECRET_KEY?: string;
  /** Alchemy (réseaux EVM) — SECRET : `wrangler secret put ALCHEMY_KEY`. */
  ALCHEMY_KEY?: string;
  /** Helius (Solana) — SECRET : `wrangler secret put HELIUS_KEY`. */
  HELIUS_KEY?: string;
  /** Webhooks Alchemy (notifications de réception) — SECRET : `{"eth-mainnet":{"id":"wh_…","key":"clé de signature"}}`. */
  ALCHEMY_HOOKS?: string;
  /** Jeton « Notify » d'Alchemy (modifie la liste d'adresses des webhooks) — SECRET. */
  ALCHEMY_NOTIFY_TOKEN?: string;
  /** CoinGecko (clé Demo), LI.FI, Relay.link, Etherscan — SECRETS : `wrangler secret put <NOM>`. */
  COINGECKO_KEY?: string;
  LIFI_KEY?: string;
  RELAY_LINK_KEY?: string;
  ETHERSCAN_KEY?: string;
  /** Extensions autorisées (identifiants séparés par des virgules, `*` = toutes). */
  ALLOWED_EXTENSIONS?: string;
  /** Parrainage : base D1 `kalyx-referral`. */
  REF_DB?: D1Database;
  /** Commission standard Kalyx, en points de base (défaut 50 = 0,50 %). */
  STANDARD_FEE_BPS?: string;
  /** NFT Kalyx : clé déléguée des collections (base58) — SECRET : `wrangler secret put NFT_AUTHORITY_KEY`. */
  NFT_AUTHORITY_KEY?: string;
  /** Tavily (recherche web de l'assistant) — SECRET : `wrangler secret put TAVILY_KEY`. Sans clé : accès sans clé de Tavily. */
  TAVILY_KEY?: string;
  /** Recherches Tavily par jour pour tout Kalyx (défaut 30). */
  SEARCH_DAILY_MAX?: string;
}

const json = (status: number, body: unknown, extra: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json; charset=utf-8', ...extra } });

function cors(origin: string | null, env: Env): Record<string, string> | null {
  if (!origin) return {}; // app native : pas d'en-tête Origin
  const allowed = (env.ALLOWED_ORIGINS ?? '').split(',').map((s) => s.trim()).filter(Boolean);
  if (!allowed.includes(origin) && !extensionAllowed(origin, env.ALLOWED_EXTENSIONS)) return null;
  return { 'access-control-allow-origin': origin, vary: 'Origin' };
}

export default {
  async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    const url = new URL(request.url);
    const origin = request.headers.get('origin');
    const corsHeaders = cors(origin, env);
    if (corsHeaders === null) return json(403, { error: 'origin not allowed' });

    if (request.method === 'OPTIONS') {
      return new Response(null, {
        status: 204,
        headers: { ...corsHeaders, 'access-control-allow-methods': 'GET, POST', 'access-control-allow-headers': 'content-type', 'access-control-max-age': '86400' },
      });
    }
    if (url.pathname === '/health') return json(200, { ok: true }, corsHeaders);
    if (url.pathname.startsWith('/moonpay/')) return moonpay(request, url, env, ctx, corsHeaders);
    if (url.pathname === '/stripe/session') return stripe(request, url, env, corsHeaders);
    if (url.pathname === '/stripe/quote' && request.method === 'GET') return stripeQuote(request, url, env, corsHeaders);
    if (url.pathname === '/stripe/assets' && request.method === 'GET') {
      // Ce que Stripe vend dans le pays de l'appelant (déduit par Cloudflare, jamais conservé).
      const country = (request as unknown as { cf?: { country?: string } }).cf?.country ?? null;
      return json(200, { eu: euRules(country), pairs: pairsFor(country) }, { ...corsHeaders, 'cache-control': 'private, max-age=3600' });
    }
    if (url.pathname.startsWith('/referral/')) return referral(request, url, env, corsHeaders);
    if (url.pathname === '/hook/alchemy') return alchemyHook(request, env, ctx);
    if (url.pathname.startsWith('/partner/')) return partnerRoute(request, url, env, corsHeaders);
    if (url.pathname === '/search') return searchRoute(request, env, ctx, corsHeaders);
    if (url.pathname.startsWith('/push/')) return pushRoute(request, url, env, ctx, corsHeaders);
    if (url.pathname.startsWith('/kalyx-nft/')) return kalyxNft(request, url, env, corsHeaders);
    if (url.pathname.startsWith('/rpc/')) return rpc(request, url, env, ctx, corsHeaders);
    if (url.pathname === '/v1/erc20') return erc20(request, env, ctx, corsHeaders);
    if (url.pathname.startsWith('/nft/')) return nft(request, url, env, ctx, corsHeaders);
    if (url.pathname === '/v1/prices') return prices(request, env, ctx, corsHeaders);
    const a = resolveApi(request.method, url.pathname, url.searchParams);
    if (a) return api(request, a, env, ctx, corsHeaders);
    if (!env.TONAPI_KEY) return json(503, { error: 'proxy not configured' }, corsHeaders);

    const r = resolve(request.method, url.pathname, url.searchParams);
    if (!r.ok) return json(r.status, { error: r.error }, corsHeaders);

    // Débit par IP : une lecture peut être fréquente, un envoi beaucoup moins.
    const limiter = request.method === 'POST' ? env.LIMITER_WRITE : env.LIMITER;
    if (limiter) {
      const ip = request.headers.get('cf-connecting-ip') ?? 'unknown';
      const { success } = await limiter.limit({ key: ip });
      if (!success) return json(429, { error: 'rate limited' }, { ...corsHeaders, 'retry-after': '10' });
    }

    let body: string | undefined;
    if (request.method === 'POST') {
      const len = Number(request.headers.get('content-length') ?? '0');
      if (len > MAX_BODY_BYTES) return json(413, { error: 'body too large' }, corsHeaders);
      const s = sanitizeBody(await request.text());
      if (!s.ok) return json(400, { error: s.error }, corsHeaders);
      body = s.body;
    }

    const upstream = `${UPSTREAM[r.network]}${r.upstreamPath}`;
    const cache = caches.default;
    const cacheKey = r.route.cacheSeconds ? new Request(upstream, { method: 'GET' }) : null;
    if (cacheKey) {
      const hit = await cache.match(cacheKey);
      if (hit) return new Response(hit.body, { status: hit.status, headers: { ...Object.fromEntries(hit.headers), ...corsHeaders } });
    }

    const call = () =>
      fetch(upstream, {
        method: request.method,
        headers: { authorization: `Bearer ${env.TONAPI_KEY}`, accept: 'application/json', ...(body ? { 'content-type': 'application/json' } : {}) },
        body,
      });
    let res: Response | null;
    try {
      res = await call();
      // Le quota TonAPI est GLOBAL à la clé : un 429 est souvent passager. Une
      // lecture est retentée une fois, une seconde plus tard.
      if (res.status === 429 && request.method === 'GET') {
        await new Promise((r) => setTimeout(r, 1000));
        res = await call();
      }
    } catch {
      res = null;
    }

    /*
     * Diffusion : si TonAPI sature ou tombe, le MÊME BOC part par TON Center.
     * L'utilisateur qui vient de confirmer un envoi ne doit pas voir d'échec
     * pour une question de quota. Un refus du message lui-même (4xx autre que
     * 429) n'est PAS rejoué ailleurs : il serait refusé là-bas aussi.
     */
    if (r.route.broadcast && body && (!res || res.status === 429 || res.status >= 500)) {
      try {
        const fb = await fetch(BROADCAST_FALLBACK[r.network], { method: 'POST', headers: { 'content-type': 'application/json' }, body });
        const out = (await fb.json().catch(() => null)) as { ok?: boolean; error?: string } | null;
        // HTTP 200 = accepté, sauf refus EXPLICITE (`ok: false`) : présenter un
        // envoi parti comme un échec pousserait l'utilisateur à recommencer.
        if (fb.ok && out?.ok !== false) return json(200, { relayed: 'toncenter' }, corsHeaders);
        return json(fb.status === 200 ? 502 : fb.status, { error: out?.error ?? 'broadcast failed' }, corsHeaders);
      } catch {
        return json(502, { error: 'broadcast unreachable' }, corsHeaders);
      }
    }
    if (!res) return json(502, { error: 'tonapi unreachable' }, corsHeaders);

    // On ne relaie que le statut et le corps : aucun en-tête amont (quota, serveur…).
    const text = await res.text();
    const headers: Record<string, string> = { 'content-type': 'application/json; charset=utf-8', ...corsHeaders };
    if (cacheKey && res.ok) {
      ctx.waitUntil(cache.put(cacheKey, new Response(text, { status: res.status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': `max-age=${r.route.cacheSeconds}` } })));
    }
    return new Response(text, { status: res.status, headers });
  },

  /** Tâche planifiée (toutes les minutes) : transferts reçus → notifications push. */
  async scheduled(_event: unknown, env: Env, ctx: ExecutionContext): Promise<void> {
    ctx.waitUntil(runPush(env, ctx).catch(() => undefined));
  },
};

/* ── Achat de crypto (MoonPay) : voir src/moonpay.ts ─────────────────────── */
async function moonpay(request: Request, url: URL, env: Env, ctx: ExecutionContext, corsHeaders: Record<string, string>): Promise<Response> {
  const pk = env.MOONPAY_PUBLISHABLE_KEY?.trim();
  if (!pk) return json(503, { error: 'moonpay not configured' }, corsHeaders);
  const mpEnv: MoonpayEnvName = env.MOONPAY_ENV === 'production' ? 'production' : 'sandbox';
  // Une clé de test en production (ou l'inverse) : refus net plutôt qu'un widget cassé.
  if ((mpEnv === 'sandbox') !== pk.startsWith('pk_test_')) return json(503, { error: 'moonpay key/env mismatch' }, corsHeaders);

  const ip = request.headers.get('true-client-ip') ?? request.headers.get('cf-connecting-ip');
  const limiter = request.method === 'POST' ? env.LIMITER_WRITE : env.LIMITER;
  if (limiter) {
    const { success } = await limiter.limit({ key: `mp:${ip ?? 'unknown'}` });
    if (!success) return json(429, { error: 'rate limited' }, { ...corsHeaders, 'retry-after': '10' });
  }

  const upstreamJson = async (path: string, cacheSeconds: number) => {
    const target = `${API_HOST}${path}`;
    const cache = caches.default;
    const key = cacheSeconds ? new Request(target, { method: 'GET' }) : null;
    if (key) {
      const hit = await cache.match(key);
      if (hit) return { status: hit.status, body: (await hit.json()) as unknown };
    }
    const res = await fetch(target, { headers: { accept: 'application/json' } });
    const body = (await res.json().catch(() => null)) as unknown;
    if (key && res.ok) ctx.waitUntil(cache.put(key, new Response(JSON.stringify(body), { headers: { 'content-type': 'application/json', 'cache-control': `max-age=${cacheSeconds}` } })));
    return { status: res.status, body };
  };
  const upstreamError = (body: unknown) => (body && typeof body === 'object' && typeof (body as { message?: unknown }).message === 'string' ? (body as { message: string }).message : 'moonpay error');

  try {
    if (request.method === 'GET' && url.pathname === '/moonpay/currencies') {
      const r = await upstreamJson(`/v3/currencies?apiKey=${encodeURIComponent(pk)}`, 3600);
      if (r.status !== 200) return json(502, { error: upstreamError(r.body) }, corsHeaders);
      return json(200, { env: mpEnv, currencies: trimCurrencies(r.body) }, corsHeaders);
    }
    if (request.method === 'GET' && url.pathname === '/moonpay/quote') {
      const q = quoteQuery(url.searchParams, pk);
      if (!q) return json(400, { error: 'bad quote request' }, corsHeaders);
      const r = await upstreamJson(`/v3/currencies/${q.code}/buy_quote${q.query}`, 0);
      const quote = r.status === 200 ? trimQuote(r.body) : null;
      // Montant hors limites, actif indisponible… : le message de MoonPay est relayé tel quel.
      if (!quote) return json(r.status >= 400 && r.status < 500 ? 400 : 502, { error: upstreamError(r.body) }, corsHeaders);
      return json(200, quote, corsHeaders);
    }
    if (request.method === 'GET' && url.pathname === '/moonpay/tx') {
      // Suivi d'une commande : l'identifiant vient du retour du widget.
      const id = url.searchParams.get('id');
      if (!isTxId(id)) return json(400, { error: 'bad id' }, corsHeaders);
      const r = await upstreamJson(`/v1/transactions/${id}?apiKey=${encodeURIComponent(pk)}`, 0);
      const tx = r.status === 200 ? trimTx(r.body) : null;
      if (!tx) return json(r.status === 404 ? 404 : 502, { error: upstreamError(r.body) }, corsHeaders);
      return json(200, tx, { ...corsHeaders, 'cache-control': 'no-store' });
    }
    if (request.method === 'GET' && url.pathname === '/moonpay/region') {
      // Le pays de l'APPAREIL (pas celui du worker) : on transmet son IP.
      const cip = canonicalIp(ip);
      const r = await upstreamJson(`/v4/ip_address?apiKey=${encodeURIComponent(pk)}${cip ? `&ipAddress=${encodeURIComponent(cip)}` : ''}`, 0);
      const region = r.status === 200 ? trimRegion(r.body) : null;
      if (!region) return json(502, { error: upstreamError(r.body) }, corsHeaders);
      return json(200, region, { ...corsHeaders, 'cache-control': 'no-store' });
    }
    if (request.method === 'POST' && url.pathname === '/moonpay/url') {
      const secret = env.MOONPAY_SECRET_KEY?.trim();
      if (!secret) return json(503, { error: 'moonpay signing not configured' }, corsHeaders);
      const len = Number(request.headers.get('content-length') ?? '0');
      if (len > 4096) return json(413, { error: 'body too large' }, corsHeaders);
      const body = (await request.json().catch(() => null)) as unknown;
      const p = buyParams(body, pk);
      if (!p.ok) return json(400, { error: p.error }, corsHeaders);
      const redirect = env.MOONPAY_REDIRECT_URL?.trim();
      const signed = await signedBuyUrl({
        env: mpEnv,
        params: p.value,
        secret,
        clientIp: ip,
        ipMatch: env.MOONPAY_IP_MATCH !== 'off',
        redirectURL: redirect && redirect.startsWith('https://') ? redirect : undefined,
      });
      // URL liée à l'IP et à l'adresse : jamais mise en cache.
      return json(200, { url: signed, env: mpEnv }, { ...corsHeaders, 'cache-control': 'no-store' });
    }
  } catch {
    return json(502, { error: 'moonpay unreachable' }, corsHeaders);
  }
  return json(404, { error: 'not found' }, corsHeaders);
}

/* ── Achat de crypto (Stripe, page hébergée) : voir src/stripe.ts ───────── */
async function stripe(request: Request, url: URL, env: Env, corsHeaders: Record<string, string>): Promise<Response> {
  const key = env.STRIPE_SECRET_KEY?.trim();
  const mode = keyMode(key);
  if (!key || !mode) return json(503, { error: 'stripe not configured' }, corsHeaders);

  const ip = request.headers.get('true-client-ip') ?? request.headers.get('cf-connecting-ip');
  const limiter = request.method === 'POST' ? env.LIMITER_WRITE : env.LIMITER;
  if (limiter) {
    const { success } = await limiter.limit({ key: `st:${ip ?? 'unknown'}` });
    if (!success) return json(429, { error: 'rate limited' }, { ...corsHeaders, 'retry-after': '10' });
  }
  const call = async (path: string, init?: RequestInit) => {
    const res = await fetch(`${STRIPE_API}${path}`, {
      ...init,
      headers: { authorization: `Bearer ${key}`, accept: 'application/json', ...(init?.body ? { 'content-type': 'application/x-www-form-urlencoded' } : {}) },
    });
    return { status: res.status, body: (await res.json().catch(() => null)) as unknown };
  };
  // Session liée à une adresse et à une IP : jamais en cache.
  const reply = (status: number, body: unknown) => json(status, body, { ...corsHeaders, 'cache-control': 'no-store' });

  try {
    if (request.method === 'POST') {
      const len = Number(request.headers.get('content-length') ?? '0');
      if (len > 2048) return reply(413, { error: 'body too large' });
      const f = sessionForm(await request.json().catch(() => null), ip, mode, (request as unknown as { cf?: { country?: string } }).cf?.country ?? null);
      if (!f.ok) return reply(400, { error: f.error });
      const r = await call('/crypto/onramp_sessions', { method: 'POST', body: formBody(f.value) });
      if (r.status !== 200) return reply(r.status === 400 || r.status === 402 ? 400 : 502, { error: stripeError(r.body) });
      const s = trimSession(r.body);
      if (!s?.url) return reply(502, { error: 'stripe: no hosted url' });
      return reply(200, { ...s, mode });
    }
    if (request.method === 'GET') {
      const id = url.searchParams.get('id');
      if (!isSessionId(id)) return reply(400, { error: 'bad id' });
      const r = await call(`/crypto/onramp_sessions/${encodeURIComponent(id!)}`);
      if (r.status !== 200) return reply(r.status === 404 ? 404 : 502, { error: stripeError(r.body) });
      const s = trimSession(r.body);
      if (!s) return reply(502, { error: 'stripe: bad session' });
      // Pas de lien vers la page de paiement dans le suivi : il n'en a pas besoin.
      return reply(200, { ...s, url: null, mode });
    }
  } catch {
    return reply(502, { error: 'stripe unreachable' });
  }
  return reply(405, { error: 'method not allowed' });
}

/** Devis Stripe avant achat : frais et montant reçu, sans créer de session. */
async function stripeQuote(request: Request, url: URL, env: Env, corsHeaders: Record<string, string>): Promise<Response> {
  const key = env.STRIPE_SECRET_KEY?.trim();
  const mode = keyMode(key);
  const reply = (status: number, body: unknown) => json(status, body, { ...corsHeaders, 'cache-control': 'no-store' });
  if (!key || !mode) return reply(503, { error: 'stripe not configured' });
  if (env.LIMITER) {
    const { success } = await env.LIMITER.limit({ key: `stq:${request.headers.get('cf-connecting-ip') ?? 'unknown'}` });
    if (!success) return json(429, { error: 'rate limited' }, { ...corsHeaders, 'retry-after': '10' });
  }
  const country = (request as unknown as { cf?: { country?: string } }).cf?.country ?? null;
  const q = stripeQuoteQuery(url.searchParams, mode, country);
  if (!q.ok) return reply(400, { error: q.error });
  try {
    const res = await fetch(`${STRIPE_API}/crypto/onramp_quotes?${formBody(q.value)}`, { headers: { authorization: `Bearer ${key}`, accept: 'application/json' } });
    const body = (await res.json().catch(() => null)) as unknown;
    if (!res.ok) return reply(502, { error: stripeError(body) });
    const quote = pickQuote(body, stripeCode(url.searchParams.get('currency')!.toLowerCase()), url.searchParams.get('network')!.toLowerCase(), q.value[1][1]);
    return quote ? reply(200, { ...quote, mode }) : reply(404, { error: 'no quote' });
  } catch {
    return reply(502, { error: 'stripe unreachable' });
  }
}

/* ── Relais RPC (Alchemy, Helius) : voir src/rpc.ts ─────────────────────── */

/** Clé de cache interne (jamais une URL amont : elle contiendrait la clé). */
const internal = (path: string) => new Request(`https://relay.kalyx.internal/${path}`, { method: 'GET' });

async function sha256(text: string): Promise<string> {
  const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/** Quota du fournisseur épuisé récemment ? (mémorisé à la périphérie, sans rappeler le fournisseur). */
async function quotaHit(provider: string): Promise<boolean> {
  return !!(await caches.default.match(internal(`quota/${provider}`)));
}

function rememberQuota(provider: string, seconds: number, ctx: ExecutionContext) {
  ctx.waitUntil(caches.default.put(internal(`quota/${provider}`), new Response('1', { headers: { 'cache-control': `max-age=${seconds}` } })));
}

/**
 * Le réseau Alchemy sert-il bien l'identifiant attendu ? Contrôlé une fois par
 * jour et par réseau (mémorisé à la périphérie) ; en cas de doute, on refuse :
 * mieux vaut le repli sur les nœuds publics qu'un solde d'un autre réseau.
 */
async function chainVerified(slug: string, key: string, ctx: ExecutionContext): Promise<boolean> {
  const k = internal(`chainid/${slug}`);
  const hit = await caches.default.match(k);
  if (hit) return (await hit.text()) === '1';
  let ok: boolean;
  try {
    const res = await fetch(upstreamUrl('alchemy', slug, { alchemy: key })!, { method: 'POST', headers: { 'content-type': 'application/json' }, body: CHAIN_ID_PROBE });
    if (!res.ok) return false; // non mémorisé : on réessaiera
    ok = chainIdMatches(slug, await res.json());
  } catch {
    return false;
  }
  ctx.waitUntil(caches.default.put(k, new Response(ok ? '1' : '0', { headers: { 'cache-control': 'max-age=86400' } })));
  return ok;
}

const quotaReply = (corsHeaders: Record<string, string>, seconds = 300) => json(503, { error: 'quota' }, { ...corsHeaders, 'retry-after': String(seconds) });

async function limited(request: Request, env: Env, write: boolean, prefix: string): Promise<boolean> {
  const limiter = write ? env.LIMITER_WRITE : env.LIMITER;
  if (!limiter) return false;
  const ip = request.headers.get('cf-connecting-ip') ?? 'unknown';
  return !(await limiter.limit({ key: `${prefix}:${ip}` })).success;
}

async function rpc(request: Request, url: URL, env: Env, ctx: ExecutionContext, corsHeaders: Record<string, string>): Promise<Response> {
  const r = resolveRpc(request.method, url.pathname);
  if (!r.ok) return json(r.status, { error: r.error }, corsHeaders);
  const primary = upstreamUrl(r.provider, r.slug, { alchemy: env.ALCHEMY_KEY, helius: env.HELIUS_KEY });
  // Solana : Alchemy en SECOURS de Helius (saturé ou non configuré).
  const backup = r.provider === 'helius' ? solanaFallbackUrl(env.ALCHEMY_KEY) : null;
  if (!primary && !backup) return json(503, { error: 'relay not configured' }, corsHeaders);
  const len = Number(request.headers.get('content-length') ?? '0');
  if (len > 32 * 1024) return json(413, { error: 'body too large' }, corsHeaders);
  const s = sanitizeRpc(r.provider, await request.text());
  if (!s.ok) return json(400, { error: s.error }, corsHeaders);
  if (await limited(request, env, s.write, r.provider)) return json(429, { error: 'rate limited' }, { ...corsHeaders, 'retry-after': '10' });
  // Le cache d'abord : une réponse gardée sert même quand le quota est épuisé.
  const key = s.cacheSeconds ? internal(`rpc/${r.slug}/${await sha256(s.body)}`) : null;
  if (key) {
    const hit = await caches.default.match(key);
    if (hit) return new Response(hit.body, { status: 200, headers: { 'content-type': 'application/json; charset=utf-8', ...corsHeaders } });
  }
  // Dernière réponse connue, pour les écrans d'AFFICHAGE seulement (soldes, historique) : rendue en
  // tout dernier recours, jamais pour construire ou diffuser une transaction (voir rpcFallback.ts).
  const staleKey = !s.write && staleAllowed(s.methods) ? internal(`rpcstale/${r.slug}/${await sha256(s.body)}`) : null;
  // 421 et non 503 : un réseau mal apparié ne doit pas mettre en pause tous les autres côté client.
  if (r.provider === 'alchemy' && !(await chainVerified(r.slug, env.ALCHEMY_KEY!, ctx))) return json(421, { error: 'chain not verified' }, corsHeaders);

  /** Un fournisseur ; `null` = quota (mémorisé), on passe au suivant. */
  const attempt = async (target: string, provider: Provider): Promise<Response | null> => {
    if (!s.write && (await quotaHit(provider))) return null;
    let res: Response;
    try {
      res = await fetch(target, { method: 'POST', headers: { 'content-type': 'application/json' }, body: s.body });
    } catch {
      return json(502, { error: 'upstream unreachable' }, corsHeaders);
    }
    const text = await res.text();
    const pause = quotaPause(res.status, res.ok ? '' : text);
    if (pause) {
      rememberQuota(provider, pause, ctx);
      return null;
    }
    if (key && res.ok && !/"error"/.test(text)) {
      ctx.waitUntil(caches.default.put(key, new Response(text, { headers: { 'content-type': 'application/json', 'cache-control': `max-age=${s.cacheSeconds}` } })));
    }
    if (staleKey && res.ok && validReply(s.body, text)) {
      ctx.waitUntil(caches.default.put(staleKey, new Response(text, { headers: { 'content-type': 'application/json', 'cache-control': `max-age=${STALE_SECONDS}` } })));
    }
    // Statut et corps seulement : aucun en-tête amont.
    return new Response(text, { status: res.status, headers: { 'content-type': 'application/json; charset=utf-8', ...corsHeaders } });
  };
  const first = primary ? await attempt(primary, r.provider) : null;
  if (first && first.status < 500) return first;
  // Helius saturé ou en panne : la même requête part chez Alchemy Solana.
  const second = backup ? await attempt(backup, 'alchemy') : null;
  const fromProvider = [second, first].find((x) => x && x.status < 500);
  if (fromProvider) return fromProvider;

  // SECOURS 1 : nœuds publics, tous interrogés en parallèle, première réponse valide.
  // Seulement pour les méthodes qu'un nœud public comprend ; les envois y sont aussi diffusés.
  const nodes = publicCanServe(s.methods) ? publicNodes(r.slug) : [];
  const viaPublic = nodes.length ? await raceNodes(nodes, s.body, (u, init) => fetch(u, init)) : null;
  if (viaPublic) {
    if (staleKey) ctx.waitUntil(caches.default.put(staleKey, new Response(viaPublic.text, { headers: { 'content-type': 'application/json', 'cache-control': `max-age=${STALE_SECONDS}` } })));
    return new Response(viaPublic.text, { status: 200, headers: { 'content-type': 'application/json; charset=utf-8', 'x-kalyx-source': 'public', ...corsHeaders } });
  }

  // SECOURS 2 : dernière réponse connue (affichage seulement), signalée au client.
  const old = staleKey ? await caches.default.match(staleKey) : undefined;
  if (old) return new Response(await old.text(), { status: 200, headers: { 'content-type': 'application/json; charset=utf-8', 'x-kalyx-stale': '1', ...corsHeaders } });

  return first ?? second ?? quotaReply(corsHeaders);
}

/**
 * API REST à clé (CoinGecko, LI.FI, Relay.link, Etherscan, Helius) :
 * chemins et paramètres en liste blanche (src/apis.ts), clé ajoutée ici,
 * lectures gardées en cache pour TOUS les clients, quota mémorisé par service.
 *
 * Fournisseur en échec (quota, panne, clé refusée) : 503 avec, si elle existe,
 * la dernière réponse RÉELLE d'âge borné (`x-kalyx-stale`). Le client tente
 * d'abord l'appel direct et ne se sert de cette copie que si lui aussi échoue.
 */
async function api(request: Request, r: ApiRoute, env: Env, ctx: ExecutionContext, corsHeaders: Record<string, string>): Promise<Response> {
  if (!r.ok) return json(r.status, { error: r.error }, corsHeaders);
  const keys: ApiKeys = { coingecko: env.COINGECKO_KEY, lifi: env.LIFI_KEY, relaylink: env.RELAY_LINK_KEY, etherscan: env.ETHERSCAN_KEY, helius: env.HELIUS_KEY };
  const up = r.upstream(keys);
  if (!up) return json(503, { error: 'relay not configured' }, corsHeaders);
  let body: string | undefined;
  if (r.method === 'POST') {
    const len = Number(request.headers.get('content-length') ?? '0');
    if (len > r.maxBody) return json(413, { error: 'body too large' }, corsHeaders);
    const b = sanitizeJsonBody(await request.text(), r.maxBody);
    if (b === null) return json(400, { error: 'bad body' }, corsHeaders);
    body = b;
  }
  if (await limited(request, env, r.method === 'POST', r.provider)) return json(429, { error: 'rate limited' }, { ...corsHeaders, 'retry-after': '10' });
  // Clé de cache : le chemin public (déjà normalisé), jamais l'URL amont qui porte la clé.
  const url = new URL(request.url);
  const id = r.cacheSeconds ? await sha256(`${url.pathname}?${[...url.searchParams].sort(([x], [y]) => (x < y ? -1 : x > y ? 1 : 0)).map(([k, v]) => `${k}=${v}`).join('&')}`) : null;
  const key = id ? internal(`api/${r.provider}/${id}`) : null;
  const staleKey = id && r.staleSeconds ? internal(`stale/${r.provider}/${id}`) : null;
  const reply = (text: string, status: number, extra: Record<string, string> = {}) =>
    new Response(text, { status, headers: { 'content-type': 'application/json; charset=utf-8', ...corsHeaders, ...extra } });
  if (key) {
    const hit = await caches.default.match(key);
    if (hit) return reply(await hit.text(), 200);
  }
  /** Échec du fournisseur : 503 (le client passe en direct), copie de secours jointe si on en a une. */
  const unavailable = async (retryAfter: number): Promise<Response> => {
    const stale = staleKey ? await caches.default.match(staleKey) : undefined;
    if (!stale) return quotaReply(corsHeaders, retryAfter);
    return reply(await stale.text(), 503, { 'retry-after': String(retryAfter), 'x-kalyx-stale': '1' });
  };
  if (await quotaHit(r.provider)) return unavailable(300);

  // Requêtes identiques simultanées (même isolat) : UN seul appel au fournisseur.
  const run = async (): Promise<Upstream> => {
    let res: Response;
    try {
      res = await fetch(up.url, { method: r.method, headers: up.headers, body });
      // Clé révoquée ou périmée : LI.FI et Relay.link répondent aussi sans clé. On retente tout de suite sans elle,
      // au lieu de couper le service 5 minutes (le client n'a alors plus que le détour par l'appel direct, ou rien pour Relay).
      if ((res.status === 401 || res.status === 403) && (r.provider === 'lifi' || r.provider === 'relaylink') && keys[r.provider === 'lifi' ? 'lifi' : 'relaylink']) {
        const keyless = r.upstream({ ...keys, [r.provider === 'lifi' ? 'lifi' : 'relaylink']: undefined });
        if (keyless) res = await fetch(keyless.url, { method: r.method, headers: keyless.headers, body });
      }
    } catch {
      return { status: 0, text: '', pause: 60 };
    }
    const text = await res.text();
    const softError = res.ok && r.provider === 'etherscan' ? etherscanError(text) : '';
    // Clé refusée (révoquée, mal copiée) : service indisponible 5 min, les clients passent en direct.
    const pause = res.status === 401 || res.status === 403 ? 300 : quotaPause(res.status, res.ok ? softError : text);
    if (pause) rememberQuota(r.provider, pause, ctx);
    else if (res.ok && !softError) {
      if (key) ctx.waitUntil(caches.default.put(key, new Response(text, { headers: { 'content-type': 'application/json', 'cache-control': `max-age=${r.cacheSeconds}` } })));
      if (staleKey) ctx.waitUntil(caches.default.put(staleKey, new Response(text, { headers: { 'content-type': 'application/json', 'cache-control': `max-age=${r.staleSeconds}` } })));
    }
    return { status: res.status, text, pause };
  };
  const out = await coalesce(key?.url ?? null, run);
  if (out.pause) return unavailable(out.pause);
  if (out.status >= 500) return unavailable(60);
  // Statut et corps seulement : aucun en-tête amont.
  return reply(out.text, out.status);
}

type Upstream = { status: number; text: string; pause: number };
const inflight = new Map<string, Promise<Upstream>>();

/** Partage la même réponse amont entre les requêtes identiques en cours. */
function coalesce(id: string | null, run: () => Promise<Upstream>): Promise<Upstream> {
  if (!id) return run();
  const pending = inflight.get(id);
  if (pending) return pending;
  const p = run().finally(() => inflight.delete(id));
  inflight.set(id, p);
  return p;
}

/** NFT (Alchemy NFT v3) : méthodes en liste blanche, réponses en cache. */
async function nft(request: Request, url: URL, env: Env, ctx: ExecutionContext, corsHeaders: Record<string, string>): Promise<Response> {
  const r = resolveNft(request.method, url.pathname, url.searchParams);
  if (!r.ok) return json(r.status, { error: r.error }, corsHeaders);
  if (!env.ALCHEMY_KEY) return json(503, { error: 'relay not configured' }, corsHeaders);
  if (await limited(request, env, false, 'nft')) return json(429, { error: 'rate limited' }, { ...corsHeaders, 'retry-after': '10' });
  const key = internal(`nft/${r.slug}/${r.method}?${r.query}`);
  const hit = await caches.default.match(key);
  if (hit) return new Response(hit.body, { status: 200, headers: { 'content-type': 'application/json; charset=utf-8', ...corsHeaders } });
  if (await quotaHit('alchemy')) return quotaReply(corsHeaders);
  if (!(await chainVerified(r.slug, env.ALCHEMY_KEY, ctx))) return json(421, { error: 'chain not verified' }, corsHeaders);
  let res: Response;
  try {
    res = await fetch(nftUpstream(r.slug, r.method, r.query, env.ALCHEMY_KEY), { headers: { accept: 'application/json' } });
  } catch {
    return json(502, { error: 'upstream unreachable' }, corsHeaders);
  }
  const text = await res.text();
  const pause = quotaPause(res.status, res.ok ? '' : text);
  if (pause) {
    rememberQuota('alchemy', pause, ctx);
    return quotaReply(corsHeaders, pause);
  }
  if (res.ok) ctx.waitUntil(caches.default.put(key, new Response(text, { headers: { 'content-type': 'application/json', 'cache-control': `max-age=${r.cacheSeconds}` } })));
  return new Response(text, { status: res.status, headers: { 'content-type': 'application/json; charset=utf-8', ...corsHeaders } });
}

/** Prix (Alchemy Prices) : 25 tokens par requête, gardés 1 minute pour tout le monde. */
async function prices(request: Request, env: Env, ctx: ExecutionContext, corsHeaders: Record<string, string>): Promise<Response> {
  if (request.method !== 'POST') return json(405, { error: 'method not allowed' }, corsHeaders);
  if (!env.ALCHEMY_KEY) return json(503, { error: 'relay not configured' }, corsHeaders);
  const q = parsePriceRequest(await request.text());
  if (!q.ok) return json(400, { error: q.error }, corsHeaders);
  if (await limited(request, env, false, 'prices')) return json(429, { error: 'rate limited' }, { ...corsHeaders, 'retry-after': '10' });
  const key = internal(`prices/${await sha256(JSON.stringify(q.tokens))}`);
  const hit = await caches.default.match(key);
  if (hit) return new Response(hit.body, { status: 200, headers: { 'content-type': 'application/json; charset=utf-8', ...corsHeaders } });
  if (await quotaHit('alchemy')) return quotaReply(corsHeaders);
  let res: Response;
  try {
    res = await fetch(pricesUpstream(env.ALCHEMY_KEY), { method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json' }, body: JSON.stringify({ addresses: q.tokens }) });
  } catch {
    return json(502, { error: 'upstream unreachable' }, corsHeaders);
  }
  const text = await res.text();
  const pause = quotaPause(res.status, res.ok ? '' : text);
  if (pause) {
    rememberQuota('alchemy', pause, ctx);
    return quotaReply(corsHeaders, pause);
  }
  if (!res.ok) return json(502, { error: 'upstream' }, corsHeaders);
  let parsed: unknown = null;
  try {
    parsed = JSON.parse(text);
  } catch {
    return json(502, { error: 'upstream' }, corsHeaders);
  }
  const body = JSON.stringify({ prices: parsePrices(parsed) });
  ctx.waitUntil(caches.default.put(key, new Response(body, { headers: { 'content-type': 'application/json', 'cache-control': 'max-age=60' } })));
  return new Response(body, { status: 200, headers: { 'content-type': 'application/json; charset=utf-8', ...corsHeaders } });
}

/**
 * Tokens ERC-20 de plusieurs réseaux, en UNE requête au Worker : par réseau,
 * un lot de soldes (énumération + tokens connus) puis un lot de métadonnées.
 * Réponse gardée 30 s à la périphérie (même adresse, mêmes réseaux).
 */
async function erc20(request: Request, env: Env, ctx: ExecutionContext, corsHeaders: Record<string, string>): Promise<Response> {
  if (request.method !== 'POST') return json(405, { error: 'method not allowed' }, corsHeaders);
  if (!env.ALCHEMY_KEY) return json(503, { error: 'relay not configured' }, corsHeaders);
  const q = parseErc20Request(await request.text());
  if (!q.ok) return json(400, { error: q.error }, corsHeaders);
  if (await limited(request, env, false, 'erc20')) return json(429, { error: 'rate limited' }, { ...corsHeaders, 'retry-after': '10' });
  const key = internal(`erc20/${await sha256(`${q.address}|${q.slugs.join(',')}`)}`);
  const hit = await caches.default.match(key);
  if (hit) return new Response(hit.body, { status: 200, headers: { 'content-type': 'application/json; charset=utf-8', ...corsHeaders } });
  if (await quotaHit('alchemy')) return quotaReply(corsHeaders);

  let quota = 0;
  const post = async (slug: string, body: string): Promise<unknown> => {
    const res = await fetch(upstreamUrl('alchemy', slug, { alchemy: env.ALCHEMY_KEY })!, { method: 'POST', headers: { 'content-type': 'application/json' }, body });
    const text = await res.text();
    const p = quotaPause(res.status, res.ok ? '' : text);
    if (p) {
      quota = Math.max(quota, p);
      throw new Error('quota');
    }
    if (!res.ok) throw new Error('upstream');
    return JSON.parse(text) as unknown;
  };
  const chains: Record<string, { tokens: RelayToken[] } | { error: 'quota' | 'upstream' }> = {};
  await Promise.all(
    q.slugs.map(async (slug) => {
      try {
        if (!(await chainVerified(slug, env.ALCHEMY_KEY!, ctx))) throw new Error('upstream');
        const balances = nonZeroContracts(await post(slug, balancesBatch(slug, q.address)));
        chains[slug] = { tokens: balances.length ? joinTokens(balances, await post(slug, metadataBatch(balances.map((b) => b.contract)))) : [] };
      } catch (e) {
        chains[slug] = { error: (e as Error).message === 'quota' ? 'quota' : 'upstream' };
      }
    }),
  );
  if (quota) rememberQuota('alchemy', quota, ctx);
  const body = JSON.stringify({ chains });
  // Une réponse complète seulement : un réseau en échec ne doit pas rester figé 30 s.
  if (Object.values(chains).every((c) => 'tokens' in c)) {
    ctx.waitUntil(caches.default.put(key, new Response(body, { headers: { 'content-type': 'application/json', 'cache-control': 'max-age=30' } })));
  }
  return new Response(body, { status: 200, headers: { 'content-type': 'application/json; charset=utf-8', ...corsHeaders } });
}

/* ── Parrainage : remise sur la commission de swap, voir src/referral.ts ─── */
let refSchemaReady = false;

async function referral(request: Request, url: URL, env: Env, corsHeaders: Record<string, string>): Promise<Response> {
  const db = env.REF_DB;
  const reply = (status: number, body: unknown) => json(status, body, { ...corsHeaders, 'cache-control': 'no-store' });
  if (!db) return reply(503, { error: 'referral not configured' });
  const ip = request.headers.get('cf-connecting-ip') ?? 'unknown';
  const limiter = request.method === 'POST' ? env.LIMITER_WRITE : env.LIMITER;
  if (limiter) {
    const { success } = await limiter.limit({ key: `ref:${ip}` });
    if (!success) return json(429, { error: 'rate limited' }, { ...corsHeaders, 'retry-after': '10' });
  }
  if (!refSchemaReady) {
    await db.batch([...SCHEMA, ...PARTNER_SCHEMA, ...LINK_SCHEMA].map((q) => db.prepare(q)));
    for (const m of MIGRATIONS) {
      try {
        await db.prepare(m).run();
      } catch {
        /* déjà appliquée */
      }
    }
    refSchemaReady = true;
  }
  const standardBps = Math.min(Math.max(Number(env.STANDARD_FEE_BPS ?? '50') || 50, 0), 100);
  const now = Date.now();
  const body = async (): Promise<Record<string, unknown> | null> => {
    if (Number(request.headers.get('content-length') ?? '0') > 2048) return null;
    const b = await request.json().catch(() => null);
    return b && typeof b === 'object' ? (b as Record<string, unknown>) : null;
  };

  /** Faits d'un wallet, puis son taux et ses compteurs. */
  const status = async (address: string, usd?: number) => {
    const key = addrKey(address);
    const code = await codeFor(address);
    const [link, swaps, friends] = await Promise.all([
      db.prepare('SELECT code, created_at, free_used_at FROM ref_links WHERE address = ?').bind(key).first<{ code: string; created_at: number; free_used_at: number | null }>(),
      db.prepare('SELECT COUNT(*) AS n, COALESCE(SUM(usd * MAX(standard_bps - applied_bps, 0)) / 10000.0, 0) AS saved FROM ref_swaps WHERE address = ?').bind(key).first<{ n: number; saved: number }>(),
      db.prepare('SELECT address, activated_at, created_at FROM ref_links WHERE referrer = ? ORDER BY created_at DESC').bind(key).all<{ address: string; activated_at: number | null; created_at: number }>(),
    ]);
    const activations = (friends.results ?? []).map((r) => r.activated_at).filter((t): t is number => typeof t === 'number');
    const facts: RefFacts = { standardBps, redeemedAt: link?.created_at ?? null, swapCount: swaps?.n ?? 0, activations, freeUsed: !!link?.free_used_at };
    const rate = rateFor(facts, now, usd);
    return {
      code,
      redeemed: link?.code ?? null,
      activeFriends: activations.length,
      pendingFriends: (friends.results ?? []).length - activations.length,
      savedUsd: Math.round((swaps?.saved ?? 0) * 100) / 100,
      // Saisie d'un code encore possible : pas déjà parrainé, aucun swap compté.
      canRedeem: !link && (swaps?.n ?? 0) === 0,
      // Amis (adresse raccourcie), les plus récents d'abord : 50 au plus.
      friends: (friends.results ?? []).slice(0, 50).map((f) => ({ address: maskAddress(f.address), active: typeof f.activated_at === 'number', since: f.created_at })),
      ...rate,
      facts,
    };
  };
  const pub = ({ facts: _f, ...rest }: Awaited<ReturnType<typeof status>>) => rest;

  try {
    if (url.pathname === '/referral/status' && request.method === 'GET') {
      const address = url.searchParams.get('address') ?? '';
      if (!isAddress(address)) return reply(400, { error: 'bad address' });
      const usdRaw = url.searchParams.get('usd');
      const usd = usdRaw === null ? undefined : Number(usdRaw);
      if (usd !== undefined && !(Number.isFinite(usd) && usd >= 0)) return reply(400, { error: 'bad usd' });
      return reply(200, pub(await status(address, usd)));
    }
    // Le site (kalyxwallet.com/download?ref=…) vérifie qu'un code existe avant d'annoncer une invitation.
    // Réponse oui/non seulement : jamais l'adresse du parrain.
    if (url.pathname === '/referral/code' && request.method === 'GET') {
      const code = (url.searchParams.get('code') ?? '').toUpperCase();
      if (!isCode(code)) return reply(200, { valid: false });
      const row = await db.prepare('SELECT 1 AS ok FROM ref_codes WHERE code = ?').bind(code).first();
      return reply(200, { valid: !!row });
    }
    if (request.method !== 'POST') return reply(405, { error: 'method not allowed' });
    const b = await body();
    if (!b) return reply(400, { error: 'bad body' });

    if (url.pathname === '/referral/register') {
      if (!isAddress(b.address)) return reply(400, { error: 'bad address' });
      const code = await codeFor(b.address);
      await db.prepare('INSERT OR IGNORE INTO ref_codes (code, address, created_at) VALUES (?, ?, ?)').bind(code, addrKey(b.address), now).run();
      // Appareil d'où le code est ouvert (facultatif : les anciennes versions de l'app ne l'envoient pas).
      if (isDeviceId(b.device)) await db.prepare('INSERT OR IGNORE INTO ref_devices (address, device, first_seen) VALUES (?, ?, ?)').bind(addrKey(b.address), b.device, now).run();
      return reply(200, { code });
    }

    if (url.pathname === '/referral/redeem') {
      if (!isAddress(b.address)) return reply(400, { error: 'bad address' });
      if (!isCode(b.code)) return reply(400, { error: 'bad code' });
      if (!isDeviceId(b.device)) return reply(400, { error: 'bad device' });
      const key = addrKey(b.address);
      const owner = await db.prepare('SELECT address FROM ref_codes WHERE code = ?').bind(b.code).first<{ address: string }>();
      if (!owner) return reply(404, { error: 'unknown code' });
      if (owner.address === key) return reply(409, { error: 'own code' });
      // Un partenaire inscrit ne peut jamais être filleul de personne.
      if (await db.prepare('SELECT 1 FROM partner_deals WHERE partner = ?').bind(key).first()) return reply(409, { error: 'partner' });
      // Jamais sur l'appareil du parrain : ni celui d'où il a ouvert son code, ni celui avec lequel il a saisi un code lui-même.
      if (await db.prepare('SELECT 1 FROM ref_devices WHERE address = ? AND device = ?').bind(owner.address, b.device).first()) return reply(409, { error: 'same device' });
      if (await db.prepare('SELECT 1 FROM ref_links WHERE address = ? AND device = ?').bind(owner.address, b.device).first()) return reply(409, { error: 'same device' });
      if (await db.prepare('SELECT 1 FROM ref_links WHERE address = ?').bind(key).first()) return reply(409, { error: 'already referred' });
      if (await db.prepare('SELECT 1 FROM ref_links WHERE device = ?').bind(b.device).first()) return reply(409, { error: 'device used' });
      if (await db.prepare('SELECT 1 FROM ref_swaps WHERE address = ?').bind(key).first()) return reply(409, { error: 'already swapped' });
      // Pas de boucle : le parrain ne peut pas être un filleul de ce wallet.
      if (await db.prepare('SELECT 1 FROM ref_links WHERE address = ? AND referrer = ?').bind(owner.address, key).first()) return reply(409, { error: 'circular' });
      // Frein aux faux filleuls : un parrain ne reçoit qu'un nombre limité de nouveaux filleuls par jour.
      const recent = await db.prepare('SELECT COUNT(*) AS n FROM ref_links WHERE referrer = ? AND created_at > ?').bind(owner.address, now - DAY).first<{ n: number }>();
      if ((recent?.n ?? 0) >= MAX_NEW_REFEREES_PER_DAY) return reply(429, { error: 'too many referrals' });
      await db.prepare('INSERT INTO ref_links (address, code, referrer, device, created_at) VALUES (?, ?, ?, ?, ?)').bind(key, b.code, owner.address, b.device, now).run();
      return reply(200, pub(await status(b.address)));
    }

    // Lien EVM ↔ Solana d'un même wallet, prouvé par les DEUX clés : sans lui, un échange Solana n'est rattaché à personne.
    if (url.pathname === '/referral/link') {
      const p = parseLink(b);
      if (!p.ok) return reply(400, { error: p.error });
      if (!env.ALCHEMY_KEY) return reply(503, { error: 'not open' });
      const { ref, sol, sigEvm, sigSol } = p.value;
      const msg = linkMessage(ref, sol);
      const signer = await recoverSigner(msg, sigEvm, `https://eth-mainnet.g.alchemy.com/v2/${env.ALCHEMY_KEY}`);
      if (signer !== ref || !(await verifySolSignature(msg, sigSol, sol))) return reply(400, { error: 'bad signature' });
      const have = await db.prepare('SELECT sol, ref FROM ref_wallets WHERE sol = ? OR ref = ?').bind(sol, ref).first<{ sol: string; ref: string }>();
      if (have) return have.sol === sol && have.ref === ref ? reply(200, { ok: true }) : reply(409, { error: 'already linked' });
      await db.prepare('INSERT INTO ref_wallets (sol, ref, linked_at) VALUES (?, ?, ?)').bind(sol, ref, now).run();
      return reply(200, { ok: true });
    }

    // Premier swap gratuit utilisé sur un réseau non vérifiable (TON, Bitcoin…) : retenu côté serveur.
    if (url.pathname === '/referral/consume') {
      if (!isAddress(b.address)) return reply(400, { error: 'bad address' });
      // Lié à l'appareil du filleul : connaître son adresse ne suffit plus à lui griller son swap gratuit.
      if (!isDeviceId(b.device)) return reply(400, { error: 'bad device' });
      await db.prepare('UPDATE ref_links SET free_used_at = COALESCE(free_used_at, ?) WHERE address = ? AND device = ?').bind(now, addrKey(b.address), b.device).run();
      return reply(200, pub(await status(b.address)));
    }

    if (url.pathname === '/referral/swap') {
      const r = parseSwapReport(b);
      if (!r.ok) return reply(400, { error: r.error });
      const s = r.value;
      // Échange Solana : rattaché au wallet (adresse EVM) dont l'adresse Solana a été liée par les deux clés, sinon à lui-même.
      const link = s.chain === 'solana' ? await db.prepare('SELECT ref FROM ref_wallets WHERE sol = ?').bind(s.address).first<{ ref: string }>() : null;
      const who = link?.ref ?? s.address;
      const key = addrKey(who);
      if (await db.prepare('SELECT 1 FROM ref_swaps WHERE tx = ?').bind(s.tx).first()) return reply(200, pub(await status(who)));
      const v = await verifySwap(s, env);
      if (v !== 'ok') return reply(v === 'pending' ? 409 : 400, { error: v });
      const before = await status(who, s.usd);
      await db.prepare('INSERT OR IGNORE INTO ref_swaps (tx, address, usd, standard_bps, applied_bps, created_at) VALUES (?, ?, ?, ?, ?, ?)').bind(s.tx, key, s.usd, standardBps, before.bps, now).run();
      // Filleul : volume cumulé, et activation du parrainage au premier passage des 20 $.
      // Seul un swap qui a PAYÉ une commission compte : le premier swap gratuit n'active jamais un ami.
      const credited = before.bps > 0 ? s.usd : 0;
      await db.prepare('UPDATE ref_links SET volume_usd = volume_usd + ?, activated_at = CASE WHEN activated_at IS NULL AND volume_usd + ? >= ? THEN ? ELSE activated_at END WHERE address = ?').bind(credited, credited, ACTIVE_USD, now, key).run();
      return reply(200, { ...pub(await status(who)), lastSavedUsd: Math.round(savedOn(s.usd, standardBps, before.bps) * 100) / 100 });
    }
  } catch {
    return reply(502, { error: 'referral unavailable' });
  }
  return reply(404, { error: 'not found' });
}

/**
 * Le swap existe-t-il, a-t-il réussi, vient-il bien de cette adresse, ET est-ce un
 * swap Kalyx ? Avant, n'importe quelle transaction réussie de l'adresse passait :
 * un simple envoi d'un centime, déclaré « 20 $ », activait un ami.
 *  - EVM : la transaction appelle le contrat LI.FI officiel de ce réseau ;
 *  - Solana : la transaction appelle le programme Jupiter.
 */
async function verifySwap(s: { address: string; chain: 'evm' | 'solana'; chainId: number | null; tx: string }, env: Env): Promise<'ok' | 'pending' | string> {
  const rpc = async (u: string, method: string, params: unknown[]) => {
    const res = await fetch(u, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }) });
    return ((await res.json().catch(() => null)) as { result?: unknown } | null)?.result ?? null;
  };
  if (s.chain === 'evm') {
    // Réseaux de test exclus : un swap gratuit n'active pas un parrainage.
    const slug = Object.keys(ALCHEMY_SLUGS).find((k) => ALCHEMY_SLUGS[k] === s.chainId && !/sepolia|testnet/.test(k));
    if (!slug || !env.ALCHEMY_KEY) return 'unsupported chain';
    const url = `https://${slug}.g.alchemy.com/v2/${env.ALCHEMY_KEY}`;
    const rc = (await rpc(url, 'eth_getTransactionReceipt', [s.tx])) as { status?: string; from?: string; to?: string } | null;
    if (!rc) return 'pending';
    if (rc.status !== '0x1') return 'tx failed';
    if (rc.from?.toLowerCase() !== addrKey(s.address)) return 'not sender';
    const lifi = s.chainId ? lifiContractFor(s.chainId) : null;
    if (!lifi || rc.to?.toLowerCase() !== lifi) return 'not a swap';
    return 'ok';
  }
  if (!env.HELIUS_KEY) return 'unsupported chain';
  const tx = (await rpc(`https://mainnet.helius-rpc.com/?api-key=${env.HELIUS_KEY}`, 'getTransaction', [s.tx, { encoding: 'json', maxSupportedTransactionVersion: 0, commitment: 'confirmed' }])) as {
    meta?: { err?: unknown };
    transaction?: { message?: { accountKeys?: string[] } };
  } | null;
  if (!tx) return 'pending';
  if (tx.meta?.err) return 'tx failed';
  const keys = tx.transaction?.message?.accountKeys ?? [];
  if (keys[0] !== s.address) return 'not sender';
  return keys.includes(JUPITER_PROGRAM) ? 'ok' : 'not a swap';
}

/* ── NFT Kalyx : visuels, métadonnées et frappe autorisée, voir src/nft.ts ─── */
const NFT_ART_BASE = 'https://raw.githubusercontent.com/ahmedsignate2/kalyx-wallet/321e7276736a194c77d6ff973ac89b0aaee0ec8f/assets/nft';
let nftSchemaReady = false;

async function kalyxNft(request: Request, url: URL, env: Env, corsHeaders: Record<string, string>): Promise<Response> {
  const reply = (status: number, body: unknown) => json(status, body, { ...corsHeaders, 'cache-control': 'no-store' });

  // Visuels et métadonnées : publics, immuables, lus par les wallets et explorateurs.
  const asset = url.pathname.match(/^\/kalyx-nft\/(img|meta)\/(launch|ambassador|beta|founder)(-collection)?\.(png|json)$/);
  if (asset && request.method === 'GET') {
    const [, type, kind, coll, ext] = asset as unknown as [string, 'img' | 'meta', NftKind | 'founder', string | undefined, string];
    const cache = { ...corsHeaders, 'cache-control': 'public, max-age=86400' };
    if (type === 'img' && ext === 'png' && !coll) {
      // Visuel figé à un commit du dépôt public (assets/nft) : l'adresse ne change jamais, Cloudflare le garde en cache.
      // Seules les réponses 200 restent en cache : une erreur passagère de GitHub ne doit pas coller.
      const up = await fetch(`${NFT_ART_BASE}/${kind}.png?v=2`, { cf: { cacheEverything: true, cacheTtlByStatus: { '200-299': 86400, '400-599': 0 } } } as RequestInit);
      if (!up.ok) return reply(502, { error: 'image unavailable' });
      return new Response(up.body, { status: 200, headers: { 'content-type': 'image/png', ...cache } });
    }
    if (type === 'meta' && ext === 'json') {
      const image = `${url.origin}/kalyx-nft/img/${kind}.png`;
      const name = coll ? NFT_NAMES[kind].replace('Kalyx · ', 'Kalyx ') : NFT_NAMES[kind];
      const body = { name, symbol: 'KALYX', description: NFT_DESCRIPTIONS[kind], image, external_url: 'https://kalyxwallet.com', attributes: coll ? [] : [{ trait_type: 'Type', value: kind }], properties: { category: 'image', files: [{ uri: image, type: 'image/png' }] } };
      return json(200, body, cache);
    }
    return reply(404, { error: 'not found' });
  }

  const db = env.REF_DB;
  if (!db) return reply(503, { error: 'nft not configured' });
  const ip = request.headers.get('cf-connecting-ip') ?? 'unknown';
  const limiter = request.method === 'POST' ? env.LIMITER_WRITE : env.LIMITER;
  if (limiter) {
    const { success } = await limiter.limit({ key: `nft:${ip}` });
    if (!success) return json(429, { error: 'rate limited' }, { ...corsHeaders, 'retry-after': '10' });
  }
  if (!nftSchemaReady) {
    await db.batch(NFT_SCHEMA.map((q) => db.prepare(q)));
    nftSchemaReady = true;
  }
  const now = Date.now();
  const helius = env.HELIUS_KEY ? `https://mainnet.helius-rpc.com/?api-key=${env.HELIUS_KEY}` : null;
  const solRpc = async (method: string, params: unknown[]) => {
    if (!helius) throw new Error('no rpc');
    const res = await fetch(helius, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }) });
    return ((await res.json().catch(() => null)) as { result?: unknown } | null)?.result ?? null;
  };
  /** Le NFT préparé a-t-il été frappé (compte Core existant) ? */
  const minted = async (assetAddr: string) => {
    const r = (await solRpc('getAccountInfo', [assetAddr, { encoding: 'base64', commitment: 'confirmed' }])) as { value?: { owner?: string } | null } | null;
    return r?.value?.owner === CORE_PROGRAM;
  };
  type Claim = { kind: NftKind; status: string; asset: string; created_at: number; device: string; owner: string };

  /** Droits et réclamations d'un wallet. Une frappe en attente déjà passée on-chain devient « done ». */
  const facts = async (address: string) => {
    const key = addrKey(address);
    const [reg, friends, windowClaims, claims, beta] = await Promise.all([
      db.prepare('SELECT created_at FROM ref_codes WHERE address = ?').bind(key).first<{ created_at: number }>(),
      db.prepare('SELECT COUNT(*) AS n FROM ref_links WHERE referrer = ? AND activated_at IS NOT NULL').bind(key).first<{ n: number }>(),
      db.prepare("SELECT COUNT(*) AS n FROM nft_claims WHERE kind = 'launch' AND in_window = 1 AND (status = 'done' OR created_at > ?)").bind(now - PENDING_MS).first<{ n: number }>(),
      db.prepare('SELECT kind, status, asset, created_at, device, owner FROM nft_claims WHERE address = ?').bind(key).all<Claim>(),
      db.prepare('SELECT code FROM nft_beta WHERE used_by = ?').bind(key).first<{ code: string }>(),
    ]);
    const byKind: Partial<Record<NftKind, Claim>> = {};
    for (const c of claims.results ?? []) {
      if (c.status === 'pending' && now - c.created_at > 15_000 && (await minted(c.asset).catch(() => false))) {
        await db.prepare("UPDATE nft_claims SET status = 'done' WHERE kind = ? AND address = ?").bind(c.kind, key).run();
        c.status = 'done';
      }
      byKind[c.kind] = c;
    }
    const registeredAt = reg?.created_at ?? null;
    const verdicts: Record<NftKind, Verdict> = {
      launch: launchVerdict(registeredAt, windowClaims?.n ?? 0),
      ambassador: ambassadorVerdict(friends?.n ?? 0),
      beta: beta ? 'ok' : 'code',
    };
    return { key, registeredAt, friends: friends?.n ?? 0, windowClaims: windowClaims?.n ?? 0, byKind, verdicts, betaCode: beta?.code ?? null };
  };
  const pub = (f: Awaited<ReturnType<typeof facts>>) => ({
    open: Object.values(COLLECTIONS).every(Boolean) && !!env.NFT_AUTHORITY_KEY,
    launchStart: LAUNCH_START,
    launchLeft: Math.max(0, LAUNCH_CAP - f.windowClaims),
    friends: f.friends,
    nfts: Object.fromEntries(
      (['launch', 'ambassador', 'beta'] as NftKind[]).map((k) => {
        const c = f.byKind[k];
        return [k, { verdict: f.verdicts[k], claimed: c?.status === 'done', asset: c?.status === 'done' ? c.asset : null, pending: c?.status === 'pending' && now - c.created_at < PENDING_MS }];
      }),
    ),
  });

  try {
    if (url.pathname === '/kalyx-nft/status' && request.method === 'GET') {
      const address = url.searchParams.get('address') ?? '';
      if (!isAddress(address)) return reply(400, { error: 'bad address' });
      return reply(200, pub(await facts(address)));
    }
    if (request.method !== 'POST') return reply(405, { error: 'method not allowed' });
    if (Number(request.headers.get('content-length') ?? '0') > 2048) return reply(400, { error: 'bad body' });
    const b = (await request.json().catch(() => null)) as Record<string, unknown> | null;
    if (!b || typeof b !== 'object') return reply(400, { error: 'bad body' });
    if (!isNftKind(b.kind)) return reply(400, { error: 'bad kind' });
    if (!isAddress(b.address)) return reply(400, { error: 'bad address' });
    const kind = b.kind;
    const address = b.address.trim();

    if (url.pathname === '/kalyx-nft/confirm') {
      return reply(200, pub(await facts(address)));
    }

    if (url.pathname === '/kalyx-nft/prepare') {
      if (!isSolAddress(b.owner)) return reply(400, { error: 'bad owner' });
      if (!isDeviceId(b.device)) return reply(400, { error: 'bad device' });
      const owner = b.owner;
      const collection = COLLECTIONS[kind];
      if (!collection || !env.NFT_AUTHORITY_KEY || !helius) return reply(503, { error: 'not open' });

      // Le wallet du parrainage doit être celui qui reçoit : signature EVM, ou la même adresse Solana (elle paie et signe la frappe).
      if (/^0x[0-9a-fA-F]{40}$/.test(address)) {
        if (!env.ALCHEMY_KEY) return reply(503, { error: 'not open' });
        const signer = await recoverSigner(claimMessage(kind, owner), String(b.sig ?? ''), `https://eth-mainnet.g.alchemy.com/v2/${env.ALCHEMY_KEY}`);
        if (signer !== addrKey(address)) return reply(401, { error: 'bad signature' });
      } else if (address !== owner) {
        return reply(400, { error: 'owner mismatch' });
      }

      const f = await facts(address);
      const prev = f.byKind[kind];
      if (prev?.status === 'done') return reply(409, { error: 'claimed' });
      if (prev?.status === 'pending') {
        if (now - prev.created_at < PENDING_MS) return reply(409, { error: 'pending' });
        if (await minted(prev.asset)) {
          await db.prepare("UPDATE nft_claims SET status = 'done' WHERE kind = ? AND address = ?").bind(kind, f.key).run();
          return reply(409, { error: 'claimed' });
        }
      }
      let verdict = f.verdicts[kind];
      let betaCode: string | null = null;
      if (kind === 'beta' && verdict !== 'ok') {
        if (!isBetaCode(b.code)) return reply(403, { error: 'code' });
        const row = await db.prepare('SELECT used_by FROM nft_beta WHERE code = ?').bind(b.code).first<{ used_by: string | null }>();
        if (!row) return reply(404, { error: 'unknown code' });
        if (row.used_by && row.used_by !== f.key) return reply(409, { error: 'code used' });
        verdict = 'ok';
        betaCode = b.code;
      }
      if (verdict !== 'ok') return reply(403, { error: verdict });
      // Un NFT de chaque sorte par téléphone et par adresse Solana : plusieurs wallets ne multiplient pas les NFT.
      if (await db.prepare('SELECT 1 FROM nft_claims WHERE kind = ? AND device = ? AND address <> ?').bind(kind, b.device, f.key).first()) return reply(409, { error: 'device used' });
      if (await db.prepare('SELECT 1 FROM nft_claims WHERE kind = ? AND owner = ? AND address <> ?').bind(kind, owner, f.key).first()) return reply(409, { error: 'owner used' });

      const bh = (await solRpc('getLatestBlockhash', [{ commitment: 'confirmed' }])) as { value?: { blockhash?: string } } | null;
      const blockhash = bh?.value?.blockhash;
      if (!blockhash) return reply(502, { error: 'rpc unavailable' });
      const authority = await importSigner(env.NFT_AUTHORITY_KEY);
      const fresh = await freshSigner();
      const ix = mintIx({ owner, asset: fresh.address, collection, authority: authority.address, name: NFT_NAMES[kind], uri: `${url.origin}/kalyx-nft/meta/${kind}.json` });
      const { message, signers } = compileMessage(owner, [ix], blockhash);
      const tx = serializeTx(message, signers, { [fresh.address]: await sign(fresh.key, message), [authority.address]: await sign(authority.key, message) });

      const inWindow = kind === 'launch' && f.registeredAt !== null && inLaunchWindow(f.registeredAt) ? 1 : 0;
      await db
        .prepare("INSERT OR REPLACE INTO nft_claims (kind, address, owner, device, asset, status, in_window, created_at) VALUES (?, ?, ?, ?, ?, 'pending', ?, ?)")
        .bind(kind, f.key, owner, b.device, fresh.address, inWindow, now)
        .run();
      if (betaCode) await db.prepare('UPDATE nft_beta SET used_by = ? WHERE code = ? AND used_by IS NULL').bind(f.key, betaCode).run();
      return reply(200, { tx: toBase64(tx), asset: fresh.address, collection, authority: authority.address });
    }
  } catch {
    return reply(502, { error: 'nft unavailable' });
  }
  return reply(404, { error: 'not found' });
}


/* ── Notifications push de réception, voir src/push.ts ─────────────────────── */
let pushSchemaReady = false;
async function pushSchema(db: D1Database) {
  if (pushSchemaReady) return;
  await db.batch(PUSH_SCHEMA.map((q) => db.prepare(q)));
  for (const m of PUSH_MIGRATIONS) {
    try {
      await db.prepare(m).run();
    } catch {
      /* déjà appliquée */
    }
  }
  pushSchemaReady = true;
}

const subId = (token: string) => sha256(`kalyx-push:${token}`);

async function pushRoute(request: Request, url: URL, env: Env, ctx: ExecutionContext, corsHeaders: Record<string, string>): Promise<Response> {
  const reply = (status: number, body: unknown) => json(status, body, { ...corsHeaders, 'cache-control': 'no-store' });
  const db = env.REF_DB;
  if (!db) return reply(503, { error: 'push not configured' });
  if (request.method !== 'POST') return reply(405, { error: 'method not allowed' });
  if (await limited(request, env, true, 'push')) return json(429, { error: 'rate limited' }, { ...corsHeaders, 'retry-after': '10' });
  if (Number(request.headers.get('content-length') ?? '0') > 4096) return reply(413, { error: 'body too large' });
  const raw = await request.json().catch(() => null);
  try {
    await pushSchema(db);
    if (url.pathname === '/push/register') {
      const p = parseRegistration(raw);
      if (!p.ok) return reply(400, { error: p.error });
      const { token, lang, watch } = p.value;
      const id = await subId(token);
      await db.prepare('INSERT INTO push_subs (id, token, lang, last_seen) VALUES (?, ?, ?, ?) ON CONFLICT(id) DO UPDATE SET lang = excluded.lang, last_seen = excluded.last_seen').bind(id, token, lang, Date.now()).run();
      // La liste devient exactement celle envoyée : les curseurs des adresses gardées ne bougent pas.
      const stmts = [db.prepare('DELETE FROM push_watch WHERE sub_id = ?').bind(id)];
      const existing = await db.prepare('SELECT chain, address, cursor, since FROM push_watch WHERE sub_id = ?').bind(id).all<{ chain: string; address: string; cursor: string | null; since: number | null }>();
      const cur = new Map((existing.results ?? []).map((r) => [`${r.chain}:${r.address}`, r]));
      const now = Date.now();
      for (const w of watch) {
        const had = cur.get(`${w.chain}:${w.address}`);
        // Adresse déjà suivie : curseur, date d'inscription ET date de dernière vérification restent. Nouvelle : `since` = maintenant.
        stmts.push(db.prepare('INSERT INTO push_watch (sub_id, chain, address, cursor, checked, since) VALUES (?, ?, ?, ?, 0, ?)').bind(id, w.chain, w.address, had?.cursor ?? null, had?.since ?? now));
      }
      await db.batch(stmts);
      const kept = new Set(watch.map((w) => `${w.chain}:${w.address}`));
      const dropped = [...cur.values()].filter((r) => !kept.has(`${r.chain}:${r.address}`));
      ctx.waitUntil(syncHooks(env, db, watch, dropped).catch(() => undefined));
      return reply(200, { ok: true, watching: watch.length });
    }
    if (url.pathname === '/push/unregister') {
      const token = (raw as { token?: unknown } | null)?.token;
      const parsed = parseRegistration({ token, watch: [] });
      if (!parsed.ok) return reply(400, { error: parsed.error });
      const id = await subId(parsed.value.token);
      const had = (await db.prepare('SELECT chain, address FROM push_watch WHERE sub_id = ?').bind(id).all<{ chain: string; address: string }>()).results ?? [];
      await db.batch([db.prepare('DELETE FROM push_watch WHERE sub_id = ?').bind(id), db.prepare('DELETE FROM push_subs WHERE id = ?').bind(id)]);
      ctx.waitUntil(syncHooks(env, db, [], had).catch(() => undefined));
      return reply(200, { ok: true });
    }
  } catch {
    return reply(502, { error: 'push unavailable' });
  }
  return reply(404, { error: 'not found' });
}

type WatchRow = { sub_id: string; chain: string; address: string; cursor: string | null; since: number | null; token: string; lang: string };
/** Adresses vérifiées à chaque passage (les plus anciennement vérifiées d'abord). */
const PUSH_BATCH = 120;

async function runPush(env: Env, ctx: ExecutionContext): Promise<void> {
  const db = env.REF_DB;
  if (!db) return;
  await pushSchema(db);
  const now = Date.now();
  await db.batch([
    db.prepare('DELETE FROM push_subs WHERE last_seen < ?').bind(now - SUB_TTL_MS),
    db.prepare('DELETE FROM push_watch WHERE sub_id NOT IN (SELECT id FROM push_subs)'),
  ]);
  // Réseaux couverts par un webhook : l'interrogation ne sert plus que de rattrapage, bien plus rare.
  const hooked = parseHooks(env.ALCHEMY_HOOKS).map((h) => h.slug);
  if (hooked.length && env.ALCHEMY_NOTIFY_TOKEN) {
    const orphans = (await db.prepare('SELECT h.chain, h.address FROM push_hooked h WHERE NOT EXISTS (SELECT 1 FROM push_watch w WHERE w.chain = h.chain AND w.address = h.address) LIMIT 50').all<{ chain: string; address: string }>()).results ?? [];
    if (orphans.length) await syncHooks(env, db, [], orphans).catch(() => undefined);
  }
  // Rythme : une adresse dont l'app a été ouverte il y a moins de 15 min est vérifiée chaque minute, les autres toutes les 5 min.
  const rows = (await db.prepare(`SELECT w.sub_id, w.chain, w.address, w.cursor, w.since, s.token, s.lang FROM push_watch w JOIN push_subs s ON s.id = w.sub_id WHERE w.checked <= ? - CASE WHEN w.chain IN (${['\'\''].concat(hooked.map(() => '?')).join(',')}) THEN ? WHEN s.last_seen >= ? THEN ? ELSE ? END ORDER BY w.checked ASC LIMIT ?`).bind(now, ...hooked, SAFETY_EVERY_MS, now - ACTIVE_WINDOW_MS, ACTIVE_EVERY_MS, IDLE_EVERY_MS, PUSH_BATCH).all<WatchRow>()).results ?? [];
  if (!rows.length) return;

  const keys = { alchemy: env.ALCHEMY_KEY, helius: env.HELIUS_KEY };
  /** Un appel JSON-RPC ; `null` si injoignable ou quota (mémorisé : on n'insiste pas). */
  const call = async (targets: { url: string; provider: Provider }[], body: string): Promise<unknown | null> => {
    for (const t of targets) {
      if (await quotaHit(t.provider)) continue;
      try {
        const res = await fetch(t.url, { method: 'POST', headers: { 'content-type': 'application/json' }, body });
        const text = await res.text();
        const pause = quotaPause(res.status, res.ok ? '' : text);
        if (pause) {
          rememberQuota(t.provider, pause, ctx);
          continue;
        }
        if (!res.ok) continue;
        return JSON.parse(text);
      } catch {
        /* suivant */
      }
    }
    return null;
  };

  type Out = { row: WatchRow; cursor: string | null; notify: boolean };
  const check = async (row: WatchRow): Promise<Out> => {
    const keep: Out = { row, cursor: row.cursor, notify: false };
    if (row.chain === 'solana-mainnet') {
      const targets = [
        ...(upstreamUrl('helius', 'solana-mainnet', keys) ? [{ url: upstreamUrl('helius', 'solana-mainnet', keys)!, provider: 'helius' as Provider }] : []),
        ...(solanaFallbackUrl(env.ALCHEMY_KEY) ? [{ url: solanaFallbackUrl(env.ALCHEMY_KEY)!, provider: 'alchemy' as Provider }] : []),
      ];
      if (!targets.length) return keep;
      const first = row.cursor == null;
      // Première vérification : les 5 dernières signatures, retenues seulement si postérieures à l'inscription.
      const sigs = parseSolSigs(await call(targets, solSigsBody(row.address, first || row.cursor === '-' ? null : row.cursor, first ? 5 : 10)), first ? row.since ?? now : 0);
      if (first && !sigs.newest) return { ...keep, cursor: '-' };
      if (!sigs.newest) return keep;
      let notify = false;
      for (const sig of sigs.ok.slice(0, 3)) {
        if (solReceived(row.address, await call(targets, solTxBody(sig)))) {
          notify = true;
          break;
        }
      }
      return { row, cursor: sigs.newest, notify };
    }
    if (row.chain === 'btc-mainnet') {
      if (await quotaHit('mempool')) return keep;
      let reply: unknown = null;
      for (const u of btcTxsUrls(row.address)) {
        try {
          const res = await fetch(u, { headers: { accept: 'application/json' } });
          if (res.status === 429) continue;
          if (!res.ok) continue;
          reply = await res.json();
          break;
        } catch {
          /* suivant */
        }
      }
      if (!Array.isArray(reply)) return keep;
      const first = row.cursor == null;
      const r = parseBtcReceived(row.address, reply, first ? [] : row.cursor!.split(',').filter(Boolean), first ? row.since ?? now : 0);
      return { row, cursor: r.seen.join(',') || '-', notify: r.received };
    }
    if (row.chain === 'ton-mainnet') {
      const raw = tonRaw(row.address);
      if (!raw || !env.TONAPI_KEY || (await quotaHit('tonapi'))) return keep;
      let reply: unknown = null;
      try {
        const res = await fetch(tonEventsUrl(row.address), { headers: { authorization: `Bearer ${env.TONAPI_KEY}`, accept: 'application/json' } });
        if (res.status === 429) {
          rememberQuota('tonapi', 60, ctx);
          return keep;
        }
        if (!res.ok) return keep;
        reply = await res.json();
      } catch {
        return keep;
      }
      const first = row.cursor == null;
      // Première vérification : événements postérieurs à l'inscription. Ensuite : postérieurs au curseur.
      const after = first ? Math.floor((row.since ?? now) / 1000) : Number(row.cursor);
      const r = parseTonReceived(raw, reply, after);
      return { row, cursor: String(Math.max(r.newest ?? 0, first ? after : Number(row.cursor))), notify: r.received };
    }
    const url = upstreamUrl('alchemy', row.chain, keys);
    if (!url) return keep;
    const target = [{ url, provider: 'alchemy' as Provider }];
    const head = parseHex(((await call(target, evmHeadBody)) as { result?: unknown } | null)?.result);
    if (head == null) return keep;
    const first = row.cursor == null;
    const from = first ? head - lookbackBlocks(row.chain) : Number(row.cursor) + 1;
    if (!first && !(head >= from)) return keep;
    const t = await call(target, evmTransfersBody(row.address, from));
    if (t == null) return keep;
    return { row, cursor: String(head), notify: countEvmReceived(row.chain, row.address, t, first ? row.since ?? now : 0) > 0 };
  };

  const outs: Out[] = [];
  for (const group of chunk(rows, 6)) outs.push(...(await Promise.all(group.map((r) => check(r).catch(() => ({ row: r, cursor: r.cursor, notify: false } as Out))))));

  await db.batch(outs.map((o) => db.prepare('UPDATE push_watch SET cursor = ?, checked = ? WHERE sub_id = ? AND chain = ? AND address = ?').bind(o.cursor, now, o.row.sub_id, o.row.chain, o.row.address)));

  // Une notification par appareil et par passage, avec les réseaux concernés.
  const per = new Map<string, { lang: string; chains: string[] }>();
  for (const o of outs) {
    if (!o.notify) continue;
    const cur = per.get(o.row.token) ?? { lang: o.row.lang, chains: [] };
    cur.chains.push(o.row.chain);
    per.set(o.row.token, cur);
  }
  await sendPush(db, [...per.entries()].map(([token, v]) => receivedMessage(token, v.lang, v.chains)));
}

/** Envoi par lots via Expo ; un jeton que l'appareil ne reconnaît plus est oublié. */
async function sendPush(db: D1Database, messages: PushMessage[]): Promise<void> {
  for (const batch of chunk(messages, 100)) {
    try {
      const res = await fetch(EXPO_PUSH_URL, { method: 'POST', headers: { accept: 'application/json', 'content-type': 'application/json' }, body: JSON.stringify(batch) });
      const dead = deadTokens(batch, await res.json().catch(() => null));
      for (const token of dead) {
        const id = await subId(token);
        await db.batch([db.prepare('DELETE FROM push_watch WHERE sub_id = ?').bind(id), db.prepare('DELETE FROM push_subs WHERE id = ?').bind(id)]);
      }
    } catch {
      /* la prochaine fois : le curseur a déjà avancé, ce transfert ne sera pas renotifié */
    }
  }
}

/* ── Webhooks Alchemy : réception immédiate, voir src/alchemyHook.ts ───────── */

/**
 * Tient la liste d'adresses des webhooks à jour. Ajout : seulement les adresses pas encore présentes, noté en base une
 * fois l'appel réussi. Retrait : seulement si plus aucun appareil ne suit l'adresse. Sans webhook configuré, ne fait rien.
 */
async function syncHooks(env: Env, db: D1Database, adds: { chain: string; address: string }[], removes: { chain: string; address: string }[]): Promise<void> {
  const hooks = new Map(parseHooks(env.ALCHEMY_HOOKS).map((h) => [h.slug, h]));
  const token = env.ALCHEMY_NOTIFY_TOKEN;
  if (!hooks.size || !token) return;
  await pushSchema(db);
  const patch = async (id: string, add: string[], remove: string[]): Promise<boolean> => {
    try {
      const res = await fetch(UPDATE_ADDRESSES_URL, { method: 'PATCH', headers: { 'content-type': 'application/json', 'x-alchemy-token': token }, body: updateAddressesBody(id, add, remove) });
      return res.ok;
    } catch {
      return false;
    }
  };
  const addBy = new Map<string, string[]>();
  for (const a of adds) {
    if (!hooks.has(a.chain)) continue;
    const there = await db.prepare('SELECT 1 AS x FROM push_hooked WHERE chain = ? AND address = ?').bind(a.chain, a.address).first();
    if (!there) addBy.set(a.chain, [...(addBy.get(a.chain) ?? []), a.address]);
  }
  for (const [chain, list] of addBy) {
    for (const part of chunk(list, 100)) {
      if (await patch(hooks.get(chain)!.id, part, [])) await db.batch(part.map((address) => db.prepare('INSERT OR IGNORE INTO push_hooked (chain, address) VALUES (?, ?)').bind(chain, address)));
    }
  }
  for (const r of removes) {
    if (!hooks.has(r.chain)) continue;
    const still = await db.prepare('SELECT 1 AS x FROM push_watch WHERE chain = ? AND address = ? LIMIT 1').bind(r.chain, r.address).first();
    if (still) continue;
    if (await patch(hooks.get(r.chain)!.id, [], [r.address])) await db.prepare('DELETE FROM push_hooked WHERE chain = ? AND address = ?').bind(r.chain, r.address).run();
  }
}

/** POST d'Alchemy : transferts d'un bloc. Signature vérifiée avant tout, puis une notification par appareil concerné. */
async function alchemyHook(request: Request, env: Env, _ctx: ExecutionContext): Promise<Response> {
  const reply = (status: number, body: unknown) => json(status, body, { 'cache-control': 'no-store' });
  if (request.method !== 'POST') return reply(405, { error: 'method not allowed' });
  const hooks = parseHooks(env.ALCHEMY_HOOKS);
  const db = env.REF_DB;
  if (!db || !hooks.length) return reply(503, { error: 'hook not configured' });
  if (Number(request.headers.get('content-length') ?? '0') > MAX_HOOK_BYTES) return reply(413, { error: 'body too large' });
  const text = await request.text();
  if (text.length > MAX_HOOK_BYTES) return reply(413, { error: 'body too large' });
  let payload: unknown;
  try {
    payload = JSON.parse(text);
  } catch {
    return reply(400, { error: 'bad body' });
  }
  const hook = hooks.find((h) => h.id === hookIdOf(payload));
  if (!hook || !(await verifyHook(text, request.headers.get('x-alchemy-signature'), hook.key))) return reply(401, { error: 'bad signature' });
  const { block, to } = parseHookReceipts(hook.slug, payload);
  if (!to.length) return reply(200, { ok: true, notified: 0 });
  try {
    await pushSchema(db);
    const now = Date.now();
    const per = new Map<string, { lang: string; chains: string[] }>();
    const moves: D1PreparedStatement[] = [];
    for (const part of chunk(to.slice(0, 200), 50)) {
      const rows = (await db.prepare(`SELECT w.sub_id, w.address, w.cursor, s.token, s.lang FROM push_watch w JOIN push_subs s ON s.id = w.sub_id WHERE w.chain = ? AND w.address IN (${part.map(() => '?').join(',')})`).bind(hook.slug, ...part).all<{ sub_id: string; address: string; cursor: string | null; token: string; lang: string }>()).results ?? [];
      for (const r of rows) {
        const n = block == null ? { cursor: r.cursor, fresh: true } : nextCursor(r.cursor, block);
        if (!n.fresh) continue;
        const cur = per.get(r.token) ?? { lang: r.lang, chains: [] };
        if (!cur.chains.includes(hook.slug)) cur.chains.push(hook.slug);
        per.set(r.token, cur);
        moves.push(db.prepare('UPDATE push_watch SET cursor = ?, checked = ? WHERE sub_id = ? AND chain = ? AND address = ?').bind(n.cursor, now, r.sub_id, hook.slug, r.address));
      }
    }
    // Le curseur avance AVANT l'envoi : un transfert notifié ici ne l'est pas une seconde fois par l'interrogation.
    for (const part of chunk(moves, 50)) await db.batch(part);
    await sendPush(db, [...per.entries()].map(([t, v]) => receivedMessage(t, v.lang, v.chains)));
    return reply(200, { ok: true, notified: per.size });
  } catch {
    return reply(502, { error: 'hook unavailable' });
  }
}

/* ── Accord partenaire : inscription par code à usage unique, voir src/partnerEnroll.ts ──────────────── */

const PARTNER_NETWORKS = ['eth-mainnet', 'base-mainnet', 'bnb-mainnet', 'polygon-mainnet', 'arb-mainnet', 'opt-mainnet', 'avax-mainnet'];

async function partnerRoute(request: Request, url: URL, env: Env, corsHeaders: Record<string, string>): Promise<Response> {
  const reply = (status: number, body: unknown) => json(status, body, { ...corsHeaders, 'cache-control': 'no-store' });
  const db = env.REF_DB;
  if (!db || !env.ALCHEMY_KEY) return reply(503, { error: 'not configured' });
  if (url.pathname !== '/partner/enroll') return reply(404, { error: 'not found' });
  if (request.method !== 'POST') return reply(405, { error: 'method not allowed' });
  const ip = request.headers.get('cf-connecting-ip') ?? 'unknown';
  if (env.LIMITER_WRITE) {
    const { success } = await env.LIMITER_WRITE.limit({ key: `partner:${ip}` });
    if (!success) return json(429, { error: 'rate limited' }, { ...corsHeaders, 'retry-after': '10' });
  }
  if (Number(request.headers.get('content-length') ?? '0') > 2048) return reply(413, { error: 'body too large' });
  const now = Date.now();
  const who = await sha256(`kalyx-partner-ip:${ip}`);
  try {
    await db.batch(PARTNER_SCHEMA.map((q) => db.prepare(q)));
    await db.prepare('DELETE FROM partner_attempts WHERE at < ?').bind(now - 3_600_000).run();
    const failed = await db.prepare('SELECT COUNT(*) AS n FROM partner_attempts WHERE who = ? AND at > ?').bind(who, now - 3_600_000).first<{ n: number }>();
    if ((failed?.n ?? 0) >= MAX_FAILED_PER_HOUR) return json(429, { error: 'too many attempts' }, { ...corsHeaders, 'retry-after': '600' });
    /** Toute réponse d'échec est comptée : un code ne se devine pas par essais successifs. */
    const refuse = async (status: number, error: string) => {
      await db.prepare('INSERT INTO partner_attempts (who, at) VALUES (?, ?)').bind(who, now).run();
      return reply(status, { error });
    };
    const p = parseEnroll(await request.json().catch(() => null));
    if (!p.ok) return refuse(400, p.error);
    const { code, address, device, sig } = p.value;
    const hash = await partnerCodeHash(code);
    const row = await db.prepare('SELECT status, expires_at FROM partner_deals WHERE code_hash = ?').bind(hash).first<{ status: string; expires_at: number }>();
    const verdict = enrollVerdict(row, now);
    if (verdict !== 'ok') return refuse(verdict === 'unknown' ? 404 : 409, verdict === 'unknown' ? 'unknown code' : `code ${verdict}`);
    // 1) La clé du wallet a bien signé ce code, ce wallet et cet appareil.
    const signer = await recoverSigner(enrollMessage(code, address, device), sig, `https://eth-mainnet.g.alchemy.com/v2/${env.ALCHEMY_KEY}`);
    if (signer !== address) return refuse(400, 'bad signature');
    // 2) Wallet neuf : aucune transaction sortante, jamais, sur aucun des 7 réseaux. Réseau muet = refus.
    const nonces = await Promise.all(
      PARTNER_NETWORKS.map(async (slug) => {
        const u = upstreamUrl('alchemy', slug, { alchemy: env.ALCHEMY_KEY });
        if (!u) return null;
        try {
          const res = await fetch(u, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'eth_getTransactionCount', params: [address, 'latest'] }) });
          return parseHex(((await res.json().catch(() => null)) as { result?: unknown } | null)?.result);
        } catch {
          return null;
        }
      }),
    );
    if (!walletIsFresh(nonces, PARTNER_NETWORKS.length)) return refuse(409, 'wallet not new');
    // 3) Ni déjà filleul, ni déjà lié à un autre accord.
    if (await db.prepare('SELECT 1 FROM ref_links WHERE address = ?').bind(address).first()) return refuse(409, 'already referred');
    if (await db.prepare('SELECT 1 FROM partner_deals WHERE partner = ?').bind(address).first()) return refuse(409, 'already enrolled');
    // 4) Le code est brûlé en une seule opération : deux demandes en même temps ne peuvent pas toutes deux réussir.
    const claim = await db.prepare("UPDATE partner_deals SET status = 'used', partner = ?, device = ?, enrolled_at = ? WHERE code_hash = ? AND status = 'open' AND expires_at > ?").bind(address, device, now, hash, now).run();
    if ((claim.meta?.changes ?? 0) !== 1) return refuse(409, 'code used');
    await db.batch([
      db.prepare('INSERT OR IGNORE INTO ref_codes (code, address, created_at) VALUES (?, ?, ?)').bind(await codeFor(address), addrKey(address), now),
      db.prepare('INSERT OR IGNORE INTO ref_devices (address, device, first_seen) VALUES (?, ?, ?)').bind(addrKey(address), device, now),
    ]);
    const w = dealWindow(now);
    return reply(200, { ok: true, code: await codeFor(address), startMs: w.startMs, endMs: w.endMs });
  } catch {
    return reply(502, { error: 'partner unavailable' });
  }
}


/* ── Recherche web de l'assistant (Tavily), voir src/search.ts ─────────────── */
let searchSchemaReady = false;
const searchInflight = new Map<string, Promise<Response>>();

async function searchRoute(request: Request, env: Env, ctx: ExecutionContext, corsHeaders: Record<string, string>): Promise<Response> {
  const reply = (status: number, body: unknown, extra: Record<string, string> = {}) => json(status, body, { ...corsHeaders, 'cache-control': 'no-store', ...extra });
  if (request.method !== 'POST') return reply(405, { error: 'method not allowed' });
  const db = env.REF_DB;
  if (!db) return reply(503, { error: 'not configured', reason: 'quota' });
  if (Number(request.headers.get('content-length') ?? '0') > 1024) return reply(413, { error: 'body too large' });
  const ip = request.headers.get('cf-connecting-ip') ?? 'unknown';
  if (env.LIMITER) {
    const { success } = await env.LIMITER.limit({ key: `search:${ip}` });
    if (!success) return reply(429, { error: 'rate limited', reason: 'device_limit' }, { 'retry-after': '10' });
  }
  const req = parseSearchRequest(await request.json().catch(() => null));
  if (!req) return reply(400, { error: 'bad query' });
  if (!searchSchemaReady) {
    await db.batch(SEARCH_SCHEMA.map((q) => db.prepare(q)));
    for (const m of SEARCH_MIGRATIONS) {
      try {
        await db.prepare(m).run();
      } catch {
        /* déjà appliquée */
      }
    }
    searchSchemaReady = true;
  }
  const now = Date.now();
  const key = await sha256(`search:${normalizeQuery(req.q)}`);

  // 1. Cache : la même question ne coûte rien et ne compte pas dans les limites.
  const hit = await db.prepare('SELECT body FROM search_cache WHERE key = ? AND expires > ?').bind(key, now).first<{ body: string }>();
  if (hit) return reply(200, { ...JSON.parse(hit.body), cached: true });
  // Recherche PROCHE déjà payée (l'assistant ne formule pas deux fois pareil : « bitcoin baisse » / « BTC chute décembre »).
  const words = queryWords(req.q);
  const news = isNewsQuery(req.q);
  const recent = await db.prepare('SELECT body, words, news FROM search_cache WHERE expires > ? ORDER BY expires DESC LIMIT 300').bind(now).all<{ body: string; words: string | null; news: number | null }>();
  const near = closestCached(words, news, recent.results ?? []);
  if (near) return reply(200, { ...JSON.parse(near.body), cached: true });

  // 2. Limites : appareil (IP hachée + identifiant d'appareil haché), global du jour, quota Tavily.
  const day = dayOf(now);
  const deviceHeader = request.headers.get('x-kalyx-device') ?? '';
  const who = await sha256(`kalyx-search:${ip}:${/^[A-Za-z0-9-]{16,64}$/.test(deviceHeader) ? deviceHeader : ''}`);
  const counts = await db.prepare('SELECT who, n FROM search_usage WHERE day = ? AND who IN (?, ?)').bind(day, who, '*').all<{ who: string; n: number }>();
  const count = (w: string) => counts.results?.find((r) => r.who === w)?.n ?? 0;
  const globalMax = Number(env.SEARCH_DAILY_MAX) > 0 ? Number(env.SEARCH_DAILY_MAX) : SEARCH_GLOBAL_PER_DAY;
  const limit = limitVerdict(count(who), count('*'), globalMax, await quotaHit('tavily'));
  if (limit) return reply(429, { error: 'search limit', reason: limit });

  // 3. Tavily. Requêtes identiques simultanées : un seul appel.
  let pending = searchInflight.get(key);
  if (!pending) {
    pending = fetch(TAVILY_SEARCH_URL, {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...(env.TAVILY_KEY ? { authorization: `Bearer ${env.TAVILY_KEY}` } : { 'x-tavily-access-mode': 'keyless' }) },
      body: JSON.stringify(tavilyBody(req)),
    });
    searchInflight.set(key, pending);
    pending.finally(() => searchInflight.delete(key)).catch(() => {});
  }
  let res: Response;
  try {
    res = (await pending).clone();
  } catch {
    return reply(502, { error: 'search unavailable', reason: 'quota' });
  }
  const pause = quotaSeconds(res.status, res.headers.get('retry-after'));
  if (pause) {
    rememberQuota('tavily', pause, ctx);
    return reply(429, { error: 'search limit', reason: 'quota' });
  }
  if (!res.ok) return reply(502, { error: 'search unavailable', reason: 'quota' });
  const trimmed = trimTavily(await res.json().catch(() => null));
  if (!trimmed) return reply(502, { error: 'search unavailable', reason: 'quota' });

  const ttl = news ? NEWS_TTL_S : GENERAL_TTL_S;
  const upsert = 'INSERT INTO search_usage (day, who, n) VALUES (?, ?, 1) ON CONFLICT (day, who) DO UPDATE SET n = n + 1';
  ctx.waitUntil(db.batch([
    db.prepare('INSERT OR REPLACE INTO search_cache (key, body, expires, words, news) VALUES (?, ?, ?, ?, ?)').bind(key, JSON.stringify(trimmed), now + ttl * 1000, words.join(' '), news ? 1 : 0),
    db.prepare(upsert).bind(day, who),
    db.prepare(upsert).bind(day, '*'),
    // Ménage : caches expirés et compteurs de plus de 2 jours.
    db.prepare('DELETE FROM search_cache WHERE expires < ?').bind(now - 86_400_000),
    db.prepare('DELETE FROM search_usage WHERE day < ?').bind(dayOf(now - 2 * 86_400_000)),
  ]).then(() => undefined).catch(() => undefined));
  return reply(200, { ...trimmed, cached: false });
}
