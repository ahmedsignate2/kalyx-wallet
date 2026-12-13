# 2. Roadmap — 5 phases

Each phase is **deliverable and testable** on its own. We only move to the next one once the previous one is stable. The rule: **security and the crypto core first, multi-chain next, comfort last.**

## Status as of October 3, 2026 — open beta

| Phase | Status | Done |
|---|---|---|
| 1 — Core & EVM | ✅ | BIP-39 seed, encrypted vault (scrypt + AES-256-GCM), PIN + biometrics, send/receive |
| 2 — Multi-EVM, tokens, history | ✅ | 61 EVM networks, ERC-20, filterable history + CSV, Anti-Drainer (simulation), GoPlus |
| 3 — Bitcoin | ✅ | BIP-84, UTXO, RBF, BIP-21 |
| 4 — Solana | ✅ | SLIP-0010, SPL, Solana Pay |
| + TON (outside the initial plan) | ✅ | Native addresses and derivation, jettons, TON Connect, STON.fi, Tonstakers — see [10-TON.md](10-TON.md) |
| 5 — Comfort & hardening | 🟡 | Multiple wallets, watch-only, Beginner/Expert mode, **duress code (decoy wallet)** instead of the "hidden wallet", price alerts, contacts, allow list, 15 languages. **Remaining: external audit.** |
| 6 — Ecosystem | ✅ | Swap/bridge (LI.FI, Jupiter, STON.fi), Earn (Lido, Rocket Pool, Benqi, Jito, Marinade, Aave, Tonstakers) |
| 7 — Regulated services | ⬜ | Not started (on purpose) |
| 8 — Multi-platform | 🟡 | Browser extension (beta: full or companion) + web dashboard and Telegram mini app (signed on the phone). No desktop app. |
| 9 — Advanced security | ⬜ | Hardware wallets, multisig, ERC-4337: coming |
| 10 — Intelligence | 🟡 | Explanation of every signature, risk analysis, AI Copilot (provider chosen by the user, personal key — not local yet) |

Distribution: APK built locally (or on EAS) and published on [kalyx-wallet-release](https://github.com/ahmedsignate2/kalyx-wallet-release); JavaScript fixes via over-the-air updates (OTA, `production` channel). To do: sign OTA updates.

The rest of this document is the original plan, kept as is.

---

## Phase 1 — Secure core & EVM wallet (= the MVP)

**Goal:** a working, safe, beautiful Ethereum wallet. This is the foundation.

- Expo project setup (dev build), basic design system, dark mode.
- Crypto polyfills (`react-native-get-random-values`) + secure random generation.
- Onboarding: create / import a **BIP-39** seed.
- Seed phrase backup + verification.
- **Encrypted** seed storage (SecureStore + biometrics/PIN).
- App lock (PIN + biometrics, auto-lock).
- Derivation of an **EVM** account (BIP-44 `m/44'/60'/0'/0/0`).
- Home screen: ETH balance (1 network: Ethereum mainnet or Sepolia testnet).
- **Receive**: address + QR.
- **Send**: native ETH transfer with gas estimate + confirmation.

➡️ Exact details in [06-MVP.md](06-MVP.md).

---

## Phase 2 — Multi-EVM + tokens + history

**Goal:** take advantage of ETH / BNB / Polygon sharing the same key.

- Add the **BNB Chain** and **Polygon** networks (same EVM addresses, different RPCs).
- Network selector, management of several RPCs.
- **ERC-20 token** support (USDT, USDC, etc.): reading balances, sending.
- Transaction **history** (via explorer/indexer: Etherscan-like API or Alchemy).
- Real-time fiat prices + 24h change (CoinGecko).
- Aggregated portfolio view (total value in €/$).
- ⭐ **Scam detection before signing** (v1): transaction simulation + alerts on unlimited approvals + lists of malicious contracts. See [07-DIFFERENCIATION.md](07-DIFFERENCIATION.md). This is differentiator #1 — prioritize it as soon as we sign real transactions.

---

## Phase 3 — Bitcoin

**Goal:** add the first non-EVM chain.

- BTC derivation (BIP-84 native SegWit `m/84'/0'/0'`, `bc1...` addresses).
- Handling the **UTXO** model (different from EVM accounts).
- Balance, receive (QR), send with fee estimate (sat/vB).
- History via API (Blockstream / mempool.space).

---

## Phase 4 — Solana

**Goal:** second non-EVM chain, Ed25519 derivation.

- Solana derivation (`m/44'/501'/0'/0'`, Ed25519 curve).
- SOL balance + **SPL** tokens (USDC…).
- Receive, send, fees.
- History via Solana RPC / indexer.

---

## Phase 5 — Comfort, differentiation & hardening

**Goal:** finish the premium experience and harden security.

- **One-tap multiple wallets** (several accounts/addresses per chain via HD index), renaming.
- **Beginner / expert mode** (hide/show advanced gas, nonce, hex data).
- **Hidden wallet** protected by a **second PIN** (plausible deniability, like a Ledger passphrase).
- **Price alerts** (local notifications).
- Address book.
- Root/jailbreak detection, screenshot protection on sensitive screens.
- WalletConnect (connecting to dApps) — optional.
- External security audit before any production release with real funds.
- Full multi-language, educational onboarding, animations.

---

## Phase 6 — Ecosystem (category B, via third-party providers)

**Goal:** add features without ever taking the user's key. **Isolated** modules that can be turned on/off.

- Same-chain and cross-chain **swaps** via aggregators (0x / 1inch / LiFi, Jupiter for Solana). The user signs themselves.
- **Staking** via liquid staking contracts, with smart-contract risk warnings.

> Details and safeguards in [07-DIFFERENCIATION.md](07-DIFFERENCIATION.md).

---

## Phase 7 — Regulated services (category C, optional)

**Goal:** fiat buy/sell and cards — **only** through a regulated partner.

- **In-app crypto buy/sell** via a regulated on/off-ramp (MoonPay / Ramp / Transak): involves KYC on the provider's side.
- **Virtual cards** via a regulated issuer: a major legal undertaking (license, KYC, AML compliance).

> ⚠️ These features change the regulatory nature of the product. Only launch them after a legal review, and keep them strictly separate from the non-custodial core. See category C in [07-DIFFERENCIATION.md](07-DIFFERENCIATION.md).

---

# Long-term vision (phases 8 → 10)

These phases are not planned in detail — they are **directions**, not commitments. They only make sense once the mobile core (phases 1-5) is mature and audited. They show that the architecture (a `domain` layer isolated from the UI, the `ChainAdapter` pattern, compartmentalized secrets) is designed to support them without a rewrite.

## Phase 8 — Multi-platform & E2E sync

- **Browser extension**: Chrome / Firefox / Edge (to interact with dApps on desktop).
- **Desktop app**: Windows / macOS / Linux.
- **Secure sync between devices**: **end-to-end** encryption, the seed **never travels in clear text** — one device encrypts locally, the transport only sees ciphertext, and only another authorized device decrypts. The sync server (if any) is blind.

> Constraint: the business logic (`src/domain`) must stay **independent of React Native** so it can be reused in the extension/desktop. Keep this in mind now when splitting modules.

## Phase 9 — Advanced security & smart accounts

- **Hardware wallets**: Ledger, Trezor, Keystone, GridPlus (the key stays on the physical device).
- **Multisig**: wallets with several signers (family security / treasury).
- **Smart accounts (ERC-4337 / account abstraction)** where relevant: social recovery, gas sponsoring, spending limits — without giving up non-custody.

## Phase 10 — Intelligence & proactive protection

- **Local AI** that explains every transaction in plain language, **on the device** (no sensitive data sent to a third-party service).
- A mature version of **dangerous-approval detection** (started in phase 2).
- **Checking addresses/contracts** against public scam lists.
- Full **pre-signing risk analysis**: risk score, explanation, recommendation.

> This is the culmination of the "wallet that protects you and that you understand" positioning. What starts as a simple alert in phase 2 becomes a real security copilot here.

---

## Validation milestones

| End of phase | Proof that it works |
|--------------|----------------------|
| Phase 1 | Exported seed = same addresses as MetaMask; ETH send/receive on testnet OK. |
| Phase 2 | One wallet shows its balances on 3 EVM networks + an ERC-20 token sent + a risky transaction triggers an alert before signing. |
| Phase 3 | BTC receive + send on testnet. |
| Phase 4 | SOL receive + send on devnet. |
| Phase 5 | Multiple wallets + hidden wallet + expert mode OK; full security checklist ticked, external review passed. |
| Phase 6 | A cross-chain swap signed by the user goes through; staking tested. |
| Phase 7 | Partner on/off-ramp integrated and kept separate from the non-custodial core. |
