# Kalyx Wallet: browser extension and web dashboard

A Manifest V3 extension for Chromium (Chrome, Brave, Edge), built with WXT.
It reuses the app's core (`../src`: key derivation, vault, networks,
EVM / Solana / Bitcoin / TON adapters); only the interface and the platform
adapters are specific to the extension.

The same code also serves the **web dashboard** (`web/`, published on
app.kalyxwallet.com): the same screens, but linked to the phone and holding no key at all.

```bash
cd extension
npm install          # extension dependencies only (not the app's)
npm run build        # → .output/chrome-mv3
npm run typecheck    # strict TypeScript
npm test             # unit tests (Vitest, fake browser)
npm run test:smoke   # loads the extension in Chromium and walks through the screens
npm run build:web    # web dashboard → .output/web (or KALYX_WEB_OUT)
npm run test:web     # test build of the dashboard + walkthrough in Chromium
npm run icons        # regenerates the icons from ../assets/icon.png
```

The public WalletConnect ID is provided at build time through the
`WALLETCONNECT_ID` variable; it isn't written in the repository.

Load it for development: `chrome://extensions` → "Developer mode" →
"Load unpacked" → `extension/.output/chrome-mv3`.

## Two modes

- **Standalone wallet**: a phrase created or imported in the extension,
  encrypted in a local vault (scrypt calibrated to the device + AES-256-GCM),
  unlocked by password or passkey.
- **Phone companion**: the extension links to the Kalyx app through
  WalletConnect and holds no key; every signature is approved on the
  phone. A regular heartbeat lets the app show the real state of the
  connection (online, silent, expired).

## Web dashboard (`web/`)

- `shim.ts` provides the extension's `browser` API on top of browser
  storage; `host.ts` wires the extension's modules in "phone only" mode
  (importing or creating a phrase is refused).
- Linking only: QR code, "Open in the app" button on a phone, a link to
  copy. Automatic sign-out after 30 minutes of inactivity.
- The build writes `_headers` (strict CSP with Trusted Types, HSTS…) and
  `.well-known/security.txt`.
- AI Copilot with the user's own key (DeepSeek, OpenAI, Anthropic,
  Gemini…): the key stays in the browser; no address or recovery phrase
  is ever sent to the provider.

## What comes from the app

Balance computation (`../lib/portfolio/holdings`) and the history's anti-spam
sorting (`../lib/historyTrust`) are the app's own, shared as is.
At build time, a few modules are replaced for the extension only
(`scripts/registryPlugin.ts`), among them:

- the network registry → `lib/chainRegistry.ts`;
- the app's technical log → `lib/noLog.ts` (the extension keeps no
  log).

No API key is bundled: calls that need one go through the Kalyx relay
(Cloudflare). Native balances go through public RPCs.

## dApp bridge

```
page (dApp) ── inpage.js (MAIN world: EIP-1193 + EIP-6963, Wallet Standard)
                 │ window.postMessage (same origin, same window)
              relay.js (isolated script, top frame only) ── port ──►
              service worker: origin read from CHROME, per-site permissions,
              per-site network, separate approval window (approval.html)
```

`inpage.js` is registered dynamically (`scripting`), preceded by
`inpage-flag.js` when "Kalyx as default" is on (it then also takes
`window.ethereum`). Nothing is contacted until a page addresses a
wallet. Signature requests open in the approval window, with an
explanation of the transaction and a risk score.

## Interface

- `ui/picker.ts`: the Kalyx picker (networks, tokens, languages, currencies…)
  that replaces the browser's `<select>`: a sheet with logos, search and
  keyboard navigation.
- `ui/sheet.ts`: sheets (bottom of the screen on mobile, a centered window from
  600 px wide).
- Texts: `ui/i18n.ts` (French, English) and `ui/locales/` (13 other languages).

## Security

See [SECURITY.md](../SECURITY.md) and the
[disclosure policy](../docs/security/VDP.md).
