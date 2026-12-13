# 6. The exact MVP to build first

> 📌 **Original scoping document**, kept as a record of the decisions made.
> The project's actual state: [README](../README.md) and the progress table in [02-ROADMAP.md](02-ROADMAP.md).

**MVP definition = Phase 1.** A **single-account EVM** wallet, secure and beautiful, on **a single network** to start with (ideally the **Sepolia testnet** to test without risk, then Ethereum mainnet).

> Why EVM first: the EVM key also works on BNB Chain and Polygon (same addresses). So we build the base for 3 chains at once, without the complexity of UTXOs (Bitcoin) or Ed25519 (Solana).

## 6.1 Exact MVP scope

### ✅ In the MVP
1. **Setup & foundation**
   - Expo project (dev build) + strict TypeScript.
   - `polyfills.ts` (secure randomness) imported first.
   - Minimal design system: dark theme, `Card`, `Button`, typography.
2. **Onboarding**
   - Welcome screen (create / import).
   - **Create**: generating a BIP-39 seed (12 words).
   - **Backup**: showing the seed (screenshot-protected screen) + "I've written it down" button.
   - **Verify**: re-selecting a few words to confirm.
   - **Import**: pasting an existing BIP-39 seed (validated).
3. **Local security**
   - Setting a **PIN**.
   - Enabling **biometrics**.
   - **Encrypted** seed stored in SecureStore.
   - **Unlock** screen at launch + auto-lock.
4. **EVM account**
   - Derivation `m/44'/60'/0'/0/0` → 1 `0x...` address.
5. **Home**
   - Showing the address (shortened) and the **ETH balance** (via RPC).
6. **Receive**
   - Full address + **QR code** + copy.
7. **Send**
   - Enter/scan an address + amount.
   - **Gas** estimate.
   - **Confirmation screen** (recipient, amount, fees).
   - Local signing + broadcast + hash returned.

### ❌ Not in the MVP (later phases)
- Other networks (BNB, Polygon) → phase 2.
- ERC-20 tokens → phase 2.
- Transaction history → phase 2.
- Fiat prices / aggregated portfolio → phase 2.
- Bitcoin → phase 3. Solana → phase 4.
- Multiple accounts, WalletConnect, swap → advanced phases.

## 6.2 Recommended build order (within the MVP)

Building in this order guarantees that security is tested before touching the network:

1. Project foundation + polyfills + design system.
2. `crypto/` module: mnemonic (BIP-39) + HD derivation (BIP-32/44) → **unit tested**.
3. `security/` module: SecureStorage (encryption) + PIN + biometrics.
4. `WalletService`: create / import / unlock, wired to the 2 modules above.
5. Onboarding UI flow (welcome → create → backup → verify → set-pin).
6. Unlock screen + auto-lock.
7. `EvmAdapter`: `getBalance` (read-only first).
8. Home (shows balance) + Receive (QR).
9. Send (build tx → confirm → sign → broadcast) **on testnet only at first**.

## 6.3 Definition of Done for the MVP

The MVP is done when **all of this is true**:

- [ ] I create a wallet, I see my seed (screenshot-protected screen), I verify it.
- [ ] I close and reopen the app → it asks for my PIN/biometrics.
- [ ] After reinstalling, I import my seed and **get the same address back**.
- [ ] My seed imported into MetaMask gives **the same EVM address** (BIP-39/44 proof).
- [ ] I see my ETH balance (testnet).
- [ ] I receive test ETH (address/QR) and the balance updates.
- [ ] I send test ETH with confirmation, and I get the transaction hash.
- [ ] **No network request contains a seed or key** (checked with a proxy).
- [ ] No `console.log` of a secret.

## 6.4 Prerequisites before starting to code

When you tell me "go, let's code", I'll need to know:
1. **iOS, Android, or both** as the priority for the first build?
2. Do you have an **EAS / Expo account** for dev builds? (required, Expo Go isn't enough).
3. Do we start on the **Sepolia testnet** (recommended, zero risk)? OK?
4. An **RPC provider** (Alchemy/Infura, free plan): I'll guide you through the key.

---

### Next step
The plan is ready. As soon as you approve it (and answer the 4 questions above), I scaffold the project and start the MVP in the order of §6.2.
