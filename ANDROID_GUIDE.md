# 📱 Kalyx Wallet on Android: guide

Three ways to get the app on a phone, from simplest to most technical:

| I want to… | Path |
|---|---|
| **Use / test** the beta | [1. Install the published APK](#1-install-the-published-apk) |
| **Develop** and see my changes | [2. Development build](#2-development-build-local) |
| **Build and publish** a release | [3. EAS builds and releases](#3-eas-builds-and-releases) |

> The app uses native modules (SecureStore, biometrics, screenshot protection,
> camera, crypto). **Expo Go is not enough**: you need a Kalyx APK (published,
> or built by you).

---

## 1. Install the published APK

1. On the phone, open [kalyxwallet.com/download](https://kalyxwallet.com/download)
   (latest release of [kalyx-wallet-release](https://github.com/ahmedsignate2/kalyx-wallet-release/releases/latest)).
2. Allow "Install unknown apps" for the browser when Android asks.
3. Optional but recommended: check the file before installing it:
   ```bash
   sha256sum -c kalyx-wallet.apk.sha256
   ```

JavaScript fixes arrive as **over-the-air (OTA) updates**, without a new APK; a native change
(permission, module) means a new APK to install over the old one (wallets are kept).

---

## 2. Development build (local)

### Requirements
- **Node.js 20** and npm.
- **Android Studio** (Android SDK, Gradle, emulator): https://developer.android.com/studio
- `ANDROID_HOME` set (Android Studio shows it in SDK Manager):
  ```bash
  export ANDROID_HOME=$HOME/Android/Sdk
  export PATH=$PATH:$ANDROID_HOME/platform-tools
  ```
- An emulator (Device Manager → Create device) **or** a phone with
  **USB debugging** (Settings → About → tap "Build number" 7 times, then
  Developer options → USB debugging).

### Run

```bash
npm ci
cp .env.example .env          # fill in at least ALCHEMY and WALLETCONNECT_ID
npx expo run:android          # builds, installs and starts the app
```

Then, to reload the JavaScript without rebuilding:

```bash
npm start
```

You only need to **rebuild** (`npx expo run:android`) after a native change:
a new native dependency, `app.config.ts`, an Expo plugin.

### Test safely: testnets

1. Create a wallet (Welcome → Create), write down and verify the phrase, choose a PIN.
2. Networks → **Show testnets**.
3. Get tokens from a faucet (Sepolia, Base Sepolia, Solana Devnet, TON Testnet).
4. The home screen shows a **Testnets** section (no value, not in the total);
   Send offers a **Testnet** tab.

---

## 3. EAS builds and releases

Distribution builds run **on EAS** (Expo's servers), or locally with `eas build --local`.

### Profiles (`eas.json`)

| Profile | Output | Version | Use |
|---|---|---|---|
| `preview` | APK | 0.1.0 | Testers |
| `test` | APK `com.kalyx.wallet.test` | 0.1.0 | Test version, OTA channel `test` |
| `production-apk` | APK | 1.0.0 | Public release, OTA channel `production` |
| `production` | AAB | 1.0.0 | Play Store, OTA channel `production` |

API keys (`EXPO_PUBLIC_*`) come from the **EAS environment variables**
(expo.dev → project → Environment variables), `preview` or `production` environment.

### Publish a release (local build)

```bash
EAS_BUILD_PROFILE=production-apk ANDROID_HOME=/path/to/android-sdk \
  npx eas-cli build --local --platform android --profile production-apk --output kalyx-wallet.apk
sha256sum kalyx-wallet.apk > kalyx-wallet.apk.sha256
apksigner verify --print-certs kalyx-wallet.apk   # same certificate as the previous release
```

`EAS_BUILD_PROFILE` is required locally: without it the version is 0.1.0 and the build
fails ("Runtime version mismatch").

Then create the `v1.0.0-<versionCode>` release on
[kalyx-wallet-release](https://github.com/ahmedsignate2/kalyx-wallet-release) with both
files, **named exactly** `kalyx-wallet.apk` and `kalyx-wallet.apk.sha256`, and mark it
as latest: [kalyxwallet.com/download](https://kalyxwallet.com/download) serves it right away.

### Publish a release (on EAS)

The [`.eas/workflows/release-production.yml`](.eas/workflows/release-production.yml) workflow
builds the `production-apk` APK and publishes it with `scripts/publish-release.mjs`.

```bash
git push origin main:release                         # starts the workflow
# or:
npx eas-cli workflow:run release-production.yml
```

One-time requirements on expo.dev:
- **Project settings → GitHub**: link `ahmedsignate2/kalyx-wallet`;
- **Environment variables → production**: `GH_RELEASE_TOKEN` (*Secret* visibility),
  a *fine-grained* GitHub token limited to `kalyx-wallet-release`, with the
  **Contents: Read and write** permission.

### Over-the-air update (OTA)

```bash
node scripts/ota.mjs production "message"   # com.kalyx.wallet, version 1.0.0
node scripts/ota.mjs test "message"         # com.kalyx.wallet.test, version 0.1.0
```

Always go through this script: `eas update` alone doesn't apply the `env` variables from
`eas.json` (relay address, fee addresses, beta stage), and the updated app would lose
the relay. The script injects them and then checks the published bundle.

Only the JavaScript changes; the app downloads the update at launch and applies it at the
next launch. An update only reaches APKs of the same version.

### Beta or stable

`EXPO_PUBLIC_APP_STAGE` (in `eas.json`) is **`beta`** in production during the open
beta: Beta badge and warning on the home screen. For the final release, set it to
`stable`.

---

## 4. Troubleshooting

| Symptom | Lead |
|---|---|
| `expo run:android`: "SDK location not found" | `ANDROID_HOME` not set (see §2). |
| White screen at startup | `npm start -c` (clear the Metro cache). `index.js` must import `./polyfills` first (it does). |
| Empty balances or history | Missing keys in `.env` (Alchemy, Etherscan, Helius): the app stays usable, those screens stay empty. |
| No biometrics | Normal on an emulator without a fingerprint: use the PIN. |
| EAS workflow: "An Expo user account is required" | Start it from expo.dev (linked repository) or log in with `npx eas-cli login`. |
| Publishing: `GH_RELEASE_TOKEN manquant` / HTTP 401-403 | Variable missing from the `production` environment, or token without write access to `kalyx-wallet-release`. |
| Publishing: HTTP 422 | This version (`v<version>-<build>`) is already published. |
| Local build: "Runtime version mismatch" | Add `EAS_BUILD_PROFILE=production-apk` (or `APP_VARIANT=test` for the test version). |
| `eas update`: "Cannot automatically write to dynamic config" | Same cause: set `EAS_BUILD_PROFILE` or `APP_VARIANT`. |
| Website: download link returns 404 | The release asset isn't named exactly `kalyx-wallet.apk`. |
| Update refused by Android | APK signed with a different certificate than the installed version. |
