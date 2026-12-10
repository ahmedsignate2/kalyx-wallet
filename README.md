# 🔐 Kalyx Wallet

### Secure. Non-custodial. Multi-chain.

[![CI](https://github.com/ahmedsignate2/kalyx-wallet/actions/workflows/ci.yml/badge.svg)](https://github.com/ahmedsignate2/kalyx-wallet/actions/workflows/ci.yml)
[![CodeQL](https://github.com/ahmedsignate2/kalyx-wallet/actions/workflows/codeql.yml/badge.svg)](https://github.com/ahmedsignate2/kalyx-wallet/actions/workflows/codeql.yml)
[![OpenSSF Scorecard](https://api.scorecard.dev/projects/github.com/ahmedsignate2/kalyx-wallet/badge)](https://scorecard.dev/viewer/?uri=github.com/ahmedsignate2/kalyx-wallet)
![Bêta ouverte](https://img.shields.io/badge/statut-b%C3%AAta%20ouverte-DDB565)
![Non-custodial](https://img.shields.io/badge/keys-non--custodial-2ea44f)
![64 réseaux](https://img.shields.io/badge/r%C3%A9seaux-64-5B8CFF)
![15 langues](https://img.shields.io/badge/langues-15-informational)
![No independent audit](https://img.shields.io/badge/security%20audit-none%20yet-orange)
[![License: proprietary, source-available](https://img.shields.io/badge/license-proprietary%20%C2%B7%20source--available-lightgrey)](LICENSE)
[![Security policy](https://img.shields.io/badge/security-policy-critical)](SECURITY.md)
[![Vulnerability disclosure program](https://img.shields.io/badge/VDP-open-494649)](docs/security/VDP.md)

Kalyx Wallet est un **wallet crypto non-custodial** pour Android, accompagné d'une **extension navigateur** (bêta), d'un **tableau de bord web**, d'une **mini-app Telegram** et d'un **bot Telegram**. Il est construit avec **React Native, Expo et TypeScript** (l'extension : TypeScript, WXT, Manifest V3).

Les clés sont générées et gardées **sur l'appareil où vous les créez — le téléphone, ou l'ordinateur avec l'extension — et nulle part ailleurs**. Kalyx n'a aucun serveur de conservation, aucun compte, aucune télémétrie. Le web et Telegram ne signent jamais : chaque opération est validée sur le téléphone. L'extension peut aussi fonctionner **sans aucune clé** (mode compagnon) : elle relaie chaque signature à l'app du téléphone.

> 🚀 **Bêta ouverte.** L'app est utilisable et gratuite, et vos retours façonnent la suite :
> Telegram [@kalyxntw](https://t.me/kalyxntw) · X [@kalyxntw](https://x.com/kalyxntw) · support@kalyxwallet.com
>
> ⚠️ Kalyx n'a pas fait l'objet d'un **audit de sécurité indépendant** et est développé par une seule personne. N'y placez pas de montants que vous ne pouvez pas perdre.

| | |
|---|---|
| 📲 **Télécharger (Android)** | [kalyxwallet.com/download](https://kalyxwallet.com/download) — APK + empreinte SHA-256 sur [kalyx-wallet-release](https://github.com/ahmedsignate2/kalyx-wallet-release/releases/latest) |
| 🧩 **Extension navigateur (bêta)** | Chrome, Edge, Brave : portefeuille complet (clés chiffrées sur l'ordinateur) ou **mode compagnon** (clés sur le téléphone, chaque signature validée dans l'app). EVM, Solana, Bitcoin, TON. |
| 🖥️ **Tableau de bord web** | [app.kalyxwallet.com](https://app.kalyxwallet.com) — la même interface que l'extension, reliée au téléphone par QR (WalletConnect) : aucune clé, aucun mot de passe |
| ✈️ **Telegram** | Mini-app (le tableau de bord web) + bot : cours, gas, analyse de token, alertes de prix |
| 🌐 **Site** | [kalyxwallet.com](https://kalyxwallet.com) — FAQ, confidentialité, conditions, mentions légales |

---

## 📱 Aperçu

| Accueil | Marché | Swap | Gagner |
| :---: | :---: | :---: | :---: |
| <img src="docs/screenshots/02-home.jpg" width="190" /> | <img src="docs/screenshots/03-market.jpg" width="190" /> | <img src="docs/screenshots/04-swap.jpg" width="190" /> | <img src="docs/screenshots/09-earn.jpg" width="190" /> |

| Sécurité | Code de contrainte | Liste blanche | Autorisations |
| :---: | :---: | :---: | :---: |
| <img src="docs/screenshots/10-security.jpg" width="190" /> | <img src="docs/screenshots/11-duress.jpg" width="190" /> | <img src="docs/screenshots/12-whitelist.jpg" width="190" /> | <img src="docs/screenshots/13-approvals.jpg" width="190" /> |

| Bienvenue | Envoyer | Explorer | Réglages |
| :---: | :---: | :---: | :---: |
| <img src="docs/screenshots/01-welcome.jpg" width="190" /> | <img src="docs/screenshots/05-send.jpg" width="190" /> | <img src="docs/screenshots/07-browser.jpg" width="190" /> | <img src="docs/screenshots/08-settings.jpg" width="190" /> |

**Tableau de bord web** : la même interface que l'extension en mode compagnon (voir plus bas).

---

## 🛡️ Sécurité en un coup d'œil

| | |
|---|---|
| **Où sont les clés** | Téléphone : Keystore/Keychain, chiffrées AES-256-GCM sous une clé dérivée du PIN par scrypt. Extension : coffre chiffré sur l'ordinateur (scrypt + AES-256-GCM, mot de passe fort imposé, passkeys en second facteur au choix) — ou aucune clé en mode compagnon. Jamais sur un serveur, jamais sur le web. |
| **Serveur Kalyx** | Aucun pour le wallet : pas de compte, pas de session distante, pas de télémétrie. (Le bot Telegram ne garde que l'identifiant Telegram, la langue et les alertes de prix.) |
| **Signatures** | Chaque demande est expliquée en clair (« Tu vas envoyer 0,25 ETH à … ») avec un **score de risque** (0-100, même moteur dans l'app et l'extension) ; un score élevé impose de maintenir pour signer. Validation par PIN/biométrie sur le téléphone, par mot de passe ou passkey dans l'extension. Le web et Telegram ne font que lire et relayer (WalletConnect). |
| **Avant chaque envoi** | Anti-Drainer (simulation de la transaction), détection d'empoisonnement d'adresse, première fois vers cette adresse, analyse GoPlus des contrats, « maintenir pour envoyer ». |
| **Sous la contrainte** | Un **code de contrainte** ouvre un **portefeuille leurre** : les vrais portefeuilles, contacts et historiques restent invisibles. |
| **Liste blanche** | Envois limités aux adresses approuvées ; un ajout ou une désactivation ne prend effet qu'après **24 h**. |
| **Audit indépendant** | **Aucun à ce jour.** |
| **Signaler une faille** | Programme de divulgation (VDP) sur [Intake Security](https://intakesecurity.io/programs/kalyx-wallet) — ou [signalement privé GitHub](https://github.com/ahmedsignate2/kalyx-wallet/security/advisories/new) ou **security@kalyxwallet.com** ; politique : [docs/security/VDP.md](docs/security/VDP.md), périmètre : [docs/security/SCOPE.md](docs/security/SCOPE.md). Jamais via les Issues publiques. |

## 💸 Frais — transparence

| Opération | Frais Kalyx | Détail |
|---|---|---|
| Envoyer / recevoir | **0 %** | Uniquement les frais du réseau. |
| Swap et bridge (LI.FI, Jupiter, STON.fi, Relay) | **0,5 %** | Taux standard. LI.FI ajoute ses propres frais (0,25 %), affichés dans le devis. Un devis qui ne peut pas porter la commission Kalyx n'est pas proposé. |
| Swap impliquant ETH ou BTC | **0,6 %** | Taux fixe, sans réduction de parrainage. |
| Or (XAUt0) | **≈ 2 % au total** | La commission Kalyx complète le coût du marché jusqu'à 2 % : plus le marché coûte, moins Kalyx prend. |
| Parrainage | **−50 %** | Un filleul paie 0,25 % pendant ses 30 premiers jours, et son premier swap (jusqu'à 100 $) est gratuit. Le parrain a −50 % un mois par ami actif ; à vie, 0,10 % dès 10 amis et 0,05 % dès 25. |
| Achat par carte (Stripe) | **0 %** | Frais de Stripe et du réseau, affichés avant le paiement. |
| Gagner (staking, prêt) | **0 %** | Aucune commission Kalyx. |

Les adresses de perception sont fixées au build (`EXPO_PUBLIC_FEE_RECIPIENT_EVM` / `_SOLANA`), jamais en dur dans le code. Le récapitulatif de swap affiche le taux **réellement** inclus dans le devis (`kalyxFeeApplied`).

## ⚠️ Limites connues

- Pas d'audit de sécurité indépendant.
- Android (APK signé, hors Play Store pour l'instant) ; pas encore d'app iOS. L'extension navigateur est en **bêta**.
- Extension : les passkeys ne fonctionnent pas dans tous les navigateurs (souvent refusées aux extensions sur Android : Mises, Kiwi) ; le mot de passe reste alors la protection.
- Tableau de bord web : TON n'y est pas signable (WalletConnect ne couvre pas TON) ; pas d'onglet Gagner ni de marché (absents de l'extension, dont il reprend l'interface).
- Les correctifs de code JavaScript arrivent par **mise à jour à distance (OTA)**, sans nouvel APK ; ces mises à jour ne sont pas encore signées (voir [docs/05-SECURITE.md](docs/05-SECURITE.md)). Tout changement natif passe par un nouvel APK.
- Plusieurs fonctions dépendent de services tiers (RPC, CoinGecko, GoPlus, LI.FI…) qui peuvent être lents, limités ou indisponibles.
- Pas de wallet matériel (Ledger, Trezor…) pour l'instant.

---

## ✨ Fonctionnalités

### 💼 Portefeuilles et comptes
- Création **BIP-39** (12 ou 24 mots), vérification de la phrase, import par phrase.
- Import par **clé privée** : EVM (hex), Bitcoin (WIF), Solana (base58 / hex / JSON).
- **Recherche des comptes** à l'import (comptes dérivés déjà utilisés).
- **Multi-portefeuilles**, multi-comptes dérivés, **portefeuilles en lecture seule** (adresse suivie, sans clé).
- PIN avec anti-brute-force (horloge murale + monotone), biométrie, verrouillage automatique.
- Sauvegarde **chiffrée** (fichier, mot de passe distinct du PIN, scrypt + AES-256-GCM) et sauvegarde **Google Drive** de tous les portefeuilles.

### 🔗 64 réseaux
**61 réseaux EVM + Bitcoin + Solana + TON**, derrière une même interface d'adaptateur :

Ethereum, BNB Chain, Polygon, Base, Arbitrum, Optimism, Avalanche, Linea, Scroll, Blast, zkSync Era, Gnosis, Mantle, Celo, Berachain, Hyperliquid, Sonic, Cronos, Moonbeam, Metis, Polygon zkEVM, Mode, Manta Pacific, opBNB, Taiko, Unichain, World Chain, Sei, Flare, Kava, Aurora, Fantom, Fraxtal, Ink, Soneium, Abstract, Zora, Lisk, Boba Network, BOB, Immutable zkEVM, Astar, Fuse, Kaia, Gravity, Rootstock, Ronin, ApeChain, Core, ZetaChain, Etherlink, Story, Zircuit, Plume, Morph, Swellchain, Superseed, Hemi, Bitlayer, Merlin, MemeCore, **Bitcoin**, **Solana**, **TON**.

**Réseaux de test** (masqués par défaut, jamais comptés dans le total) : Sepolia, Base Sepolia, Monad Testnet, Solana Devnet, TON Testnet. Une fois affichés, leurs soldes apparaissent dans une section à part de l'accueil, et ils sont utilisables depuis le tableau de bord web. Plus des **réseaux EVM personnalisés** (Chain ID vérifié auprès du RPC).

### 💸 Envoyer et recevoir
- Envoi en 4 étapes : actif → destinataire (contacts, récents, ENS, scan QR) → montant (clavier, bascule devise/jeton, Max moins les frais) → récapitulatif **maintenir pour envoyer**.
- Contrôles : adresse empoisonnée (bloquant), première fois vers cette adresse, contrat destinataire, loyer Solana, réserve de gas, simulation Anti-Drainer.
- Suivi Envoyée → Incluse → Confirmée ; accélération Bitcoin (RBF).
- Recevoir : QR, partage, URI de paiement **EIP-681**, **BIP-21**, **Solana Pay**, **TON Pay** ; WalletConnect Pay.
- Historique tous réseaux : filtres Reçus / Envoyés / Swaps, puces par réseau, recherche, spam replié avec sa raison, alerte d'empoisonnement, **export CSV**.

### 🔄 Échanger et faire fructifier
- **Swap et bridge** : LI.FI (EVM, inter-chaînes), Relay en source secondaire, Jupiter (Solana), STON.fi (TON).
- **Gagner** : staking liquide et prêt — Lido, Rocket Pool, Benqi, Jito, Marinade, Aave, Tonstakers — avec soldes, rendements estimés et retrait.
- Jetons ERC-20, SPL, jettons TON ; jetons non vérifiés masqués ; NFT (galerie, envoi).

### 🔗 dApps
- **WalletConnect v2** (EVM, Solana, Bitcoin), **TON Connect** (pont JS intégré, ton_proof, signData).
- **Navigateur intégré** avec onglets, signatures expliquées (SIWE, EIP-712, Permit/Permit2, ordres NFT), confirmation avant tout changement de réseau demandé par un site.
- **Autorisations de dépense** : liste et **révocation groupée**.
- **Suivi des connexions** : pour chaque site ou extension relié, son dernier signe de vie réel (point vert seulement s'il répond), sa date d'expiration, et une déconnexion immédiate.

### 🧩 Extension navigateur (bêta)
- **Deux modes** : portefeuille complet (coffre chiffré sur l'ordinateur : scrypt + AES-256-GCM, mot de passe fort imposé, jusqu'à 5 passkeys en second facteur) ou **mode compagnon** (aucune clé : tous les portefeuilles et comptes du téléphone reliés par QR, chaque signature validée dans l'app).
- **EVM, Solana, Bitcoin, TON** : soldes agrégés, tokens, NFT, activité, envoyer, recevoir, swap, achat.
- **Pont vers les dApps** : EIP-1193 / EIP-6963, Wallet Standard Solana et Bitcoin ; permissions par site, présence limitée aux sites autorisés au choix.
- **Fenêtre de signature** : explication en clair, simulation (EVM, Solana), **score de risque 0-100** (même moteur que l'app), maintien pour signer quand le score est élevé, mot de passe redemandé par défaut, plafond journalier, rappel de révocation des autorisations.
- **Code de contrainte** (profil leurre), liste blanche, verrouillage automatique et mode parano, sauvegarde chiffrée compatible avec l'app.
- 15 langues, thèmes Nuit / Crème, mode Débutant / Expert. Code : [`extension/`](extension/README.md).

### 🖥️ Web et Telegram
- **Tableau de bord** [app.kalyxwallet.com](https://app.kalyxwallet.com) (ordinateur, navigateur mobile) : **l'interface de l'extension en mode compagnon**, avec le même code (`extension/web/`) : tous les portefeuilles et comptes du téléphone en une liaison (QR), solde agrégé, tokens tous réseaux, NFT, activité, envoyer / recevoir / swap / acheter, autorisations de tokens à révoquer, contacts, réglages, et le **Copilote IA** avec ta propre clé d'API (gardée dans le navigateur, envoyée seulement au fournisseur choisi ; le modèle voit tokens et activité, jamais les adresses). **Il ne détient aucune clé et ne demande aucun mot de passe** : chaque action se valide sur le téléphone ; après 30 min sans activité, la liaison se ferme et le navigateur oublie tout.
- **Bot Telegram** : `/price`, `/gas`, `/scan`, `/alert` (alertes de prix), ouverture de la mini-app — voir [bot/README.md](bot/README.md).

### 🤖 Copilote IA
Assistant intégré qui lit le contexte du portefeuille (jamais les clés ni les adresses) et propose des actions que l'utilisateur valide. Fournisseur au choix avec **votre propre clé** : DeepSeek, OpenAI, Anthropic, Gemini, Groq, OpenRouter, Together, Hugging Face ou point d'accès compatible. La clé est stockée chiffrée sur l'appareil.
- **Chiffres calculés par l'app, pas par le modèle** : répartition, variations 24 h / 7 j / 30 j (avec la base du pourcentage et toutes les contributions), frais Kalyx.
- **Connaît la configuration réelle** de l'utilisateur et ce que chaque réglage bloque (liste blanche, mode débutant, réseaux de test, RPC épinglé, notifications…), et le plan des 34 écrans de l'app.
- **Données à la demande** : historique, performance et **diagnostic en direct** (autorisation des notifications, relais, santé des RPC, chargement des soldes) ne sont chargés que si la question l'exige.
- Suggestions tirées de l'état du wallet ; aucune recommandation d'achat ou de vente.

### 🪙 Or
Onglet **Or** sur l'accueil : solde en grammes et en euros, achat et vente de **Tether Gold (XAUt0, Solana)** en un appui, coût total visé d'environ 2 %.

### 🎁 Parrainage et partenaires
- Code de parrainage par wallet, lien d'invitation, remises côté parrain et filleul (voir Frais). Protections : jamais le même appareil, jamais sa propre adresse, pas de boucle, 5 nouveaux filleuls par jour au plus, et un filleul ne compte qu'après un vrai swap.
- **Accord partenaire** (une personne, une durée) : enrôlement par code à usage unique sur un wallet neuf, adresses EVM et Solana liées par les deux clés. Le décompte se fait **sur la blockchain** : seule la commission réellement reçue compte ([ton-proxy/README.md](ton-proxy/README.md)).

### 🔔 Notifications
Notification à la **réception** de fonds (EVM, Solana, TON, Bitcoin), via le relais Kalyx, sans montant ni adresse dans le texte ; alertes de prix.

### 🧭 Le reste
- Marché (cours, variations, graphiques), **alertes de prix**, notifications, contacts, favoris.
- Thèmes sombre / clair / système, mode Débutant / Expert, **15 langues** (fr, en, es, pt, de, it, nl, pl, tr, ru, ar, hi, zh, ja, ko), 7 devises (USD, EUR…).
- Support intégré (tickets), FAQ, journal de diagnostic (sans aucun secret).

---

## 🏗️ Architecture

```
┌──────────────────────────────┐   ┌──────────────────────────────┐
│  📱 APP (Expo / RN)          │   │  🧩 EXTENSION (extension/)    │
│  app/  écrans Expo Router    │   │  coffre chiffré ou compagnon │
│  ui/   design system (kit)   │◄──┤  pont dApps, signature       │
│  lib/  stores, coffre, WC…   │   │  🖥️ WEB (extension/web) :     │
│                              │◄──┤  même interface, aucune clé  │
└──────────────┬───────────────┘   └──────────────────────────────┘
               │
┌──────────────▼───────────────┐   ┌──────────────────────────────┐
│  🔐 MOTEUR (src/)            │   │  ☁️ SERVICES (Cloudflare)    │
│  BIP-39/32/44/84, SLIP-10    │   │  web/       site Next.js     │
│  adaptateurs EVM/BTC/SOL/TON │   │  bot/       bot Telegram      │
│  tx, simulation, sécurité    │   │  ton-proxy/ relais Kalyx      │
│  swap, earn, WC, TON Connect │   │  (aucun ne voit de clé)       │
└──────────────────────────────┘   └──────────────────────────────┘
```

`src/` est le moteur TypeScript (sans React) exposé par `src/index.ts`. L'app, l'extension, le tableau de bord web et les tests l'utilisent tous de la même façon. Le tableau de bord web n'est pas un second code : c'est l'interface de l'extension, construite comme un site (`extension/web/`), en mode compagnon.

### 🔑 Dérivation

| Réseau | Chemin | Courbe |
|---|---|---|
| EVM (tous) | `m/44'/60'/0'/0/i` | secp256k1 |
| Bitcoin | `m/84'/0'/0'/0/i` (SegWit natif) | secp256k1 |
| Solana | `m/44'/501'/i'/0'` | ed25519 (SLIP-0010) |
| TON | `m/44'/607'/0'` (ou phrase TON native) | ed25519 (SLIP-0010) |

### 📁 Structure

```
kalyx-wallet/
├── app/              Écrans (Expo Router)
├── ui/               Design system (ui/kit), écrans partagés (ui/web : ancien tableau de bord, plus déployé)
├── extension/        Extension navigateur (WXT, MV3) ; extension/web = tableau de bord app.kalyxwallet.com
├── lib/              Logique applicative : stores, coffre, WalletConnect, TON Connect, earn, IA…
├── src/              Moteur : crypto, chains (evm/btc/sol/ton), tx, swap, wc, tonconnect, security
├── web/              Site kalyxwallet.com (Next.js, Cloudflare)
├── bot/              Bot Telegram (Cloudflare Worker + D1)
├── ton-proxy/        Relais Kalyx (Cloudflare Worker) : clés d'API côté serveur, RPC, devis, parrainage, notifications
├── scripts/          Gardes CI, génération (logos, textes légaux), publication des releases
├── docs/             Documentation technique et de conception
├── .eas/workflows/   Build de production sur EAS + publication (alternative au build local)
└── app.config.ts · eas.json · package.json
```

### 🛠️ Stack

| Domaine | Technologie |
|---|---|
| App | React Native 0.86, Expo SDK 57, Expo Router, TypeScript, Zustand |
| UI | General Sans, Phosphor, Reanimated, react-native-svg |
| EVM | ethers v6 |
| Bitcoin | @scure/btc-signer |
| Solana | @solana/web3.js + transactions construites en interne |
| TON | @ton/core |
| Crypto | @scure/bip39, @scure/bip32, @noble/* |
| Stockage | expo-secure-store, expo-local-authentication |
| dApps | WalletConnect v2, TON Connect |
| Données | Alchemy, Etherscan V2, Helius, TonAPI, CoinGecko, DefiLlama, GoPlus |
| Swap | LI.FI, Relay, Jupiter, STON.fi |
| Web / services | Next.js, Cloudflare Workers, D1, KV |
| Extension | WXT (Manifest V3), TypeScript sans framework, Vite (tableau de bord web) |
| Tests / CI | Jest (app), Vitest (extension), Playwright (tests de bout en bout de l'extension et du web), GitHub Actions |
| Build / distribution | Build local (`eas build --local`) ou EAS Build → GitHub Releases ; mises à jour OTA (EAS Update) |

---

## 🚀 Développer

### Prérequis
- Node.js 20, npm
- Android : Android Studio (SDK + émulateur) ou un téléphone en débogage USB
- Un **build natif** est nécessaire (modules natifs) : Expo Go ne suffit pas

### Installer et lancer

```bash
git clone https://github.com/ahmedsignate2/kalyx-wallet.git
cd kalyx-wallet
npm ci
cp .env.example .env        # puis renseigner les clés utiles
npx expo run:android        # compile et installe l'app de développement
npm start                   # serveur Metro (rechargement du JS)
npm run build:web --prefix extension   # tableau de bord web (extension/.output/web)
```

Guides détaillés : [MOBILE_SETUP.md](MOBILE_SETUP.md) (lancer en local) et [ANDROID_GUIDE.md](ANDROID_GUIDE.md) (Android, builds, releases).

### Variables d'environnement (`.env.example`)

| Variable | Rôle |
|---|---|
| `EXPO_PUBLIC_ALCHEMY_KEY` | RPC, jetons, NFT, simulation (EVM) |
| `EXPO_PUBLIC_ETHERSCAN_KEY` | Historique EVM (Etherscan V2) |
| `EXPO_PUBLIC_COINGECKO_KEY` | Cours et marché |
| `EXPO_PUBLIC_LIFI_KEY` | Swap / bridge |
| `EXPO_PUBLIC_HELIUS_KEY` | RPC et historique Solana |
| `EXPO_PUBLIC_WALLETCONNECT_ID` | WalletConnect (app et tableau de bord) |
| `EXPO_PUBLIC_WALLETCONNECT_PAY_ID` | WalletConnect Pay |
| `EXPO_PUBLIC_RELAY_API_KEY` | Relay (relay.link) : 2ᵉ source de devis cross-chain (facultatif) |
| `EXPO_PUBLIC_GOOGLE_CLIENT_ID` | Sauvegarde Google Drive |
| `EXPO_PUBLIC_FEE_RECIPIENT_EVM` / `_SOLANA` | Perception de la commission de swap (facultatif) |

Ce sont des clés d'API **publiques** (intégrées au JS). Ne mettez jamais une phrase, une clé privée, un PIN ou un mot de passe dans le code ou une variable.

### Tests et CI

```bash
npm run typecheck
npm test

# extension et tableau de bord web
npm ci --prefix extension
npm test --prefix extension
npm run build --prefix extension
npm run test:smoke --prefix extension     # extension chargée dans Chromium
npm run test:web --prefix extension       # tableau de bord web, sous sa CSP de production
```

La [CI](.github/workflows/ci.yml) exécute à chaque push : typecheck strict, tests Jest, garde anti-log de secrets, garde des fichiers interdits (`scripts/check-repo-files.mjs`) et garde d'usage des adresses par chaîne (`scripts/check-address-usage.mjs`) ; pour l'extension : fichiers générés à jour, typecheck, tests, build avec empreinte, build du tableau de bord web. Le relais a ses propres tests : `npm test --prefix ton-proxy`.

Environ 2 800 tests au total (app ~2 360, extension ~330, relais ~140).

Sécurité du dépôt : analyse statique [CodeQL](.github/workflows/codeql.yml), note [OpenSSF Scorecard](https://scorecard.dev/viewer/?uri=github.com/ahmedsignate2/kalyx-wallet) publiée chaque semaine ([workflow](.github/workflows/scorecard.yml)), mises à jour des dépendances par [Dependabot](.github/dependabot.yml) (hebdomadaires, regroupées). Tous les workflows sont en lecture seule par défaut, et leurs actions sont épinglées par empreinte.

---

## 📦 Builds et releases

### Release publique (APK)
L'APK est construit **en local** puis publié sur [kalyx-wallet-release](https://github.com/ahmedsignate2/kalyx-wallet-release) ; [kalyxwallet.com/download](https://kalyxwallet.com/download) sert l'asset `kalyx-wallet.apk` de la dernière release.

```bash
# EAS_BUILD_PROFILE est requis en local : la version (1.0.0) en dépend
EAS_BUILD_PROFILE=production-apk npx eas-cli build --local --platform android --profile production-apk --output kalyx-wallet.apk
sha256sum kalyx-wallet.apk > kalyx-wallet.apk.sha256
```

Puis créer la release `v1.0.0-<code de version>` avec les deux fichiers, **nommés exactement** `kalyx-wallet.apk` et `kalyx-wallet.apk.sha256`, et la marquer comme dernière. Avant de publier : vérifier l'identifiant (`com.kalyx.wallet`), la version, et que le certificat de signature est le même que la release précédente (`apksigner verify --print-certs`), sinon Android refuse la mise à jour.

Alternative sur EAS : pousser sur la branche `release` (`git push origin main:release`) lance [`.eas/workflows/release-production.yml`](.eas/workflows/release-production.yml), qui construit l'APK et le publie avec [`scripts/publish-release.mjs`](scripts/publish-release.mjs) (jeton `GH_RELEASE_TOKEN` dans l'environnement **production** d'expo.dev).

### Mises à jour à distance (OTA)
Les correctifs JavaScript partent sans nouvel APK, sur le canal de chaque variante :

```bash
# production (com.kalyx.wallet, version 1.0.0)
EAS_BUILD_PROFILE=production-apk npx eas-cli update --channel production --platform android --environment production --message "…"
# version de test (com.kalyx.wallet.test, version 0.1.0)
APP_VARIANT=test npx eas-cli update --channel test --environment production --message "…"
```

Une mise à jour n'atteint que les APK de la même version (`runtimeVersion` = version de l'app). Un changement natif (permission, module) exige un nouvel APK.

| Profil (`eas.json`) | Sortie | Canal OTA | Usage |
|---|---|---|---|
| `preview` | APK, version 0.1.0 | — | Testeurs |
| `test` | APK `com.kalyx.wallet.test`, version 0.1.0 | `test` | Version de test installée à côté de la vraie |
| `production-apk` | APK, version 1.0.0 | `production` | Distribution publique (release) |
| `production` | AAB, version 1.0.0 | `production` | Play Store |

`EXPO_PUBLIC_APP_STAGE` vaut **`beta`** en production pendant la bêta ouverte (badge et avertissement Bêta visibles). Le passer à `stable` dans `eas.json` pour la sortie définitive.

Vérifier un APK téléchargé :

```bash
sha256sum -c kalyx-wallet.apk.sha256
```

---

## 🗺️ État du projet

**En place :** wallet EVM / Bitcoin / Solana / TON · multi-portefeuilles et lecture seule · PIN, biométrie, verrouillage · code de contrainte · liste blanche · sauvegarde chiffrée et Google Drive · envoi avec simulation et anti-empoisonnement · historique filtrable et CSV · swap / bridge · Gagner · WalletConnect et TON Connect · navigateur dApps · révocation d'autorisations · suivi des connexions · extension navigateur (complète ou compagnon) · tableau de bord web et mini-app Telegram · bot Telegram · Copilote IA (configuration, diagnostic à la demande) · onglet Or · parrainage et accord partenaire vérifié sur la blockchain · notifications de réception · mises à jour OTA · alertes de prix · 15 langues · réseaux de test.

**À venir / à renforcer :**
- [ ] Audit de sécurité indépendant
- [ ] Signature des mises à jour OTA
- [ ] App iOS, Play Store
- [ ] Gagner dans le tableau de bord web ; TON signable depuis le web ; mini-app Telegram sur la nouvelle interface
- [ ] Lightning, multisig / coffre partagé
- [ ] Wallets matériels

---

## 📚 Documentation

| Document | Contenu |
|---|---|
| [SECURITY.md](SECURITY.md) | Modèle de sécurité, signalement de failles |
| [docs/security/VDP.md](docs/security/VDP.md) · [SCOPE.md](docs/security/SCOPE.md) | Programme de divulgation de vulnérabilités : règles, périmètre, délais, safe harbor ([remerciements](docs/security/ACKNOWLEDGMENTS.md)) |
| [PRIVACY.md](PRIVACY.md) · [TERMS.md](TERMS.md) | Confidentialité et conditions (générés depuis le site : `node scripts/gen-legal-md.mjs`) |
| [MOBILE_SETUP.md](MOBILE_SETUP.md) | Lancer l'app en local |
| [ANDROID_GUIDE.md](ANDROID_GUIDE.md) | Android : émulateur, téléphone, builds, releases, OTA |
| [STORE_LISTING.md](STORE_LISTING.md) | Textes de fiche store |
| [CONTRIBUTING.md](CONTRIBUTING.md) | Contribuer |
| [extension/README.md](extension/README.md) | Extension navigateur et tableau de bord web : build, tests, architecture |
| [docs/](docs/) | Conception : cahier des charges, architecture, sécurité, réseaux, TON, design, carte d'audit |
| [bot/README.md](bot/README.md) · [ton-proxy/README.md](ton-proxy/README.md) | Services Cloudflare |
| [docs/vente/](docs/vente/README.md) | Vente : dossier de vente, audit de propriété intellectuelle, annonce, modèle de licence en marque blanche |

---

## 🤝 Contribuer et signaler

- 💡 Suggestions et retours de bêta : Telegram [@kalyxntw](https://t.me/kalyxntw) · X [@kalyxntw](https://x.com/kalyxntw) · ou depuis l'app (Support)
- 🐛 Bugs : GitHub Issues — 🔐 Vulnérabilités : **jamais** en public, à **security@kalyxwallet.com** (accusé immédiat avec numéro de ticket, lu par une personne) ou par le [signalement privé GitHub](https://github.com/ahmedsignate2/kalyx-wallet/security/advisories/new) ([politique](docs/security/VDP.md))

Ne transmettez **jamais** une phrase de récupération, une clé privée, un PIN, un mot de passe ou un jeton. Kalyx ne vous les demandera jamais.

## 💙 Soutenir le projet

Depuis l'app : **Menu → Soutenez-nous** (un appui ouvre l'écran Envoyer pré-rempli). Kalyx est gratuit à l'usage ; une commission de 0,5 % s'applique aux échanges intégrés (voir Frais).

| Réseau | Adresse |
|---|---|
| **BTC** | `bc1qkalyxyueng23j7elpqrk4pcp3thp94u6cs5rkn` |
| **ETH / EVM** (Base, Arbitrum, Ethereum…) | `0x7411b6a0b4df0f3a0bab9fe2c5d5cb47ddbdb69b` |
| **SOL** | `KALYXiXBdhzuEyFuPx9EdoqyaiUcrBTT9k66v4C13jz` |
| **TON** | `kalyxwallet.ton` — `UQBapKtQghRx5Wh1WpscDbNNH9kLIpdd89rSxMU5EJCmVBrU` |

Source unique de ces adresses : [`src/constants/donations.ts`](src/constants/donations.ts) (testée).

## 📄 Licence

**Licence propriétaire, code source consultable** ([LICENSE](LICENSE)) :
- lecture, clonage, build local et recherche en sécurité : **autorisés** ;
- usage commercial, redistribution, revente, forks publics, réutilisation de la marque : **interdits** sans accord écrit ;
- **acquisition** du projet ou **licence commerciale** : possibles — Telegram [@kalyxntw](https://t.me/kalyxntw), X [@kalyxntw](https://x.com/kalyxntw), support@kalyxwallet.com. Documents : [docs/vente/](docs/vente/README.md).

Les bibliothèques tierces restent soumises à leurs propres licences. WalletConnect : « Portions © 2025 Reown, Inc. All Rights Reserved » (licence reproduite dans l'app, écran Licences tierces).

## 👤 À propos

Kalyx Wallet est conçu, développé et maintenu par **un développeur indépendant** (KALYX, entreprise individuelle, France). Pas d'équipe, pas de levée de fonds, pas de serveur de conservation.

---

**Your keys. Your wallet. Your control.**
