# 5. Security risks to avoid

This is **the most important document**. In a non-custodial wallet, a single flaw = lost funds, with no way back. The rule: **security always comes before features and before deadlines.**

## 5.1 Key & seed management

| Risk | Countermeasure |
|--------|---------------|
| Seed/key stored in clear text (e.g. AsyncStorage) | **Never.** Only in `expo-secure-store` (Keychain/Keystore), + an AES-GCM layer encrypted with a key derived from the PIN/biometrics. |
| Private key lingering in memory | The clear-text key exists **only during signing**, in `KeyManager`, then it is zeroed (zeroize `Uint8Array`). Never stored in global state. |
| Seed logged by mistake | Absolute ban on `console.log` of a seed/key. A lint/CI rule blocks it. Logs disabled in production. |
| Seed sent over the network | No network call may contain a secret. To be checked with a proxy (Charles/mitmproxy): only **public addresses** go out. |
| Weak randomness at generation | `react-native-get-random-values` imported **first of all**. Never use `Math.random()` for crypto. |

## 5.2 Sensitive screens (showing the seed)

| Risk | Countermeasure |
|--------|---------------|
| Screenshot / screen recording of the seed | `FLAG_SECURE` on Android, content hidden in the iOS app switcher preview, on seed/backup screens only. |
| Seed copied to the clipboard | Avoid it as much as possible; if copied, clear the clipboard after a short delay and warn the user. |
| Seed visible in the background (app switcher) | Privacy screen (overlay/blur) when the app goes to the background. |
| A user screenshotting their seed "to keep it" | Explicit UX warning: "don't take a photo, write it on paper". |

## 5.3 Local authentication

| Risk | Countermeasure |
|--------|---------------|
| Weak PIN / brute force | Minimum length, **progressive delay** and temporary lockout after N attempts. PIN stored **hashed** (never in clear text). |
| Bypassing biometrics | Biometrics **unlock** access to the encryption key stored in the secure enclave; they don't replace encryption. PIN fallback. |
| No re-locking | Auto-lock after inactivity + lock when going to the background. |

## 5.4 Transactions

| Risk | Countermeasure |
|--------|---------------|
| Unintended send / wrong amount | Mandatory confirmation screen showing recipient, amount, fees, network. Nothing goes out without an explicit tap. |
| Malformed address / wrong network | Strict per-chain address validation + EVM checksum. Warn if the address has never been used. |
| Absurd gas fees | Estimate + safeguards (maximum cap), fees clearly shown in fiat. |
| Phishing / wrong copied address (clipboard hijacking) | Show the full address at confirmation, allow QR scanning, compare beginning/end. |

## 5.5 Platform & environment

| Risk | Countermeasure |
|--------|---------------|
| Rooted / jailbroken device | Detection (phase 5) + strong warning; secure storage is less reliable there. |
| Man-in-the-middle network | HTTPS only, pin RPC endpoints if possible, reject unencrypted traffic. |
| Fake app / malicious clone | App signing, distribution through official stores only. |
| Malicious deep links | Validate and sanitize every incoming deep-link parameter before acting. |

## 5.6 Supply chain

| Risk | Countermeasure |
|--------|---------------|
| Compromised npm dependency (seed theft) | Minimize dependencies, prefer `@noble`/`@scure` (audited, zero dependencies). Lockfile committed, `npm audit` in CI, controlled updates. |
| Package typosquatting | Check every package name, pin versions, review updates of crypto dependencies. |
| Malicious postinstall scripts | Audit install scripts, `--ignore-scripts` when possible. |

## 5.7 What we NEVER do

- ❌ Write our own crypto (encryption, curves, derivation).
- ❌ Send a seed/key to a server, even "just for a backup".
- ❌ Store a secret outside secure storage.
- ❌ Log a secret, even in debug.
- ❌ Hold real funds before an **external security audit** (see phase 5).

## 5.8 Checklist before any production release

Status as of October 3, 2026 (open beta):

- [x] No `console.log` of a secret: "Anti-log de secret" CI guard.
- [ ] Network proof: no request contains a key/seed (to do with an inspection proxy).
- [x] Exported seed = same addresses as a reference wallet: test vectors in `src/crypto/*.test.ts`.
- [x] Seed screens protected against screenshots (`useNoScreenCapture`).
- [x] PIN brute force limited and tested (wall clock + monotonic clock, `lib/walletPinLockout.test.ts`).
- [x] Auto-lock + background lock (`ui/AutoLock.tsx`).
- [ ] Clean `npm audit`: remaining alerts via `@walletconnect/web3wallet` (see [11-CARTE-AUDIT.md](11-CARTE-AUDIT.md), E4).
- [x] Over-the-air (OTA) updates: only JavaScript code can be replaced, and only for APKs of the SAME version (`runtimeVersion` = app version), on the `production` channel. No permission or native module changes without a new APK. Publishing is restricted to the project's EAS account (2FA required). To do: code signing of updates (expo-updates code signing).
- [x] Releases published with their SHA-256 checksum.
- [ ] External security review done.
