# Kalyx Telegram bot (Cloudflare Worker)

The entry point to the Mini App and a market copilot inside Telegram. **It
never touches keys**: it only holds the bot token and, in its database,
Telegram IDs, their language and their price alerts. Every action (send, swap)
happens in the Mini App, signed on the phone.

## Commands
| Command | Purpose |
|---|---|
| `/start` | First launch: language choice (15 languages, buttons), then welcome + Mini App button + install the app |
| `/lang` | Change language (saved in D1) |
| `/app` (`/wallet`) | Opens `app.kalyxwallet.com` inside Telegram (`web_app` button) |
| `/site` (`/web`) | Official website, Android download, support |
| `/price eth` | CoinGecko price (60 s cache) |
| `/gas` | Ethereum / Base / Arbitrum / Polygon / BNB gas + Solana priority fee (30 s cache) |
| `/scan 0x…` | GoPlus report: honeypot, taxes, owner rights |
| `/alert eth 3000` | Sets a price alert (5-minute cron). Limit: 20 open alerts per person |
| `/alerts` (`/unalert`) | Lists alerts, one button per alert to delete it (+ "delete all") |
| `/help` | Non-custodial model, what the bot will never ask for |

Replies in the app's 15 languages (fr, en, es, pt, de, it, nl, pl, tr, ru, ar, hi, zh, ja, ko): the language chosen at `/start`, otherwise Telegram's, otherwise English.

## Security
- Telegram webhook authenticated by `X-Telegram-Bot-Api-Secret-Token` (constant-time comparison).
- Messages in `parse_mode: HTML` with systematic escaping (never Markdown: an address or a username can't inject formatting).
- Rate limiting by Cloudflare's built-in limiters (`wrangler.toml`, no KV writes): 20 messages / minute per person, 5 scans / minute per person, 30 scans / minute for the whole bot (public GoPlus).
- No API key: prices, gas and scans go through free public services (CoinGecko, DefiLlama, Binance, publicnode and Solana RPCs, GoPlus), with a 60 s cache. Nothing to exhaust or to be billed for.
- KV or limiter unavailable (outage, free quota of 1,000 writes / day reached): the bot keeps answering, without cache.
- Alert deletion authorized by the `telegram_id` in the `WHERE` clause: a guessed ID gives access to nothing.
- At most 20 open alerts per person: the cron re-reads every alert every 5 minutes.
- No sensitive data in the database (see `schema.sql`).

## Deployment
```bash
cd bot && npm install
wrangler login
wrangler d1 create kalyx-bot          # → paste database_id into wrangler.toml
wrangler kv namespace create CACHE    # → paste the id into wrangler.toml
npm run db:init
wrangler secret put BOT_TOKEN         # token given by @BotFather
wrangler secret put WEBHOOK_SECRET    # long random string (openssl rand -hex 32)
npm run deploy
BOT_TOKEN=… WEBHOOK_SECRET=… WORKER_URL=https://kalyx-telegram-bot.<account>.workers.dev bash scripts/setup.sh
```

With **@BotFather**: `/newbot`, then `/setdomain` → `app.kalyxwallet.com` (required for `web_app` buttons), and a short description. The Menu button is set by `setup.sh`.

## Development
`npm run dev` (wrangler dev), then expose it with `cloudflared tunnel` to test the webhook.
`npm run typecheck`.
