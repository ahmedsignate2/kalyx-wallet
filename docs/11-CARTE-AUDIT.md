# Audit map — Kalyx

**Goal:** know what has been checked and what remains. An audit is finished when
every row is ✅. Each type of flaw found gets, where possible, an
**automatic guard** (test or CI check) that stops it from coming back.

Statuses: ✅ checked · ⚠️ partly checked / known caveat · ⬜ to check ·
🛡️ protected by an automatic guard.

Priority: **P0** loss of funds or of a secret · **P1** false information before
signing, data leak · **P2** functionality, comfort.

---

## A. External inputs (everything that comes from outside)

| # | Surface | Files | Prio | Status | Notes |
|---|---|---|---|---|---|
| A1 | Deep links `kalyx://`, `wc:`, `ethereum:`, `bitcoin:`, `solana:`, `ton://`, https links | `ui/DeepLinks.tsx`, `app/+native-intent.tsx` | P0 | ✅ 🛡️ | No link opens a screen directly (e401228). Locked: queued. |
| A2 | QR scanning | `app/scan.tsx`, `src/domain/qr/parse.ts`, `lib/paymentIntent.ts` | P0 | ⬜ | Token resolved on-chain (seen); parser edge cases to review. |
| A3 | dApp browser — EVM provider | `app/(tabs)/browser.tsx`, `lib/dappProvider.ts` | P0 | ✅ 🛡️ | Page token against iframes, https required, EVM address, Chain ID of the request. |
| A4 | dApp browser — TON bridge | `src/domain/tonconnect/jsBridge.ts` | P0 | ✅ 🛡️ | Page token, manifest = page. |
| A5 | WalletConnect (sessions, requests) | `lib/walletconnect.ts`, `ui/WalletConnectHost.tsx` | P0 | ⚠️ | Addresses per namespace, `from` = active account, EIP-712 on another network flagged. `web3wallet` SDK to migrate (vulnerable `elliptic` dependency, not used for our keys). |
| A6 | TON Connect (HTTP / SSE bridge and browser) | `lib/tonconnect/store.ts`, `ui/TonConnectHost.tsx` | P0 | ✅ 🛡️ | Encrypted, authenticated messages; `from` / network / deadline checked; account re-checked at signing. **Fixed:** without emulation, a jetton or NFT transfer hidden in the payload could be signed; now decoded locally (`src/domain/tonconnect/payload.ts`) and blocked. `restoreConnection` limited to the session's wallet. |
| A7 | WalletConnect Pay | `lib/walletconnectPay.ts`, `app/pay.tsx` | P0 | ⚠️ | Methods and networks in a closed list. **Caveat:** the signature is not compared with the chosen amount. |
| A8 | Solana Pay (transaction built by a server) | `app/solana-request.tsx` | P0 | ✅ | Decoded before signing, correct Solana address (e401228). |
| A9 | AI assistant (proposed actions) | `lib/aiActions.ts`, `components/ai/*`, `ui/CopilotSheet.tsx` | P1 | ✅ 🛡️ | Allow list of screens and parameters. Copilot tools (`lib/copilotTools.ts`) to review. |
| A10 | Clipboard (pasting an address) | `app/send.tsx` | P1 | ⬜ | Address poisoning, look-alike addresses. |
| A11 | Phrase / key import | `app/import*.tsx`, `src/domain/keys` | P0 | ⚠️ | Phrase classification checked; input protected against screen capture. |
| A12 | Backup restore (Drive / file) | `src/domain/backup`, `app/restore-drive.tsx`, `lib/googleDrive.ts` | P0 | ✅ | TON phrases accepted, additional wallets imported. Drive OAuth to review (⬜). |

## B. Remote data (can lie)

| # | Source | Prio | Status | Notes |
|---|---|---|---|---|
| B1 | LI.FI / Jupiter swap quotes → transaction to sign | P0 | ✅ 🛡️ | `src/domain/swap/guard.ts`: official LI.FI contract and approval per network, network, token, amount, received at your own address; Solana: paid by us. Re-checked at signing time. Tested on real quotes. |
| B2 | Earn / staking (built transactions) | P0 | ✅ 🛡️ | Hard-coded direct contracts (Aave, Lido, Benqi); LI.FI routes go through the same check as B1. |
| B3 | Token metadata (name, symbol, decimals) | P1 | ⬜ | Symbol spoofing, fake USDC, decimals. |
| B4 | History (spam, address poisoning) | P1 | ⬜ | `lib/historySpam.ts`. |
| B5 | NFTs (metadata, images) | P2 | ⬜ | |
| B6 | RPCs and custom networks | P1 | ⬜ | `lib/customChainsStore.ts`: an RPC can lie about balance, gas, simulation. |
| B7 | Custom tokens | P1 | ⬜ | `lib/customTokensStore.ts`. |
| B8 | GoPlus, simulation | P1 | ✅ | Reasons translated; an outage must not show "safe" (to re-check ⬜). |
| B9 | ENS / TON DNS resolution | P1 | ⬜ | Show the resolved address before sending. |

## C. Signing and sending (vault functions, `lib/walletStore.ts`)

| # | Function | Prio | Status | Notes |
|---|---|---|---|---|
| C1 | `signAndSend` / `sendDraft` (native send, all chains) | P0 | ✅ 🛡️ | A single path for all chains, required memo checked, key wiped. **Fixed:** the send is refused if the active network is not the one displayed (otherwise same address, other network). |
| C2 | `sendToken`, `sendSolToken`, `sendJetton` | P0 | ✅ 🛡️ | **Fixed:** decimals re-read from the contract (EVM `decimals()`, TON via TonAPI) and compared before signing; Solana already checks them (`transferChecked`). |
| C3 | NFT send (EVM, Solana, TON) | P0 | ⬜ | Error message fixed (a9a8fc3). |
| C4 | `executeSwap` | P0 | ✅ 🛡️ | B1 check before key derivation. |
| C5 | `signMessage`, `signTypedData` | P0 | ⚠️ | Decoding and other-network alert; Permit / Permit2 to check. |
| C6 | `sendRawTxOn` | P0 | ⚠️ | Chain ID of the request, EVM `from`. Hex key not wiped. |
| C7 | `signSolanaTransaction(s)`, `signSolanaMessage` | P0 | ✅ | Single decoder (1d974f1). Blockhash refresh to review. |
| C8 | `signBitcoinPsbt`, `signBitcoinMessage`, `bumpBitcoin` | P0 | ⚠️ | PSBT decoded (ed70cdc); RBF to review. |
| C9 | Approval revocation | P1 | ⬜ | `app/approvals.tsx`. |

## D. Secrets and locking

| # | Item | Prio | Status | Notes |
|---|---|---|---|---|
| D1 | Phrase storage (SecureStore, encryption, PIN derivation) | P0 | ✅ ⚠️ | scrypt (N=2¹⁴, random salt) + AES-GCM, SecureStore `WHEN_UNLOCKED_THIS_DEVICE_ONLY`, Android backup disabled. Lockout up to 1 h per attempt. **Fixed:** an attempt is recorded as failed before verification (killing the app no longer gives a free try). **Caveat:** the biometric copy of the phrase is not bound to the fingerprint at the hardware level (documented choice: the Keystore key is lost on reinstall). |
| D2 | PIN attempts, lockout | P0 | ✅ 🛡️ | Counted everywhere (`lib/walletPinLockout.test.ts`). |
| D3 | Biometrics | P0 | ✅ | No fallback to the phone's passcode (1d974f1). |
| D4 | Locking (curtain, windows, hosts) | P0 | ✅ | `app/_layout.tsx`, `SafeModal`, `useLocked`. Auto-lock in the background to re-check (⬜). |
| D5 | Showing the phrase / private key | P0 | ✅ | Key of the displayed network, clipboard cleared, anti-capture. |
| D6 | Encrypted backup export | P0 | ✅ | Biometrics required (C-01). Encryption strength to review (⬜). |
| D7 | Wiping keys from memory | P1 | ⚠️ | `withSigner` wipes; EVM key (hex) can't be wiped. |
| D8 | Logs, diagnostics, support tickets | P1 | ⚠️ | `sanitizeLog`, secret detector; ticket content to review. |
| D9 | Deletion / reset | P0 | ✅ 🛡️ | PIN required and counted. |

## E. Infrastructure

| # | Item | Prio | Status | Notes |
|---|---|---|---|---|
| E1 | Unsigned OTA updates | P0 | ⚠️ | OTA restored (`production` channel): only JavaScript changes, for APKs of the same version; publishing restricted to the EAS account (2FA). Remaining: code signing of updates (expo-updates code signing). |
| E2 | `EXPO_PUBLIC_` variables (no secrets) | P0 | ✅ | Helius key removed. **For the owner to do:** revoke the old key. |
| E3 | Git history (secrets, private files) | P0 | ✅ 🛡️ | History rewritten; `scripts/check-repo-files.mjs` in CI. |
| E4 | Dependencies (`npm audit`) | P1 | ⚠️ | 5 alerts, all via `@walletconnect/web3wallet` (see A5). |
| E5 | TON proxy (Worker) | P1 | ✅ | Strict allow list, no logs. To be redeployed by the owner. |
| E6 | Telegram bot | P2 | ✅ | Signed webhook. Deployed from kalyx-wallet. |
| E7 | Web dashboard (`extension/web`, `web/`) | P1 | ⚠️ | Rebuilt on the extension's companion-mode interface: no key, no password, key creation or import refused (`PHONE_ONLY`), strict CSP with Trusted Types, logout and wipe after 30 min of inactivity, end-to-end test under the published CSP. Remaining: external review (disclosure program). |
| E8 | Native runtime / incompatible OTA | P1 | ✅ | `runtimeVersion` = app version: an update only reaches APKs of the same version. |
| E9 | APK release pipeline | P0 | ✅ | Local build (`eas build --local`) or on EAS; SHA-256 attached, signing certificate checked identical to the previous release. On EAS: `scripts/publish-release.mjs`, GitHub token limited to the releases repo, secret EAS variable. |
| E10 | "Hold to send" in mobile browsers | P2 | ✅ | Long press: no more selection or "Copy" menu interrupting the hold (Android Chrome, iOS Safari, Telegram). |

---

## Automatic guards

In place:
- `scripts/check-repo-files.mjs`: no forbidden file in the repo.
- "Secret anti-log" CI: no `console.log` of a phrase or key in `src/`.
- Tests: PIN lockout, page token, assistant actions, PSBT / Solana decoding, translated signing windows.

- `scripts/check-address-usage.mjs` (CI): any new `account.address` (address of the displayed network) must be reviewed.
- `lib/nativeIntent.test.ts`: no external link opens a screen directly.
- `src/domain/tonconnect/payload.test.ts` + `lib/tonconnect/store.test.ts`: never a blind TON signature.
- `src/domain/swap/guard.test.ts` (+ `guardLive.test.ts`, `EARN_LIVE=1`): swap / Earn quotes checked.
- `src/domain/wc/explain.test.ts`: a plain unsimulated native send is not wrongly flagged; an unsimulated contract call always is.
- `lib/portfolio/testnetBalances.test.ts`: test balances never counted, never another account's.

## Gemini report of 09/28 — checked point by point

| # | Gemini finding | Verdict | Follow-up |
|---|---|---|---|
| 1 | Seed not wiped in `exportPrivateKey` | Real (severity overstated: it requires reading the phone's memory) | Fixed: seed and key wiped. |
| 2 | Seed and BTC key not wiped (WalletConnect) | Real, and worse: the phrase was re-read OUTSIDE the vault | Fixed: goes through `deriveSigner`, wiped after use. |
| 3 | AES key / plaintext not wiped in the vault | Real | Fixed (encryption and decryption). |
| 4 | Inline seed in `revealEvmSigningKey` | Real | Fixed. |
| 5 | TON entropy / seed not wiped | Real | Fixed. |
| 6 | Decimals / symbol on the send screen | Already covered | Decimals re-read from the contract (C2), external links filtered (A1). |
| 7 | Phrase left in state after an abandoned verification | Real | Fixed: wiped when leaving the screen and on lock. |
| 8 | EIP-712: `domain.chainId` not compared | Partial: alert already in place | Strengthened: refused in the vault (browser, WalletConnect, Pay). |
| 9 | Simulated amount as a `Number` | Real (display) | Fixed: integer arithmetic. |
| 10 | "tx: <key>" passes the detector | Real (introduced by the previous audit) | Fixed: only hashes KNOWN to the app pass. |
| 11 | Ticket in the Telegram URL | Leak: no (HTTPS to Telegram, fragment on web); length: real | Ticket limited to 3,500 characters; web fallback to support. |
| 12 | Transaction sent to the AI | Real (automatic) | On-demand analysis, stating what is sent; "safe" no longer in green. |

## Log

| Date | Commit | Rows moved to ✅ |
|---|---|---|
| 2026-09-28 | a9a8fc3 | A3, A4, E3 |
| 2026-09-28 | e401228 | A1, A8, A9 |
| 2026-09-28 | (that commit) | B1, B2, C4 |
| 2026-10-03 | 264abde · 9034d49 · b9bbf69 · d5edd8f | E7 (partial), E9, E10 |
