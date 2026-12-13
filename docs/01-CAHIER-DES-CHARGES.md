# 1. Product specification

> 📌 **Original scoping document**, kept as a record of the decisions made.
> The project's actual state: [README](../README.md) and the progress table in [02-ROADMAP.md](02-ROADMAP.md).

## 1.1 Product vision

A mobile crypto wallet that is **simpler than MetaMask**, **beautiful, fast and multi-chain**. The target: a user who finds MetaMask intimidating and wants an experience like a modern banking app (Revolut), while keeping full control of their funds (non-custodial).

**Promise:** "Your crypto, as simple as a Revolut account, but you hold the keys."

**Guiding slogan:** *"The wallet that protects you and that you understand."*

## 1.0 The 3 pillars (the project's compass)

We are **not** trying to beat MetaMask on the number of blockchains: that fight is already lost and worthless (some wallets support hundreds). We beat it on three things, and **every product trade-off must ask: does this serve one of these pillars?**

1. **Design**: an interface that makes people *want* to open the app. People don't leave because a button is missing; they leave out of a lack of trust and desire.
2. **Security**: prevent mistakes *before* they happen (scam detection before signing is weapon no. 1).
3. **Simplicity**: a beginner must be able to send crypto without feeling like they're running a nuclear power plant.

Additional blockchains are added *afterwards*, easily (the `ChainAdapter` pattern is made for that). They are never the selling point.

## 1.2 Functional scope (full target version)

### Onboarding & security
- Creating a new wallet → generating a **BIP-39** seed (12/24 words).
- Guided seed backup (display, then verification by re-entry).
- Importing an existing wallet with a BIP-39 seed phrase.
- Locking with a **PIN code** + **biometrics** (Face ID / Touch ID / Android fingerprint).
- Auto-lock after inactivity.

### Accounts & chains
- **Multi-chain**: Ethereum, BNB Chain, Polygon (EVM), + Bitcoin, + Solana.
- A single mnemonic derives every account (BIP-44 paths per chain).
- Aggregated portfolio view: total balance in fiat currency (€/$).
- Token list per chain (native + main ERC-20 / SPL).

### Transactions
- **Receive**: address + QR code + copy.
- **Send**: enter/scan an address, amount, fee estimate (gas), confirmation.
- Transaction history per account.
- Real-time status (pending / confirmed / failed).

### Comfort
- Real-time prices + 24h change.
- Dark mode (default) and light mode.
- Multiple languages (FR/EN at least).

## 1.3 Technical constraints

| Constraint | Details |
|------------|--------|
| Non-custodial | No server-side keys. The app works without a proprietary backend for funds. |
| Local keys | Private key / seed never transmitted, never logged, never in clear text on disk. |
| BIP-39 | Mandatory standard for the seed. Import/export compatible with other wallets. |
| Local encryption | Seed encrypted at rest, unlocked only through biometrics/PIN. |
| Secure storage | Keychain (iOS) / Keystore (Android), no AsyncStorage for secrets. |
| RN / Expo | React Native with Expo (dev builds / EAS, not Expo Go, since native crypto is required). |

## 1.4 What is OUT of scope (at least at first)

- No built-in swap / DEX (advanced phase).
- No cross-chain bridge.
- No WalletConnect / dApp connection (advanced phase).
- No NFTs (advanced phase).
- No custody backend, no KYC, no server-side user account.
- No staking, no complex DeFi.

## 1.5 Non-functional requirements

- **Security**: priority no. 1, ahead of features.
- **Performance**: startup < 2 s, smooth 60 fps navigation.
- **Reliability**: a transaction must never go out without the user's explicit confirmation.
- **UX**: understandable by a non-technical person. Simple vocabulary, no needless jargon.
- **Offline-first**: the app opens and shows keys/addresses without a network (only balances/prices need the network).

## 1.6 Product acceptance criteria

- I can create a wallet, write down my seed, verify it, and recover my funds after reinstalling with that seed.
- The seed imported into MetaMask (or the other way round) gives **the same EVM addresses**: proof of BIP-39/44 compliance.
- No network request contains a key or seed (verifiable with a network proxy).
- The app locks and requires biometrics/PIN when reopened.
