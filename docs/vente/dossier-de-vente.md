# Kalyx Wallet — Sale file

October 9, 2026 · KALYX (Ahamed Signate)

## Summary

Kalyx Wallet is a non-custodial crypto wallet for Android, shipped with a web dashboard, a Telegram mini-app and a bot. It is in a free open beta, published through an automated build pipeline (release v1.0.0-8).

What is transferred: the complete source code (proprietary license, all rights reserved), the Kalyx brand, the kalyxwallet.com domain, the build and distribution accounts, and the documentation.

| Indicator | Value |
| --- | --- |
| Supported networks | 64 (61 EVM + Bitcoin, Solana, TON), plus 5 testnets |
| Languages | 15 |
| Automated tests | about 2,800 (all green) |
| Surfaces | Android app, web, Telegram mini-app, Telegram bot |
| Revenue | 0.5 % fee on swaps (0.6 % ETH/BTC, ≈ 2 % all-in on gold); 0 % on send, receive and Earn |
| Users, revenue to date | To be filled in by the seller |

## Product

A single balance aggregated across 64 networks, and every signature explained in one sentence before it is given.

| Area | Features |
| --- | --- |
| Wallet | Create or import (12 words), multiple accounts, watch-only wallets, account discovery on import, encrypted backup (file or Google Drive) |
| Send | Four gestures (asset, recipient, amount, hold 1.2 s), amount in local currency, "your balance will go from A to B", contacts |
| Swap | LI.FI and Relay (EVM, cross-chain), Jupiter (Solana), STON.fi (TON) |
| Earn | Aave v3, Lido, Rocket Pool, Benqi, Jito, Marinade, Tonstakers |
| dApps | Built-in browser, WalletConnect v2 (EVM, Solana, Bitcoin), TON Connect, bulk approval revocation |
| Web and Telegram | app.kalyxwallet.com dashboard and mini-app: balances, tokens, NFTs, filterable history, CSV export, send, receive, swap; every signature approved on the phone |
| Telegram bot | Prices, gas, token analysis, price alerts |
| AI copilot | Assistant using the user's own key (OpenAI, Anthropic, Gemini, DeepSeek, Groq, OpenRouter…), off by default |
| Testnets | Sepolia, Base Sepolia, Monad Testnet, Solana Devnet, TON Testnet, excluded from the total |

## Security

Keys never leave the phone: no Kalyx server holds or sees a key, and there is no account and no telemetry.

- **Vault**: phrase encrypted with AES-256-GCM, key derived from the PIN with scrypt, stored in the Android Keystore; keys decrypted only while signing, then wiped.
- **PIN**: increasing delay after 6 errors (30 s, 1 min, 5 min, 15 min, 1 h), immune to clock changes.
- **Duress code**: a second code opens a decoy wallet; the real wallets stay invisible.
- **Allowlist**: sends limited to approved addresses; an added address or turning it off only takes effect after 24 h.
- **Anti-Drainer**: transaction simulation, unlimited approvals and Permits flagged in red, verified sites (WalletConnect Verify, GoPlus).
- **Look-alike addresses**: address-poisoning detection, send blocked; a unique visual star per address.
- **Screen**: phrase veiled, screenshots blocked, blurred in recent apps, auto-lock.

Three successive internal audits have been carried out (the last on October 8, 2026). No independent external audit has been done yet.

## Technical

A single TypeScript codebase powers the app, the web and the Telegram mini-app; the engine (keys, chains, transactions) doesn't depend on React.

| Item | Detail |
| --- | --- |
| App | Expo SDK 57, React Native 0.86, expo-router, zustand |
| Engine | `src/`: cryptography, chain adapters, transactions, swap, security |
| Web and Telegram | Extension interface built as a website (`extension/web`), signing via WalletConnect on the phone |
| Website | Next.js, 15 languages (`web/`) |
| Bot and relay | Cloudflare Workers: Telegram bot (`bot/`), TON relay (`ton-proxy/`) |
| Quality | Strict typing with no errors, about 2,800 tests, successful real mainnet sends (Bitcoin, Solana, ETH on Base), automatic checks (forbidden files, address usage) on every push |
| Delivery | EAS build then automatic publication of the APK and its SHA-256 fingerprint to a public releases repository |
| Updates | JavaScript fixes via over-the-air updates (OTA); any native change via a new signed APK |

```mermaid
flowchart LR
  P["Phone (Android app)<br/>keys + signing"]
  W["Web dashboard"] -- WalletConnect --> P
  T["Telegram mini-app"] -- WalletConnect --> P
  B["Telegram bot<br/>(Cloudflare)"] -.-> T
  R["TON relay<br/>(Cloudflare)"] -.-> P
  P --> C["Blockchains<br/>(64 networks)"]
```

The web and the mini-app prepare; only the phone holds the keys and signs.

## Business model

Revenue comes from a 0.5 % fee on each swap (0.6 % ETH/BTC, ≈ 2 % all-in on gold); sending, receiving, Earn and the AI copilot cost the user nothing.

Options for a buyer: white-label licenses (the current license allows it), swap fees negotiated with aggregators, an iOS version and a browser extension.

Figures to provide before any offer:

- [ ] Installs and monthly active users
- [ ] Swap volume and fees collected since launch
- [ ] Monthly costs (Alchemy, Helius, Etherscan, LI.FI, CoinGecko API keys; hosting; EAS)
- [ ] Community (Telegram @kalyxntw, social networks)

## What is transferred

The buyer receives everything needed to publish the next version without the seller.

| Item | Transfer |
| --- | --- |
| Source code (kalyx-wallet and kalyx-wallet-release repositories) | Assignment of rights + transfer of the GitHub repositories |
| "Kalyx" brand, logo, design | Assignment of copyright on the design and logo |
| kalyxwallet.com domain | Transfer at the registrar with the authorization code, if the domain is registered in your name (to confirm: it is rented) |
| Expo / EAS project and its configuration | Transfer of the project to the buyer's account |
| Android signing key | Secure handover (without it, updates don't install over the existing app) |
| Telegram bot and channel | Ownership transfer via BotFather and Telegram |
| Cloudflare Workers (bot, TON relay) | Account transfer or redeployment |
| API keys | Regenerated in the buyer's name (never transferred) |
| Support | Technical handover, duration to negotiate |

## Known risks and roadmap

The main risk for a buyer is the lack of an external audit; the rest is about growth.

| Risk | Status |
| --- | --- |
| No external security audit | To commission before a stable release |
| Android only | iOS and browser extension coming |
| Old WalletConnect dependencies (web3wallet) | Migration to WalletKit to plan; the reported `elliptic` flaw doesn't affect the app |
| Regulatory framework for swap fees | To check depending on the target countries |
| Traction | To document (Business model section) |

Planned roadmap: Lightning, shared vault (Safe and Bitcoin multisig), full web parity (Earn, revocation, TON), external audit, Play Store release.

## Appendix: real mainnet transactions

Three real transfers were made on October 11, 2026 between 2:06 pm and 2:13 pm, from one Kalyx wallet to another. Each transaction shows as "Sent" on one side and "Received" on the other, confirmed, with the same identifier; each one can be verified publicly.

| Time | Network | Amount | Fees | Sender | Recipient | Transaction |
| --- | --- | --- | --- | --- | --- | --- |
| 14:13 | Bitcoin | 0.000003 BTC | — | bc1qrpwh4avxqqe0zc94q844nzey6jf0ttc8alrmhg | bc1q346y7heg9dpqdzcz9r9su2t4uw3c6lz94xxeuk | [d7d72c…6716](https://mempool.space/tx/d7d72c5a3392765d58af5af7771caaf3eeefba3b33731596c65b0a2007b76716) |
| 14:09 | Base | 0.00004 ETH | 0.00000014 ETH (< $0.01) | 0x84e90b03e29c28b22c645ad6c0badc9574995eb3 | 0x1762391077fad4b11f51181328244919e5d74216 | [0x8871…a70e](https://basescan.org/tx/0x88714ae5fd8b7f4480d18ef107a680bad54ce4908fca16aa8b4f0c68caf2a70e) |
| 14:06 | Solana | 0.001 SOL | — | KALYXiXBdhzuEyFuPx9EdoqyaiUcrBTT9k66v4C13jz | Ga8qBjQP4im43X48inK6rsmbTDtpYEjam1kzboonCXMi | [3vqqZY…2bjN](https://solscan.io/tx/3vqqZYnjSTwuQeT216L87WLFu8EoFBCxwsSBhx9yZEc8jCj9ygpqWpR4Tf5yJZ1LBaPX92tL7vm72DXWnGC72bjN) |

### Sending side

<img src="captures/envoi-bitcoin.jpg" alt="Bitcoin send confirmed" width="260">

<img src="captures/envoi-solana.jpg" alt="Solana send confirmed" width="260">

<img src="captures/envoi-base.jpg" alt="Base send confirmed" width="260">

### Receiving side

<img src="captures/reception-bitcoin.jpg" alt="Bitcoin transaction tracking, confirmed" width="260">

<img src="captures/reception-solana.jpg" alt="Solana transaction tracking, confirmed" width="260">

<img src="captures/reception-base.jpg" alt="Base transaction tracking, confirmed" width="260">
