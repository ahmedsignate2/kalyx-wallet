# 4. Project structure

> The repository's **actual** structure (open beta, October 2026). The layers follow
> [03-ARCHITECTURE.md](03-ARCHITECTURE.md): the `src/` engine never depends on
> React; the app, the extension, the web dashboard and the tests use it through `src/index.ts`.

```
kalyx-wallet/
├── app/                      Screens (Expo Router)
│   ├── (tabs)/               Home, Explore (dApp browser), Earn, Menu
│   ├── welcome · create-wallet · import · import-wallet · watch-wallet · backup · verify
│   ├── set-pin · unlock · change-pin · security · duress · whitelist · approvals
│   ├── send · receive · swap · pay · scan · history · tracking · token/[id]
│   ├── wallets · accounts · contacts · networks · price-alerts · notifications
│   ├── cloud-backup · restore-drive · reveal-phrase · reveal-private-key
│   ├── walletconnect · solana-request · ai-settings · developer · journal
│   └── settings · language · faq · legal · about · support · invite · feature-request
│
├── ui/                       Interface
│   ├── kit/                  Design system: Button, HoldButton, Sheet, AmountKeypad, ActivityRow…
│   ├── web/                  Former web dashboard (Expo web) and Telegram mini-app;
│   │                         the published dashboard now comes from extension/web
│   ├── browser/              dApp browser
│   └── *.tsx                 Shared screens: SignSheet, TxPreview, WalletConnectHost,
│                             TonConnectHost, TestnetSection, PinPad, ConfirmUnlock…
│
├── lib/                      App logic (React Native, Zustand stores)
│   ├── walletStore.ts        Wallets, accounts, unlocking, signatures
│   ├── portfolio/            Aggregated portfolio, test balances, value history, NFTs
│   ├── walletconnect.ts      WalletConnect on the phone side (approval, requests)
│   ├── wcPresence.ts         Connection tracking (online, silent, expired)
│   ├── webConnect.ts         WalletConnect for the former web dashboard
│   ├── tonconnect/ · ton/    TON Connect, TON tools
│   ├── earn/                 Earn engine (staking, lending)
│   ├── decoyCurtain.ts       Decoy session (duress code)
│   ├── whitelistStore.ts     Recipient allowlist
│   ├── ai*.ts · copilot*.ts  AI Copilot (the user's provider and key)
│   ├── kv.ts · kv.web.ts     Storage (SecureStore / encrypted IndexedDB)
│   └── i18n.ts               15 languages
│
├── src/                      Engine (pure TypeScript, no React)
│   ├── crypto/               BIP-39, BIP-32/44/84, SLIP-0010 (Solana, TON), randomness
│   ├── security/             Vault (scrypt + AES-256-GCM), PIN, password strength
│   ├── domain/
│   │   ├── chains/           EVM / Bitcoin / Solana / TON adapters, configs (61 active networks + testnets),
│   │   │                     gas, fees, history (Etherscan, Alchemy, Helius, TonAPI…)
│   │   ├── tx/               Decoding, humanization, simulation, anti-spam
│   │   ├── swap/             LI.FI, Relay, Jupiter, STON.fi, safeguards
│   │   ├── earn/             Protocol catalog
│   │   ├── wc/ · tonconnect/ Signature explanation, SIWE, EIP-712, TON proof
│   │   ├── security/         GoPlus, phishing, address poisoning
│   │   ├── approvals/ · tokens/ · nft/ · prices/ · ens/ · qr/ · pay/ · export/ · backup/
│   │   └── wallet/ · keys/ · validation/ · errors.ts
│   └── index.ts              The engine's public entry point
│
├── extension/                Browser extension (Manifest V3, WXT) + web dashboard
│   ├── entrypoints/          Service worker, popup, side panel, onboarding,
│   │                         approval window, dApp bridge (inpage, relay)
│   ├── lib/                  Vault, sessions, companion mode (WalletConnect), dApps,
│   │                         sending, swap, portfolio, Copilot, message router
│   ├── ui/                   Screens, picker, sheets, 15 languages (i18n + locales/)
│   ├── web/                  app.kalyxwallet.com web dashboard: same screens as
│   │                         the extension, linked to the phone, no keys at all
│   └── scripts/              Build (registryPlugin), icons, Chromium smoke test
│
├── web/                      kalyxwallet.com website (Next.js, 15 languages, legal pages)
├── bot/                      Telegram bot (Cloudflare Worker + D1 + KV)
├── ton-proxy/                Kalyx relay (Cloudflare Worker): server-side keys, RPC, quotes, referral, notifications
├── scripts/                  CI guards (check-repo-files, check-address-usage), generation
│                             (logos, legal texts, store assets), publish-release.mjs
├── docs/                     This documentation, screenshots, demo
├── assets/                   Icons, splash, General Sans fonts, store assets
├── locales/                  Base language texts
├── .eas/workflows/           release-production.yml: EAS build + publishing (alternative to the local build)
├── .github/workflows/        ci.yml: typecheck, tests, guards
├── polyfills.ts · index.js   Crypto polyfills loaded FIRST
├── app.config.ts · eas.json  Expo configuration and build profiles
└── package.json · tsconfig.json · jest.config.js
```

## Conventions

- **Keys never leave the vault**: a UI component never handles a phrase or a key;
  it calls `walletStore`, which decrypts only for the time it takes to sign.
- **One address per chain**: always go through `addressForChain` (CI guard
  `scripts/check-address-usage.mjs`), never `account.address`.
- **No secret in `.env`**: only public API keys (`EXPO_PUBLIC_*`).
- **`polyfills.ts` is imported on the very first line** of the app's entry point.
- **Texts**: every visible string goes through `lib/i18n.ts` (15 languages) or
  `extension/ui/i18n.ts` (+ `extension/ui/locales/`) for the extension and the web
  dashboard; no hard-coded French.
- **Tests** next to the files (`*.test.ts`), especially for `src/crypto`, `src/security`,
  the chain adapters and signature decoding.
