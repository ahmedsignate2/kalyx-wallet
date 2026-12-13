# kalyx-ton-proxy — Kalyx relay

A Cloudflare Worker that acts as a relay for the app, the extension and the website. API keys
stay here, on the server — never in the app, where every user would share them.
It covers:

- **TonAPI** (below), Alchemy / Helius **RPC**, keyed **REST APIs** (CoinGecko, LI.FI,
  Relay.link, Etherscan, Helius);
- card **purchases** (Stripe, MoonPay);
- **referrals**, the **partner agreement** and the Kalyx NFT (D1 database `REF_DB`);
- incoming-payment **notifications** (Expo Push, Alchemy webhooks, a scheduled task every minute).

```
GET/POST https://<worker>/<mainnet|testnet>/v2/…   → TonAPI (allow list)
GET      https://<worker>/health                    → { ok: true }
```

## Security
- **Allow list** (`src/routes.ts`): 10 routes, the ones the app needs, taken
  from TonAPI. Everything else → 404. Unknown or out-of-range parameters → 400. This
  is not an open proxy: the key cannot be used for anything else.
- **POST**: `{ boc }` only, re-serialized, 64 KB maximum.
- **Rate limit** per IP (Cloudflare rate limiters): reads 30 / 10 s, sends 10 / 60 s.
- **Edge cache**: rates 60 s, token metadata 300 s, an address's state /
  jettons / history 10 s. **Never** the seqno (a stale seqno makes the next send
  fail), transaction tracking or sends.
- **TonAPI quota**: it is global to the key (1 request/s on the free plan). A read
  that gets a 429 is retried once; a **broadcast** that gets a 429 or fails goes through
  TON Center — same BOC, no visible failure. For real traffic: the Lite plan.
- Allowed **web origins** in `wrangler.toml`; the native app sends no Origin.
- **No logs**: no address, no message, no IP. No TonAPI header is forwarded.

## Deployment
```bash
cd ton-proxy
npm install
npx wrangler login                 # once
npx wrangler secret put TONAPI_KEY # paste the TonAPI key (never in a file)
npx wrangler deploy
curl https://kalyx-ton-proxy.<your-subdomain>.workers.dev/health
```

## Tests
```bash
npm test        # allow list and POST bodies (node --test)
npm run typecheck
```

## Buying crypto (MoonPay)

The same worker signs the MoonPay widget URLs: the **secret key** stays here.

```
GET  /moonpay/currencies                → currencies and assets (1 h cache)
GET  /moonpay/quote?currencyCode=eth&baseCurrencyCode=eur&baseCurrencyAmount=100
POST /moonpay/url  { currencyCode, walletAddress, baseCurrencyCode, baseCurrencyAmount, paymentMethod, theme }
                                         → signed { url }
```
- The worker **builds** the URL (closed list of validated parameters): it is not an open signer.
- The URL is bound to the device's IP (`allowedIpAddress`, required by MoonPay in production).
- No commission parameter: Kalyx adds no fee.
- Signature checked against the official test vector (`src/moonpay.test.ts`).

### Test mode (sandbox)
```bash
# 1. wrangler.toml: MOONPAY_ENV = "sandbox" and MOONPAY_PUBLISHABLE_KEY = "pk_test_…"
# 2. the test secret key, never in a file:
npx wrangler secret put MOONPAY_SECRET_KEY      # sk_test_…
npx wrangler deploy
curl https://kalyx-ton-proxy.<your-subdomain>.workers.dev/moonpay/currencies | head -c 300
```
Test cards: https://dev.moonpay.com/widget/sandbox-testing — never outside the sandbox.

### Production
`MOONPAY_ENV = "production"`, `pk_live_…`, `wrangler secret put MOONPAY_SECRET_KEY` (sk_live_…).
A test key with `production` (or the reverse) is rejected outright.
Add `kalyxwallet.com` to the allowed domains in the MoonPay dashboard.

## RPC relay (Alchemy, Helius) — no key in the app or the extension

```
POST /rpc/alchemy/<network>  → Alchemy (JSON-RPC, allow-listed methods, batches ≤ 25)
POST /rpc/helius             → Helius (Solana, allow-listed methods)
POST /v1/erc20  { address, chains: [networks] } → ERC-20 tokens, 8 networks per request
GET  /nft/<network>/<getNFTsForOwner|computeRarity|getFloorPrice>?…  → NFTs (allow-listed parameters)
POST /v1/prices { tokens: [{ chain, address }] } → Alchemy prices, 25 tokens, kept 1 min
```
- **Solana**: `/rpc/helius` automatically falls back to Alchemy Solana if Helius is saturated or not configured.
- **Networks**: before serving an Alchemy network, the Worker checks `eth_chainId` (remembered for 1 day).

**Saving quota**, to stay within the free plans:
- **One request for all networks** (`/v1/erc20`) instead of one per network; response kept 30 s.
- **Edge cache**: token metadata 1 day (shared by everyone).
- **Remembered quota**: if Alchemy or Helius answers "quota" (429, monthly capacity),
  the Worker remembers it (1 min for a rate limit, 1 h for exhausted capacity) and immediately
  answers `503 { error: "quota" }` with `retry-after`, without calling the provider again.
- **Client side**: on that 503, or if the Worker itself exceeds its quota, the app and
  the extension pause the relay and switch to their FREE fallbacks
  (public nodes, main tokens read directly). Nothing breaks.
- Calls that need no key (native balances, DefiLlama prices, LI.FI token
  list…) do NOT go through the relay: they go straight from the device, without counting against the quota.

## Keyed REST API relay (CoinGecko, LI.FI, Relay.link, Etherscan, Helius)

Allow-listed paths and parameters (`src/apis.ts`): this is not an open proxy;
an unknown parameter (including `apikey`, `x_cg_pro_api_key`…) is rejected with a 400.

```
GET  /cg/api/v3/<simple/price|simple/token_price/…|coins/<id>|coins/<id>/market_chart|coins/markets|search|search/trending>
GET  /lifi/v1/<quote|tokens|status>                      (quotes never cached)
POST /relaylink/quote                                     (JSON body ≤ 16 KB)
GET  /etherscan/v2/api?module=account&action=<txlist|tokentx|txlistinternal|tokennfttx>&…
GET  /helius/v0/addresses/<address>/<transactions|names>
POST /helius/v0/transactions/simulate                     (JSON body ≤ 64 KB)
```
- **Shared cache** by normalized path (prices 1 min, markets 2 min, charts 5 min,
  token lists 1 h, histories 10-15 s); quota remembered **per service**.
- Etherscan answers 200 even on error: those responses are never kept.
- **Coalesced requests**: identical simultaneous requests trigger only ONE
  call to the provider, shared by all clients.
- **Backup copy**: if the provider goes down (quota, outage, key rejected), the 503
  includes the last REAL response (`x-kalyx-stale: 1`), with a bounded age: prices 10 min,
  markets 1 h, charts and coin pages 6 h, token lists and searches 1 day,
  histories 1 h. Never for a quote or a simulation.

**Fallback order seen by the device**: relay (shared cache) → backup provider
on the relay side (Helius → Alchemy Solana) → direct keyless call from the device
(CoinGecko, LI.FI) → the relay's backup copy → Blockscout explorers and public
nodes (history, balances). Data is always real, at worst dated.
- Client side: a local `EXPO_PUBLIC_*` key keeps the direct call (as before);
  without a key, the relay; relay saturated → keyless public access (CoinGecko, LI.FI,
  keyless Etherscan → Blockscout explorers; Helius → RPC signatures).

```bash
npx wrangler secret put ALCHEMY_KEY      # Alchemy key
npx wrangler secret put HELIUS_KEY       # Helius key
npx wrangler secret put ETHERSCAN_KEY    # Etherscan key (V2, all networks)
npx wrangler secret put LIFI_KEY         # LI.FI key
npx wrangler secret put COINGECKO_KEY    # CoinGecko "Demo" key (optional: without it, each device calls CoinGecko itself)
npx wrangler secret put RELAY_LINK_KEY   # Relay.link key (without it: no Relay quotes)
npx wrangler deploy
```
`ALLOWED_EXTENSIONS` (wrangler.toml): `*` during the beta, then the store ID.

If a LI.FI or Relay.link key is rejected (401/403), the relay retries **without a key**:
quotes still work, at a lower rate.

## Referrals and partner agreement

```
GET  /referral/status | /referral/code       a wallet's status and code
POST /referral/register | redeem | link | consume | swap
POST /partner/enroll                          partner enrollment (single-use code)
POST /push/register | /push/unregister        the device's Expo Push token
POST /hook/alchemy                            Alchemy webhook (signature verified)
POST /search  { q, lang }                     assistant web search (Tavily)
```

- Every write is signed by the wallet's key; never the same device, never your own
  address, no loops, at most 5 new referrals per day.
- **Partner agreement**: single-use code, enrollment on a new wallet, EVM and Solana
  addresses linked by both keys (`/referral/link`).
- **End-of-month statement**: export the database (queries in
  [scripts/partnerExport.md](scripts/partnerExport.md)), then
  `node --experimental-strip-types scripts/partnerChain.ts export.json output.json`.
  The statement only counts commission that **arrived on-chain** (Solana, Base, Polygon,
  BNB Chain via public nodes; Ethereum and Arbitrum via Etherscan). The rest (Optimism,
  commission in SOL or ETH, swap not found) is listed as "to check by hand" and
  never counted. The payout never exceeds the agreed share of what arrived, nor the
  cap.

Additional secrets: `ALCHEMY_HOOKS` and `ALCHEMY_NOTIFY_TOKEN` (notifications),
`STRIPE_SECRET_KEY`, `MOONPAY_*`, `NFT_AUTHORITY_KEY`.

## Assistant web search (Tavily)

`POST /search { q, lang }` (optional `x-kalyx-device` header). Order: **D1 cache** (the same question, words
in any order, accents and punctuation ignored, costs nothing: 2 h for news, 24 h otherwise; a CLOSE search already made, 60 % of words in common after synonyms, too)
→ **15 searches per device per day** → **30 per day for all of Kalyx** (`SEARCH_DAILY_MAX`) → Tavily
quota (432/433/429 remembered) → Tavily. A reached limit answers 429 with `reason`
(`device_limit`, `daily_limit`, `quota`): the app switches to the AI provider's search (Anthropic, OpenRouter),
otherwise to DuckDuckGo + Wikipedia.

```bash
npx wrangler secret put TAVILY_KEY   # optional: without a key, Tavily's more limited "keyless" access
```
