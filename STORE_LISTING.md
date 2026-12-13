# Store listing kit — Kalyx Wallet

Everything needed to publish Kalyx on the Google Play Store (and the App Store).
The graphic assets are in `assets/store/`.

---

## 1. Graphic assets (ready)

| Asset | File | Dimensions | Status |
|---|---|---|---|
| App icon (build) | `assets/icon.png` | 1024×1024 | ✅ |
| High-resolution icon (Play Console) | `assets/store/play-icon-512.png` | 512×512 | ✅ |
| Android adaptive icon (foreground) | `assets/adaptive-icon.png` | 1024×1024 | ✅ |
| Android adaptive icon (background) | `assets/adaptive-bg.png` | 1024×1024 | ✅ |
| Splash | `assets/splash.png` | 1024×1024 | ✅ |
| **Feature graphic** (Play Store banner) | `assets/store/feature-graphic.png` | **1024×500** | ✅ |
| Phone screenshots | `docs/screenshots/` (base, captions to add — see §4) | 1080×1920+ | 🟡 |

> Regenerate the store assets: `node scripts/gen-store-assets.js` (see §5).

---

## 2. Store copy (FR)

> The French listing text below is published as is in the French store.


**App name:** `Kalyx — Wallet Crypto`

**Short description** (80 chars max):
> Wallet crypto non-custodial : 64 réseaux, swap, staking, dApps. Tes clés, tes cryptos.

**Full description:**

> **Kalyx, ton portefeuille crypto non-custodial, simple et premium.**
>
> Tes clés privées restent sur ton téléphone, chiffrées — jamais sur nos serveurs. Tu gardes le contrôle total de tes fonds.
>
> **✦ 64 réseaux**
> Ethereum, Base, Arbitrum, Optimism, Polygon, BNB Chain, Avalanche… + Bitcoin, Solana et TON. Une seule app pour tout.
>
> **✦ Envoie & reçois**
> Transferts natifs et tokens (ERC-20, SPL), noms ENS (`vitalik.eth`), QR, carnet d'adresses, contrôle du solde avant l'envoi.
>
> **✦ Swap & Bridge intégrés**
> Échange tes tokens et passe d'une chaîne à l'autre, sans quitter l'app.
>
> **✦ Fais fructifier**
> Staking et prêt en quelques touches : Lido, Rocket Pool, Benqi, Jito, Marinade, Aave, Tonstakers.
>
> **✦ Navigateur dApps**
> Uniswap, OpenSea, Aave… directement dans Kalyx, avec WalletConnect, TON Connect et des signatures toujours claires (tu vois ce que tu signes).
>
> **✦ NFT**
> Ta galerie ERC-721 / ERC-1155, métadonnées et collections.
>
> **✦ Sécurité d'abord**
> Déverrouillage biométrique, code PIN, verrouillage automatique, sauvegarde chiffrée, « maintenir pour envoyer », simulation Anti-Drainer avant chaque signature, détection des adresses piégées, révocation des autorisations.
>
> **✦ Protection anti-agression**
> Un code de contrainte ouvre un portefeuille leurre : tes vrais fonds restent invisibles. Liste blanche : les envois ne partent que vers tes adresses approuvées.
>
> **✦ Sur ordinateur et dans Telegram**
> Tableau de bord web et mini-app Telegram, toujours signés sur ton téléphone.
>
> **✦ Suivi & alertes**
> Cours en temps réel, graphiques, répartition du portefeuille, alertes de prix, Copilote IA, 15 langues.
>
> **Kalyx ne détient jamais tes fonds.** C'est un portefeuille non-custodial : tu es seul responsable de ta phrase de récupération. Garde-la précieusement.

---

## 3. Store copy (EN)

**App name:** `Kalyx — Crypto Wallet`

**Short description** (80 chars max):
> Non-custodial crypto wallet: 64 networks, swap, staking, dApps. Your keys, your crypto.

**Full description:**

> **Kalyx — your non-custodial crypto wallet, simple and premium.**
>
> Your private keys stay encrypted on your device — never on our servers. You keep full control of your funds.
>
> **✦ 64 networks** — Ethereum, Base, Arbitrum, Optimism, Polygon, BNB Chain, Avalanche… plus Bitcoin, Solana and TON.
> **✦ Send & receive** — native coins and tokens (ERC-20, SPL), ENS names, QR, address book, balance check.
> **✦ Built-in Swap & Bridge** — trade and move across chains without leaving the app.
> **✦ Earn** — staking and lending: Lido, Rocket Pool, Benqi, Jito, Marinade, Aave, Tonstakers.
> **✦ dApp browser** — Uniswap, OpenSea, Aave… with WalletConnect, TON Connect and clear, readable signatures.
> **✦ NFTs** — your ERC-721 / ERC-1155 gallery.
> **✦ Security first** — biometrics, PIN, auto-lock, encrypted backup, hold-to-send, Anti-Drainer simulation, poisoned-address detection, approval revocation.
> **✦ Anti-coercion** — a duress code opens a decoy wallet; a whitelist keeps sends to approved addresses only.
> **✦ Desktop & Telegram** — web dashboard and Telegram mini app, always signed on your phone.
> **✦ Tracking & alerts** — live prices, charts, portfolio allocation, price alerts, AI Copilot, 15 languages.
>
> **Kalyx never holds your funds.** You alone are responsible for your recovery phrase — keep it safe.

---

## 4. Screenshot plan (to capture from the app)

Capture **6 to 8 screens** (phone, portrait, ≥ 1080×1920). Suggested order + caption to add:

1. **Home / portfolio** — total balance + chart → "All your assets at a glance"
2. **Network list** (with logos) → "64 networks: ETH, Base, Solana, Bitcoin, TON…"
3. **Swap** (quote shown) → "Swap & bridge at the best price"
4. **dApp browser** (premium home) → "Uniswap, OpenSea… in your wallet"
5. **Signing window** (TxPreview / approval) → "You always see what you sign"
6. **Token page** (chart) → "Prices, charts and price alerts"
7. **NFT gallery** → "Your NFT collection"
8. **Security** (biometric unlock / backup) → "Biometrics, PIN, encrypted backup"
9. **Duress code** → "Forced to open it? It opens a decoy."
10. **Earn** → "Put your crypto to work"

Base screenshots are already available in `docs/screenshots/` (home, market, swap, explorer, earn, security, duress code, allow list, approvals, web dashboard).

**How to capture**: run the app (`npm start`), open each screen and take a screenshot (the phone's native button). Tip: use a demo account with a few assets so the visuals look full. Raw captures can then be framed and captioned.

---

## 5. Play Console metadata

- **Category**: Finance
- **Tags**: crypto, wallet, web3, bitcoin, ethereum, defi, nft
- **Privacy policy** (required): https://kalyxwallet.com/privacy (English version: https://kalyxwallet.com/en/privacy).
- **Content rating**: IARC questionnaire (financial app, no sensitive content).
- **Data safety**: Kalyx collects no personal data; keys are stored **locally** and never transmitted (see `PRIVACY.md`).
- **Contact details**: support email.

## 6. Submission checklist
- [x] 512×512 icon
- [x] 1024×500 feature graphic
- [ ] 6–8 captioned screenshots (§4 — base in `docs/screenshots/`)
- [x] Short + full description (FR/EN)
- [x] Privacy policy URL online (kalyxwallet.com/privacy)
- [ ] Content rating questionnaire
- [ ] "Data safety" section
- [ ] Signed AAB build (`npx eas-cli build --profile production --platform android`)
- [ ] Set `EXPO_PUBLIC_APP_STAGE` back to `stable` in `eas.json` when leaving beta
