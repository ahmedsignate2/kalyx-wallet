# Running Kalyx Wallet locally

Quick start for development. For Android in detail (emulator, phone, EAS
builds, releases): [ANDROID_GUIDE.md](ANDROID_GUIDE.md).

## 1. Install

```bash
git clone https://github.com/ahmedsignate2/kalyx-wallet.git
cd kalyx-wallet
npm ci
cp .env.example .env
```

All dependencies (engine, app, web) are in the root `package.json`; `npm ci`
is enough. The website (`web/`), the bot (`bot/`) and the TON relay
(`ton-proxy/`) each have their own `package.json`.

## 2. API keys (`.env`)

The app starts without any key, but some features stay empty without them:

| Variable | Without it… |
|---|---|
| `EXPO_PUBLIC_ALCHEMY_KEY` | Slower public RPCs; no EVM token list and no simulation |
| `EXPO_PUBLIC_ETHERSCAN_KEY` | No EVM history |
| `EXPO_PUBLIC_HELIUS_KEY` | Public Solana RPC (rate-limited) |
| `EXPO_PUBLIC_WALLETCONNECT_ID` | No WalletConnect and no web dashboard |
| `EXPO_PUBLIC_LIFI_KEY` | Limited swap / bridge |
| `EXPO_PUBLIC_COINGECKO_KEY` | Prices subject to the free API's limits |

After changing `.env`, restart with a cleared cache: `npx expo start -c`.

## 3. Run

```bash
npx expo run:android   # native app (Android Studio or USB phone), run again after any native change
npm start              # Metro server: reloads the JavaScript
npm run build:web      # web dashboard (app.kalyxwallet.com) → dist/
```

**Expo Go is not enough**: the app uses native modules (SecureStore,
biometrics, screenshot protection, camera).

## 4. Check before pushing

```bash
npm run typecheck
npm test
node scripts/check-repo-files.mjs
node scripts/check-address-usage.mjs
```

This is what the CI runs on every push.

## 5. Finding your way in the code

| Folder | Content |
|---|---|
| `app/` | Screens (Expo Router) |
| `ui/kit/` | Design system components |
| `extension/` | Browser extension; `extension/web/` = web dashboard and Telegram mini-app |
| `lib/` | Stores, encrypted vault, WalletConnect, TON Connect, earn, AI, i18n (15 languages in `lib/i18n.ts`) |
| `src/` | React-free engine: crypto, chain adapters, transactions, swap, security |

## 6. On-device security (reminder)

- The phrase is encrypted (AES-256-GCM, key derived from the PIN with scrypt)
  in a vault stored in SecureStore (Android Keystore).
- An optional copy protected by the **system biometrics** allows quick
  unlocking.
- The phrase and keys are never in global state: they are decrypted only for
  the time it takes to sign, then wiped.
- Never log, send or commit a secret (the CI checks for it).
