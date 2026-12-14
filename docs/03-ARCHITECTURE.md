# 3. Technical architecture

> **Differences from the original plan** (actual state, October 2026):
> - No TanStack Query and no SQLite/MMKV: state and caches live in persisted **Zustand**
>   stores (AsyncStorage for non-secret data, SecureStore for secrets; encrypted
>   IndexedDB on the web).
> - In-house Ed25519 derivation with **SLIP-0010** (`src/crypto/slip10.ts`), shared by
>   Solana and TON — no `ed25519-hd-key`.
> - **TON** joined EVM, Bitcoin and Solana (see [10-TON.md](10-TON.md)).
> - A **browser extension** (`extension/`, Manifest V3) reuses the engine: an encrypted
>   vault on the computer, or a keyless companion mode (signatures approved on the
>   phone through WalletConnect).
> - The **web dashboard** (`extension/web/`, also a Telegram mini-app) is the extension's
>   companion-mode interface, built as a website: no key, no password, every action
>   approved on the phone.
> - Over-the-air updates (OTA, EAS Update): JavaScript fixes on the variant's channel (`production` or `test`), only for APKs of the same version. Any native change requires a new APK.

## 3.1 Stack

| Layer | Choice | Why |
|--------|-------|----------|
| Framework | **React Native + Expo** (dev build / EAS) | Required. A dev build is mandatory because we need native modules (SecureStore, crypto). **Not Expo Go.** |
| Language | **TypeScript** (strict) | Type safety, essential for code that handles keys. |
| Navigation | **Expo Router** (file-based) | Simple, modern, native deep linking. |
| Global state | **Zustand** | Lightweight, no boilerplate, ideal for wallet/session state. |
| Network data | **TanStack Query** (React Query) | Caching, refetching, request status for balances/prices/history. |
| Secret storage | **expo-secure-store** (Keychain/Keystore) | Hardware-backed encrypted storage for secrets. |
| Non-secret storage | **expo-sqlite** or MMKV | History cache, preferences (never a secret here). |
| UI / style | In-house design system + **Reanimated** + **expo-linear-gradient** | A premium look needs custom components. Avoid generic kits. |
| Biometrics | **expo-local-authentication** | Face ID / Touch ID / fingerprint. |

## 3.2 Cryptographic libraries (critical choice)

We use Paul Miller's **audited, minimal ecosystem (`@noble` / `@scure`)**, the de facto JS reference for wallet cryptography. We avoid old, unmaintained monolithic libraries.

| Need | Library |
|--------|-----|
| Secure randomness (CSPRNG) | `react-native-get-random-values` (polyfill for `crypto.getRandomValues`) — **must be imported first**. |
| BIP-39 mnemonic | `@scure/bip39` |
| BIP-32 HD derivation | `@scure/bip32` |
| Curves / hashing | `@noble/curves`, `@noble/hashes` |
| EVM signing + RPC | `ethers` v6 (or `viem`) |
| Bitcoin (phase 3) | `@scure/btc-signer` |
| Solana (phase 4) | `@solana/web3.js` + Ed25519 derivation (`ed25519-hd-key`) |
| Symmetric encryption | AES-GCM via `@noble/ciphers` (application layer on top of SecureStore) |

> **Golden rule:** we never write our own crypto. We use audited libraries, keep them up to date and check their integrity (see [05-SECURITE.md](05-SECURITE.md)).

## 3.3 Key derivation (BIP-44)

A **single BIP-39 seed** → a master seed → per-chain derivation:

| Chain | Path | Address type |
|--------|--------|----------------|
| All EVM networks (61) | `m/44'/60'/0'/0/i` | EVM address `0x...` (identical everywhere) |
| Bitcoin (native SegWit) | `m/84'/0'/0'/0/i` | `bc1...` |
| Solana | `m/44'/501'/i'/0'` | base58, Ed25519 curve (SLIP-0010) |
| TON | `m/44'/607'/0'` (or native TON phrase) | v4/v5 wallet address, Ed25519 (SLIP-0010) |

**Key point:** ETH, BNB Chain and Polygon = **same key, same address**. Only the **RPC** (the network queried) changes. That is what made the EVM MVP so cost-effective: 3 chains for the price of one.

## 3.4 Application layers

```
┌─────────────────────────────────────────────┐
│  UI (screens + design system)                │  ← never touches raw keys    
├─────────────────────────────────────────────┤
│  State (Zustand) + Data (React Query)        │
├─────────────────────────────────────────────┤
│  Domain / Services                           │
│   - WalletService (create/import/lock)       │
│   - KeyManager (derivation, signing)         │  ← the only place that handles keys
│   - ChainAdapters (EVM / BTC / SOL)          │
│   - PriceService, HistoryService             │
├─────────────────────────────────────────────┤
│  Secure layer                                │
│   - SecureStorage (SecureStore + AES-GCM)    │
│   - Biometrics gate                          │
├─────────────────────────────────────────────┤
│  Crypto libs (@noble / @scure / ethers…)     │
└─────────────────────────────────────────────┘
```

**Isolation principle:** the clear-text private key exists only **while a transaction is being signed**, inside `KeyManager`, then it is wiped from memory. The UI only ever receives a public key / address / signature.

## 3.5 ChainAdapter pattern (extensibility)

Each chain implements a common interface, so BTC/SOL can be added without touching the rest:

```ts
interface ChainAdapter {
  deriveAccount(seed: Uint8Array, index: number): Account;
  getBalance(address: string): Promise<Balance>;
  buildTransaction(params: TxParams): Promise<UnsignedTx>;
  signTransaction(tx: UnsignedTx, privateKey: Uint8Array): Promise<SignedTx>;
  broadcast(signedTx: SignedTx): Promise<TxHash>;
  getHistory(address: string): Promise<Tx[]>;
}
```

- Phase 1-2 : `EvmAdapter` (configured by RPC + chainId).
- Phase 3 : `BitcoinAdapter` (UTXO model).
- Phase 4 : `SolanaAdapter` (Ed25519 + SPL).
- Added: `TonChainAdapter` / `TonAdapterV2` (jettons, staking Tonstakers, TON Connect).

Actual implementation: `src/domain/chains/` (`EvmChainAdapter`, `BitcoinChainAdapter`,
`SolanaChainAdapter`, `TonChainAdapter`, and the `v2/` generation).

## 3.6 Backend?

**No proprietary backend for funds.** The app talks directly to:
- chain **RPCs** (Alchemy/Infura for EVM, mempool.space for BTC, Solana RPC),
- read-only **data APIs** (CoinGecko for prices, indexers for history).

These services **never** see a key — only **public addresses**.

Existing Kalyx services (Cloudflare), all **without any key**:
- **`web/`** — kalyxwallet.com website and payment relay;
- **`ton-proxy/`** — TonAPI proxy (the TonAPI key stays server-side, allow-listed routes);
- **`bot/`** — Telegram bot: stores only the Telegram ID, language and price alerts;
- **app.kalyxwallet.com** — static web dashboard (`extension/web/`), signatures relayed to the phone.
