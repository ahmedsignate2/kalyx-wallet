# 🔐 Kalyx Wallet

### Secure. Non-custodial. Multi-chain.

[![CI](https://github.com/ahmedsignate2/kalyx-wallet/actions/workflows/ci.yml/badge.svg)](https://github.com/ahmedsignate2/kalyx-wallet/actions/workflows/ci.yml)
[![CodeQL](https://github.com/ahmedsignate2/kalyx-wallet/actions/workflows/codeql.yml/badge.svg)](https://github.com/ahmedsignate2/kalyx-wallet/actions/workflows/codeql.yml)
[![OpenSSF Scorecard](https://api.scorecard.dev/projects/github.com/ahmedsignate2/kalyx-wallet/badge)](https://scorecard.dev/viewer/?uri=github.com/ahmedsignate2/kalyx-wallet)
![Open beta](https://img.shields.io/badge/status-open%20beta-DDB565)
![Non-custodial](https://img.shields.io/badge/keys-non--custodial-2ea44f)
![61 networks](https://img.shields.io/badge/networks-61-5B8CFF)
![15 languages](https://img.shields.io/badge/languages-15-informational)
![No independent audit](https://img.shields.io/badge/security%20audit-none%20yet-orange)
[![License: proprietary, source-available](https://img.shields.io/badge/license-proprietary%20%C2%B7%20source--available-lightgrey)](LICENSE)
[![Security policy](https://img.shields.io/badge/security-policy-critical)](SECURITY.md)
[![Vulnerability disclosure program](https://img.shields.io/badge/VDP-open-494649)](docs/security/VDP.md)
[![Sponsor](https://img.shields.io/badge/sponsor-GitHub%20Sponsors-ea4aaa)](https://github.com/sponsors/ahmedsignate2)

Kalyx Wallet is a **non-custodial crypto wallet** for Android, with a **browser extension** (beta), a **web dashboard**, a **Telegram mini-app** and a **Telegram bot**. It is built with **React Native, Expo and TypeScript** (the extension: TypeScript, WXT, Manifest V3).

Keys are generated and kept **on the device where you create them (your phone, or your computer with the extension) and nowhere else**. Kalyx has no custody server, no account and no telemetry. The web and Telegram never sign: every operation is approved on the phone. The extension can also run **without any key** (companion mode): it relays every signature to the phone app.

> 🚀 **Open beta.** The app is usable and free, and your feedback shapes what comes next:
> Telegram [@kalyxntw](https://t.me/kalyxntw) · X [@kalyxntw](https://x.com/kalyxntw) · support@kalyxwallet.com
>
> ⚠️ Kalyx has **not had an independent security audit** and is built by a single person. Don't keep amounts in it that you can't afford to lose.

| | |
|---|---|
| 📲 **Download (Android)** | [kalyxwallet.com/download](https://kalyxwallet.com/download): APK + SHA-256 checksum on [kalyx-wallet-release](https://github.com/ahmedsignate2/kalyx-wallet-release/releases/latest) |
| 🧩 **Browser extension (beta)** | Chrome, Edge, Brave: full wallet (keys encrypted on the computer) or **companion mode** (keys stay on the phone, every signature approved in the app). EVM, Solana, Bitcoin, TON. |
| 🖥️ **Web dashboard** | [app.kalyxwallet.com](https://app.kalyxwallet.com): the same interface as the extension, linked to the phone by QR code (WalletConnect). No keys, no password. |
| ✈️ **Telegram** | Mini-app (the web dashboard) + bot: prices, gas, token scan, price alerts |
| 🌐 **Website** | [kalyxwallet.com](https://kalyxwallet.com): FAQ, privacy, terms, legal notice |

---

## 📱 Preview

| Home | Market | Swap | Earn |
| :---: | :---: | :---: | :---: |
| <img src="docs/screenshots/02-home.jpg" width="190" /> | <img src="docs/screenshots/03-market.jpg" width="190" /> | <img src="docs/screenshots/04-swap.jpg" width="190" /> | <img src="docs/screenshots/09-earn.jpg" width="190" /> |

| Security | Duress code | Allowlist | Approvals |
| :---: | :---: | :---: | :---: |
| <img src="docs/screenshots/10-security.jpg" width="190" /> | <img src="docs/screenshots/11-duress.jpg" width="190" /> | <img src="docs/screenshots/12-whitelist.jpg" width="190" /> | <img src="docs/screenshots/13-approvals.jpg" width="190" /> |

| Welcome | Send | Explore | Settings |
| :---: | :---: | :---: | :---: |
| <img src="docs/screenshots/01-welcome.jpg" width="190" /> | <img src="docs/screenshots/05-send.jpg" width="190" /> | <img src="docs/screenshots/07-browser.jpg" width="190" /> | <img src="docs/screenshots/08-settings.jpg" width="190" /> |

**Web dashboard**: the same interface as the extension in companion mode (see below).

---

## 🛡️ Security at a glance

| | |
|---|---|
| **Where the keys live** | Phone: Keystore/Keychain, encrypted with AES-256-GCM under a key derived from the PIN with scrypt. Extension: encrypted vault on the computer (scrypt + AES-256-GCM, strong password required, optional passkeys as a second factor), or no key at all in companion mode. Never on a server, never on the web. |
| **Kalyx servers** | None for the wallet: no account, no remote session, no telemetry. (The Telegram bot only keeps the Telegram ID, the language and price alerts.) |
| **Signatures** | Every request is explained in plain words ("You are about to send 0.25 ETH to …") with a **risk score** (0-100, same engine in the app and the extension); a high score requires press-and-hold to sign. Approval by PIN/biometrics on the phone, by password or passkey in the extension. The web and Telegram only read and relay (WalletConnect). |
| **Before every send** | Anti-Drainer (transaction simulation), address-poisoning detection, first-time-recipient warning, GoPlus contract scan, "hold to send". |
| **Under duress** | A **duress code** opens a **decoy wallet**: the real wallets, contacts and history stay invisible. |
| **Allowlist** | Sends limited to approved addresses; adding an address or turning the list off only takes effect after **24 h**. |
| **Independent audit** | **None so far.** |
| **Report a vulnerability** | Disclosure program (VDP) on [Intake Security](https://intakesecurity.io/programs/kalyx-wallet), or a [private GitHub report](https://github.com/ahmedsignate2/kalyx-wallet/security/advisories/new), or **security@kalyxwallet.com**. Policy: [docs/security/VDP.md](docs/security/VDP.md), scope: [docs/security/SCOPE.md](docs/security/SCOPE.md). Never through public Issues. |

## 💸 Fees: full transparency

| Operation | Kalyx fee | Details |
|---|---|---|
| Send / receive | **0%** | Network fees only. |
| Swap and bridge (LI.FI, Jupiter, STON.fi, Relay) | **0.5%** | Standard rate. LI.FI adds its own fee (0.25%), shown in the quote. A quote that can't carry the Kalyx fee is not offered. |
| Swap involving ETH or BTC | **0.6%** | Fixed rate, no referral discount. |
| Gold (XAUt0) | **≈ 2% in total** | The Kalyx fee tops up the market cost to 2%: the more the market costs, the less Kalyx takes. |
| Referral | **−50%** | A referred user pays 0.25% for their first 30 days, and their first swap (up to $100) is free. The referrer gets −50% for a month per active friend; for life, 0.10% from 10 friends and 0.05% from 25. |
| Card purchase (Stripe) | **0%** | Stripe and network fees, shown before payment. |
| Earn (staking, lending) | **0%** | No Kalyx fee. |

Fee recipient addresses are set at build time (`EXPO_PUBLIC_FEE_RECIPIENT_EVM` / `_SOLANA`), never hard-coded. The swap summary shows the rate **actually** included in the quote (`kalyxFeeApplied`).

## ⚠️ Known limitations

- No independent security audit.
- Android only (signed APK, not on the Play Store yet); no iOS app yet. The browser extension is in **beta**.
- Extension: passkeys don't work in every browser (often refused to extensions on Android: Mises, Kiwi); the password remains the protection there.
- Web dashboard: TON can't be signed from it (WalletConnect doesn't cover TON); no Earn or Market tab (they're not in the extension, whose interface it reuses).
- JavaScript fixes ship as **over-the-air (OTA) updates**, without a new APK; these updates are not signed yet (see [docs/05-SECURITE.md](docs/05-SECURITE.md)). Any native change requires a new APK.
- Several features depend on third-party services (RPC, CoinGecko, GoPlus, LI.FI…) that can be slow, rate-limited or down.
- No hardware wallet support (Ledger, Trezor…) yet.

---

## ✨ Features

### 💼 Wallets and accounts
- **BIP-39** creation (12 or 24 words), phrase check, import by phrase.
- Import by **private key**: EVM (hex), Bitcoin (WIF), Solana (base58 / hex / JSON).
- **Account discovery** on import (derived accounts already in use).
- **Multiple wallets**, multiple derived accounts, **watch-only wallets** (tracked address, no key).
- PIN with anti-brute-force (wall clock + monotonic clock), biometrics, auto-lock.
- **Encrypted** backup (file, password separate from the PIN, scrypt + AES-256-GCM) and **Google Drive** backup of all wallets.

### 🔗 61 networks
**58 EVM networks + Bitcoin + Solana + TON**, behind a single adapter interface:

Ethereum, BNB Chain, Polygon, Base, Arbitrum, Optimism, Avalanche, Linea, Scroll, zkSync Era, Gnosis, Mantle, Celo, Berachain, Hyperliquid, Sonic, Cronos, Moonbeam, Metis, Polygon zkEVM, Mode, Manta Pacific, opBNB, Taiko, Unichain, World Chain, Sei, Flare, Kava, Aurora, Fantom, Fraxtal, Ink, Soneium, Abstract, Zora, Boba Network, BOB, Immutable zkEVM, Astar, Fuse, Kaia, Gravity, Rootstock, Ronin, ApeChain, Core, ZetaChain, Etherlink, Story, Zircuit, Plume, Morph, Swellchain, Hemi, Bitlayer, Merlin, MemeCore, **Bitcoin**, **Solana**, **TON**.

**Testnets** (hidden by default, never counted in the total): Sepolia, Base Sepolia, Monad Testnet, Solana Devnet, TON Testnet. Once shown, their balances appear in a separate section of the home screen, and they can be used from the web dashboard. Plus **custom EVM networks** (chain ID checked against the RPC).

### 💸 Send and receive
- Sending in 4 steps: asset → recipient (contacts, recents, ENS, QR scan) → amount (keypad, fiat/token toggle, Max minus fees) → summary with **hold to send**.
- Checks: poisoned address (blocking), first time to this address, recipient contract, Solana rent, gas reserve, Anti-Drainer simulation.
- Tracking: Sent → Included → Confirmed; Bitcoin fee bump (RBF).
- Receive: QR code, share, **EIP-681**, **BIP-21**, **Solana Pay** and **TON Pay** payment URIs; WalletConnect Pay.
- History across all networks: Received / Sent / Swaps filters, network chips, search, spam folded with its reason, poisoning alert, **CSV export**.

### 🔄 Swap and earn
- **Swap and bridge**: LI.FI (EVM, cross-chain), Relay as a secondary source, Jupiter (Solana), STON.fi (TON).
- **Earn**: liquid staking and lending (Lido, Rocket Pool, Benqi, Jito, Marinade, Aave, Tonstakers) with balances, estimated yields and withdrawal.
- ERC-20, SPL and TON jetton tokens; unverified tokens hidden; NFTs (gallery, send).

### 🔗 dApps
- **WalletConnect v2** (EVM, Solana, Bitcoin), **TON Connect** (built-in JS bridge, ton_proof, signData).
- **Built-in browser** with tabs, explained signatures (SIWE, EIP-712, Permit/Permit2, NFT orders), confirmation before any network switch requested by a site.
- **Token approvals**: list and **batch revocation**.
- **Connection tracking**: for every linked site or extension, its last real sign of life (green dot only if it responds), its expiry date, and instant disconnection.

### 🧩 Browser extension (beta)
- **Two modes**: full wallet (encrypted vault on the computer: scrypt + AES-256-GCM, strong password required, up to 5 passkeys as a second factor) or **companion mode** (no key: all the phone's wallets and accounts linked by QR code, every signature approved in the app).
- **EVM, Solana, Bitcoin, TON**: aggregated balances, tokens, NFTs, activity, send, receive, swap, buy.
- **dApp bridge**: EIP-1193 / EIP-6963, Solana and Bitcoin Wallet Standard; per-site permissions, presence limited to allowed sites if you choose.
- **Signing window**: plain-language explanation, simulation (EVM, Solana), **risk score 0-100** (same engine as the app), hold to sign when the score is high, password asked again by default, daily limit, approval-revocation reminder.
- **Duress code** (decoy profile), allowlist, auto-lock and paranoid mode, encrypted backup compatible with the app.
- 15 languages, Night / Cream themes, Beginner / Expert mode. Code: [`extension/`](extension/README.md).

### 🖥️ Web and Telegram
- **Dashboard** [app.kalyxwallet.com](https://app.kalyxwallet.com) (desktop, mobile browser): **the extension's interface in companion mode**, built from the same code (`extension/web/`). All the phone's wallets and accounts through one link (QR code), aggregated balance, tokens on every network, NFTs, activity, send / receive / swap / buy, token approvals to revoke, contacts, settings, and the **AI Copilot** with your own API key (kept in the browser, sent only to the provider you pick; the model sees tokens and activity, never addresses). **It holds no key and asks for no password**: every action is approved on the phone; after 30 minutes of inactivity, the link closes and the browser forgets everything.
- **Telegram bot**: `/price`, `/gas`, `/scan`, `/alert` (price alerts), opens the mini-app. See [bot/README.md](bot/README.md).

### 🤖 AI Copilot
A built-in assistant that reads the wallet's context (never keys or addresses) and suggests actions the user approves. Pick your provider with **your own key**: DeepSeek, OpenAI, Anthropic, Gemini, Groq, OpenRouter, Together, Hugging Face or any compatible endpoint. The key is stored encrypted on the device.
- **Numbers are computed by the app, not by the model**: allocation, 24 h / 7 d / 30 d changes (with the percentage base and every contribution), Kalyx fees.
- **Knows the user's real configuration** and what each setting blocks (allowlist, beginner mode, testnets, pinned RPC, notifications…), plus the map of the app's 34 screens.
- **Data on demand**: history, performance and **live diagnostics** (notification permission, relay, RPC health, balance loading) are only loaded when the question needs them.
- Suggestions drawn from the wallet's state; no buy or sell recommendations.

### 🪙 Gold
A **Gold** tab on the home screen: balance in grams and euros, one-tap buying and selling of **Tether Gold (XAUt0, Solana)**, with a target total cost of about 2%.

### 🎁 Referral and partners
- A referral code per wallet, an invite link, discounts for both referrer and referred user (see Fees). Safeguards: never the same device, never your own address, no loops, at most 5 new referrals per day, and a referred user only counts after a real swap.
- **Partner agreement** (one person, one duration): enrolment by single-use code on a fresh wallet, EVM and Solana addresses linked by both keys. Counting happens **on-chain**: only the fee actually received counts ([ton-proxy/README.md](ton-proxy/README.md)).

### 🔔 Notifications
A notification when funds are **received** (EVM, Solana, TON, Bitcoin), through the Kalyx relay, with no amount or address in the text; price alerts.

### 🧭 Everything else
- Market (prices, changes, charts), **price alerts**, notifications, contacts, favorites.
- Dark / light / system themes, Beginner / Expert mode, **15 languages** (fr, en, es, pt, de, it, nl, pl, tr, ru, ar, hi, zh, ja, ko), 7 currencies (USD, EUR…).
- Built-in support (tickets), FAQ, diagnostic log (never any secret).

---

## 🏗️ Architecture

```
┌──────────────────────────────┐   ┌──────────────────────────────┐
│  📱 APP (Expo / RN)          │   │  🧩 EXTENSION (extension/)    │
│  app/  Expo Router screens   │   │  encrypted vault or companion│
│  ui/   design system (kit)   │◄──┤  dApp bridge, signing        │
│  lib/  stores, vault, WC…    │   │  🖥️ WEB (extension/web):      │
│                              │◄──┤  same interface, no keys     │
└──────────────┬───────────────┘   └──────────────────────────────┘
               │
┌──────────────▼───────────────┐   ┌──────────────────────────────┐
│  🔐 ENGINE (src/)            │   │  ☁️ SERVICES (Cloudflare)    │
│  BIP-39/32/44/84, SLIP-10    │   │  web/       Next.js website  │
│  EVM/BTC/SOL/TON adapters    │   │  bot/       Telegram bot      │
│  tx, simulation, security    │   │  ton-proxy/ Kalyx relay       │
│  swap, earn, WC, TON Connect │   │  (none of them sees a key)    │
└──────────────────────────────┘   └──────────────────────────────┘
```

`src/` is the TypeScript engine (no React), exposed by `src/index.ts`. The app, the extension, the web dashboard and the tests all use it the same way. The web dashboard is not a second codebase: it's the extension's interface, built as a website (`extension/web/`), in companion mode.

### 🔑 Derivation

| Network | Path | Curve |
|---|---|---|
| EVM (all) | `m/44'/60'/0'/0/i` | secp256k1 |
| Bitcoin | `m/84'/0'/0'/0/i` (native SegWit) | secp256k1 |
| Solana | `m/44'/501'/i'/0'` | ed25519 (SLIP-0010) |
| TON | `m/44'/607'/0'` (or a native TON phrase) | ed25519 (SLIP-0010) |

### 📁 Structure

```
kalyx-wallet/
├── app/              Screens (Expo Router)
├── ui/               Design system (ui/kit), shared screens (ui/web: former dashboard, no longer deployed)
├── extension/        Browser extension (WXT, MV3); extension/web = app.kalyxwallet.com dashboard
├── lib/              App logic: stores, vault, WalletConnect, TON Connect, earn, AI…
├── src/              Engine: crypto, chains (evm/btc/sol/ton), tx, swap, wc, tonconnect, security
├── web/              kalyxwallet.com website (Next.js, Cloudflare)
├── bot/              Telegram bot (Cloudflare Worker + D1)
├── ton-proxy/        Kalyx relay (Cloudflare Worker): server-side API keys, RPC, quotes, referral, notifications
├── scripts/          CI guards, generation (logos, legal texts), release publishing
├── docs/             Technical and design documentation
├── .eas/workflows/   Production build on EAS + publishing (alternative to the local build)
└── app.config.ts · eas.json · package.json
```

### 🛠️ Stack

| Area | Technology |
|---|---|
| App | React Native 0.86, Expo SDK 57, Expo Router, TypeScript, Zustand |
| UI | General Sans, Phosphor, Reanimated, react-native-svg |
| EVM | ethers v6 |
| Bitcoin | @scure/btc-signer |
| Solana | @solana/web3.js + transactions built in-house |
| TON | @ton/core |
| Crypto | @scure/bip39, @scure/bip32, @noble/* |
| Storage | expo-secure-store, expo-local-authentication |
| dApps | WalletConnect v2, TON Connect |
| Data | Alchemy, Etherscan V2, Helius, TonAPI, CoinGecko, DefiLlama, GoPlus |
| Swap | LI.FI, Relay, Jupiter, STON.fi |
| Web / services | Next.js, Cloudflare Workers, D1, KV |
| Extension | WXT (Manifest V3), framework-free TypeScript, Vite (web dashboard) |
| Tests / CI | Jest (app), Vitest (extension), Playwright (end-to-end tests of the extension and the web), GitHub Actions |
| Build / distribution | Local build (`eas build --local`) or EAS Build → GitHub Releases; OTA updates (EAS Update) |

---

## 🚀 Development

### Requirements
- Node.js 20, npm
- Android: Android Studio (SDK + emulator) or a phone with USB debugging
- A **native build** is required (native modules): Expo Go is not enough

### Install and run

```bash
git clone https://github.com/ahmedsignate2/kalyx-wallet.git
cd kalyx-wallet
npm ci
cp .env.example .env        # then fill in the keys you need
npx expo run:android        # builds and installs the development app
npm start                   # Metro server (JS reload)
npm run build:web --prefix extension   # web dashboard (extension/.output/web)
```

Detailed guides: [MOBILE_SETUP.md](MOBILE_SETUP.md) (running locally) and [ANDROID_GUIDE.md](ANDROID_GUIDE.md) (Android, builds, releases).

### Environment variables (`.env.example`)

| Variable | Purpose |
|---|---|
| `EXPO_PUBLIC_ALCHEMY_KEY` | RPC, tokens, NFTs, simulation (EVM) |
| `EXPO_PUBLIC_ETHERSCAN_KEY` | EVM history (Etherscan V2) |
| `EXPO_PUBLIC_COINGECKO_KEY` | Prices and market |
| `EXPO_PUBLIC_LIFI_KEY` | Swap / bridge |
| `EXPO_PUBLIC_HELIUS_KEY` | Solana RPC and history |
| `EXPO_PUBLIC_WALLETCONNECT_ID` | WalletConnect (app and dashboard) |
| `EXPO_PUBLIC_WALLETCONNECT_PAY_ID` | WalletConnect Pay |
| `EXPO_PUBLIC_RELAY_API_KEY` | Relay (relay.link): second source of cross-chain quotes (optional) |
| `EXPO_PUBLIC_GOOGLE_CLIENT_ID` | Google Drive backup |
| `EXPO_PUBLIC_FEE_RECIPIENT_EVM` / `_SOLANA` | Swap fee collection (optional) |

These are **public** API keys (bundled into the JS). Never put a recovery phrase, a private key, a PIN or a password in the code or in a variable.

### Tests and CI

```bash
npm run typecheck
npm test

# extension and web dashboard
npm ci --prefix extension
npm test --prefix extension
npm run build --prefix extension
npm run test:smoke --prefix extension     # extension loaded in Chromium
npm run test:web --prefix extension       # web dashboard, under its production CSP
```

The [CI](.github/workflows/ci.yml) runs on every push: strict typecheck, Jest tests, a guard against logging secrets, a guard against forbidden files (`scripts/check-repo-files.mjs`) and a guard on per-chain address usage (`scripts/check-address-usage.mjs`); for the extension: generated files up to date, typecheck, tests, build with checksum, web dashboard build. The relay has its own tests: `npm test --prefix ton-proxy`.

About 2,800 tests in total (app ~2,360, extension ~330, relay ~140).

Repository security: [CodeQL](.github/workflows/codeql.yml) static analysis, an [OpenSSF Scorecard](https://scorecard.dev/viewer/?uri=github.com/ahmedsignate2/kalyx-wallet) rating published every week ([workflow](.github/workflows/scorecard.yml)), dependency updates by [Dependabot](.github/dependabot.yml) (weekly, grouped). Every workflow is read-only by default, and its actions are pinned by hash.

---

## 📦 Builds and releases

### Public release (APK)
The APK is built **locally** and then published on [kalyx-wallet-release](https://github.com/ahmedsignate2/kalyx-wallet-release); [kalyxwallet.com/download](https://kalyxwallet.com/download) serves the `kalyx-wallet.apk` asset of the latest release.

```bash
# EAS_BUILD_PROFILE is required locally: the version (1.0.0) depends on it
EAS_BUILD_PROFILE=production-apk npx eas-cli build --local --platform android --profile production-apk --output kalyx-wallet.apk
sha256sum kalyx-wallet.apk > kalyx-wallet.apk.sha256
```

Then create the `v1.0.0-<version code>` release with both files, **named exactly** `kalyx-wallet.apk` and `kalyx-wallet.apk.sha256`, and mark it as latest. Before publishing: check the identifier (`com.kalyx.wallet`), the version, and that the signing certificate matches the previous release (`apksigner verify --print-certs`); otherwise Android refuses the update.

Alternative on EAS: pushing to the `release` branch (`git push origin main:release`) starts [`.eas/workflows/release-production.yml`](.eas/workflows/release-production.yml), which builds the APK and publishes it with [`scripts/publish-release.mjs`](scripts/publish-release.mjs) (`GH_RELEASE_TOKEN` token in the **production** environment on expo.dev).

### Over-the-air updates (OTA)
JavaScript fixes ship without a new APK, on each variant's channel:

```bash
# production (com.kalyx.wallet, version 1.0.0)
node scripts/ota.mjs production "…"
# test version (com.kalyx.wallet.test, version 0.1.0)
node scripts/ota.mjs test "…"
```

Always publish through `scripts/ota.mjs`: `eas update` alone doesn't apply the `eas.json` variables (relay, fee addresses). An update only reaches APKs of the same version (`runtimeVersion` = app version). A native change (permission, module) requires a new APK.

| Profile (`eas.json`) | Output | OTA channel | Use |
|---|---|---|---|
| `preview` | APK, version 0.1.0 | — | Testers |
| `test` | APK `com.kalyx.wallet.test`, version 0.1.0 | `test` | Test version installed next to the real one |
| `production-apk` | APK, version 1.0.0 | `production` | Public distribution (release) |
| `production` | AAB, version 1.0.0 | `production` | Play Store |

`EXPO_PUBLIC_APP_STAGE` is **`beta`** in production during the open beta (Beta badge and warning shown). Set it to `stable` in `eas.json` for the final release.

Check a downloaded APK:

```bash
sha256sum -c kalyx-wallet.apk.sha256
```

---

## 🗺️ Project status

**Done:** EVM / Bitcoin / Solana / TON wallet · multiple wallets and watch-only · PIN, biometrics, auto-lock · duress code · allowlist · encrypted and Google Drive backup · sending with simulation and anti-poisoning · filterable history and CSV · swap / bridge · Earn · WalletConnect and TON Connect · dApp browser · approval revocation · connection tracking · browser extension (full or companion) · web dashboard and Telegram mini-app · Telegram bot · AI Copilot (configuration, diagnostics on demand) · Gold tab · referral and on-chain-verified partner agreement · incoming-funds notifications · OTA updates · price alerts · 15 languages · testnets.

**Coming next / to strengthen:**
- [ ] Independent security audit
- [ ] Signed OTA updates
- [ ] iOS app, Play Store
- [ ] Earn in the web dashboard; TON signing from the web; Telegram mini-app on the new interface
- [ ] Lightning, multisig / shared vault
- [ ] Hardware wallets

---

## 📚 Documentation

| Document | Content |
|---|---|
| [SECURITY.md](SECURITY.md) | Security model, vulnerability reporting |
| [docs/security/VDP.md](docs/security/VDP.md) · [SCOPE.md](docs/security/SCOPE.md) | Vulnerability disclosure program: rules, scope, timelines, safe harbor ([acknowledgments](docs/security/ACKNOWLEDGMENTS.md)) |
| [PRIVACY.md](PRIVACY.md) · [TERMS.md](TERMS.md) | Privacy and terms (generated from the website: `node scripts/gen-legal-md.mjs`; the French text is authoritative, English versions are on [kalyxwallet.com/en](https://kalyxwallet.com/en/privacy/)) |
| [MOBILE_SETUP.md](MOBILE_SETUP.md) | Running the app locally |
| [ANDROID_GUIDE.md](ANDROID_GUIDE.md) | Android: emulator, phone, builds, releases, OTA |
| [STORE_LISTING.md](STORE_LISTING.md) | Store listing texts |
| [CONTRIBUTING.md](CONTRIBUTING.md) | Contributing |
| [extension/README.md](extension/README.md) | Browser extension and web dashboard: build, tests, architecture |
| [docs/](docs/) | Design: specification, architecture, security, networks, TON, design, audit map |
| [bot/README.md](bot/README.md) · [ton-proxy/README.md](ton-proxy/README.md) | Cloudflare services |
| [docs/vente/](docs/vente/README.md) | Sale: sale file, intellectual-property audit, listing, white-label license template |

---

## 🤝 Contribute and report

- 💡 Suggestions and beta feedback: Telegram [@kalyxntw](https://t.me/kalyxntw) · X [@kalyxntw](https://x.com/kalyxntw) · or from the app (Support)
- 🐛 Bugs: GitHub Issues. 🔐 Vulnerabilities: **never** in public, to **security@kalyxwallet.com** (immediate acknowledgment with a ticket number, read by a person) or through a [private GitHub report](https://github.com/ahmedsignate2/kalyx-wallet/security/advisories/new) ([policy](docs/security/VDP.md))

**Never** share a recovery phrase, a private key, a PIN, a password or a token. Kalyx will never ask you for them.

## 💙 Support the project

- **By card**: [GitHub Sponsors](https://github.com/sponsors/ahmedsignate2), monthly or one-time. Also from the app (**Menu → Support us → Sponsor by card**) and the website footer.
- **In crypto**: from the app, **Menu → Support us** (one tap opens a pre-filled Send screen), or to the addresses below.

Kalyx is free to use; a 0.5% fee applies to built-in swaps (see Fees).

| Network | Address |
|---|---|
| **BTC** | `bc1qkalyxyueng23j7elpqrk4pcp3thp94u6cs5rkn` |
| **ETH / EVM** (Base, Arbitrum, Ethereum…) | `0x7411b6a0b4df0f3a0bab9fe2c5d5cb47ddbdb69b` |
| **SOL** | `KALYXiXBdhzuEyFuPx9EdoqyaiUcrBTT9k66v4C13jz` |
| **TON** | `kalyxwallet.ton`: `UQBapKtQghRx5Wh1WpscDbNNH9kLIpdd89rSxMU5EJCmVBrU` |

Single source for these addresses: [`src/constants/donations.ts`](src/constants/donations.ts) (tested).

## 📄 License

**Proprietary license, source-available** ([LICENSE](LICENSE)):
- reading, cloning, building locally and security research: **allowed**;
- commercial use, redistribution, resale, public forks, reuse of the brand: **forbidden** without written agreement;
- **acquisition** of the project or a **commercial license**: possible. Telegram [@kalyxntw](https://t.me/kalyxntw), X [@kalyxntw](https://x.com/kalyxntw), support@kalyxwallet.com. Documents: [docs/vente/](docs/vente/README.md).

Third-party libraries remain under their own licenses. WalletConnect: "Portions © 2025 Reown, Inc. All Rights Reserved" (license reproduced in the app, Third-party licenses screen).

## 👤 About

Kalyx Wallet is designed, built and maintained by **an independent developer** (KALYX, sole proprietorship, France). No team, no fundraising, no custody server.

---

**Your keys. Your wallet. Your control.**
