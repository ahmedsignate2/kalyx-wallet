# 7. Differentiation: "why leave MetaMask"

> 📌 **Original scoping document**, kept as a record of the decisions made.
> The project's actual state: [README](../README.md) and the progress table in [02-ROADMAP.md](02-ROADMAP.md).

Goal: not to build "MetaMask with another logo", but to bring what classic wallets don't have, **without ever breaking the non-custodial model**. Each idea is ranked by compatibility with that model, then placed in the roadmap.

## 7.1 The ranking (the most important part)

### ✅ Category A: 100% client-side, compatible with non-custodial
No server ever sees a key, no regulatory constraint. **This is where we win.**

| Feature | What it brings | How |
|----------|-------------------|---------|
| **Real-time total wealth** | An aggregated "bank account" view across chains | Sum of balances × prices (CoinGecko). Already in phase 2. |
| **Scam detection before signing** ⭐ | The real differentiator. Warn BEFORE signing. | Transaction simulation + intent decoding (what is going to happen?), lists of malicious contracts, alerts on unlimited `approve`/`setApprovalForAll` approvals. |
| **Suspicious contract checks** | Prevent token/approval scams | Contract reputation (public databases), detection of dangerous approvals, honeypots. |
| **Multiple wallets in one tap** | Create/manage several accounts easily | Deriving extra HD indexes (`.../0/1`, `.../0/2`…) from the same seed. |
| **Beginner / expert mode** | Simplicity for newcomers, control for pros | A toggle that hides/shows advanced gas, nonce, hex data, testnets. |
| **Hidden wallet (2nd PIN)** ⭐ | Plausible deniability, like a Ledger passphrase | A "decoy" seed under the main PIN, a hidden seed under a 2nd PIN. Separate encryption. **Built as the duress code**: a 2nd code opens a decoy wallet (`app/duress.tsx`, `lib/decoyCurtain.ts`). |
| **Price alerts** | Retention, engagement | User-defined thresholds; local notifications (or push through a service that only sees symbols, never a key). |
| **Ultra-smooth Revolut-style UI** | The first impression | In-house design system + Reanimated. Cross-cutting. |

### ⚠️ Category B: possible through a third-party provider, still non-custodial
You never take the user's key, but you add an **external dependency and smart-contract risk**. To be done properly, late.

| Feature | Reality |
|----------|---------|
| **Swap (same chain + cross-chain)** | Through aggregators: 0x / 1inch / LiFi / Socket (EVM), Jupiter (Solana). The user signs themselves. Risk: API dependency + aggregator contracts + slippage/MEV. |
| **Built-in staking** | Through *liquid staking* contracts (e.g. Lido) or native staking. Non-custodial but exposed to **smart-contract risk**: to be presented with clear warnings. |

### 🚨 Category C: breaks the non-custodial model / heavily regulated
Doable **only through a regulated partner**, with **KYC** and often a **license**. This is no longer "an app", it's a regulated financial product. To be isolated at the very end, as an option, and never mixed with the non-custodial core.

| Feature | Why it's a different world |
|----------|-------------------------------|
| **In-app fiat buy / sell** | Requires a regulated on/off-ramp (MoonPay, Ramp, Transak). Mandatory KYC, personal data, AML compliance. The provider is custodial on its side. |
| **Virtual cards** | Requires a regulated issuer + license + KYC + compliance. A major legal project, not just a technical one. |

> **Rule:** categories B and C **never** come into contact with the seed/key. They live in isolated modules that can be turned on or off, and only exist once the core (A) is solid and audited.

## 7.2 Where this fits in the roadmap (updated)

- **Phase 2**: real-time total wealth (already planned).
- **Phase 2/3**: ⭐ scam detection before signing + contract checks: to prioritize, it's differentiator no. 1.
- **Phase 5**: multiple wallets in one tap, beginner/expert mode, **hidden wallet (2nd PIN)**, price alerts.
- **Phase 6 (new, "ecosystem")**: swap, staking (category B).
- **Phase 7 (new, "regulated", optional)**: fiat buy/sell, cards (category C), only with a regulated partner and a legal framework.

## 7.3 The real competitive advantage

If I had to bet on **one single** thing that makes people leave MetaMask, it would be **scam detection before signing**: showing in plain words "this transaction will empty your wallet" *before* the tap. That's where MetaMask is weak and where users get drained. Combined with **Revolut-style UX**, it's a strong position: *"the wallet that protects you and that you understand"*.

## 7.4 Technology note: React Native vs Flutter

- We **stay on React Native/Expo** for this project. Reason: the JS crypto ecosystem is **mature and audited** (`@noble`/`@scure`, `ethers`, `@solana/web3.js`, `@scure/btc-signer`). In Dart/Flutter, multi-chain crypto tooling is poorer → more custom code = more risk for a wallet.
- Flutter renders beautifully and performs well, many fintechs use it, **but** those fintechs don't sign blockchain transactions on the client.
- **Conclusion:** we keep Flutter as an "option to reassess" later if UI needs become a limiting factor. It's not a decision to make now, and it must not delay the MVP.
