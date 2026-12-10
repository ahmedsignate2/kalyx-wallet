# Carte d'audit — Kalyx

**But :** savoir ce qui a été vérifié et ce qui reste. Un audit est terminé quand
toutes les lignes sont ✅. Chaque type de faille trouvé reçoit, si possible, une
**garde automatique** (test ou contrôle CI) qui l'empêche de revenir.

Statuts : ✅ vérifié · ⚠️ vérifié en partie / réserve connue · ⬜ à vérifier ·
🛡️ protégé par une garde automatique.

Priorité : **P0** perte de fonds ou de secret · **P1** fausse information avant
signature, fuite de donnée · **P2** fonctionnement, confort.

---

## A. Entrées externes (tout ce qui arrive de l'extérieur)

| # | Surface | Fichiers | Prio | Statut | Notes |
|---|---|---|---|---|---|
| A1 | Liens profonds `kalyx://`, `wc:`, `ethereum:`, `bitcoin:`, `solana:`, `ton://`, liens https | `ui/DeepLinks.tsx`, `app/+native-intent.tsx` | P0 | ✅ 🛡️ | Aucun lien n'ouvre un écran directement (e401228). Verrouillé : mis en attente. |
| A2 | Scan de QR | `app/scan.tsx`, `src/domain/qr/parse.ts`, `lib/paymentIntent.ts` | P0 | ⬜ | Jeton résolu sur la chaîne (vu) ; cas limites du parseur à revoir. |
| A3 | Navigateur dApps — fournisseur EVM | `app/(tabs)/browser.tsx`, `lib/dappProvider.ts` | P0 | ✅ 🛡️ | Jeton de page contre les iframes, https obligatoire, adresse EVM, Chain ID de la demande. |
| A4 | Navigateur dApps — pont TON | `src/domain/tonconnect/jsBridge.ts` | P0 | ✅ 🛡️ | Jeton de page, manifeste = page. |
| A5 | WalletConnect (sessions, requêtes) | `lib/walletconnect.ts`, `ui/WalletConnectHost.tsx` | P0 | ⚠️ | Adresses par espace de noms, `from` = compte actif, EIP-712 autre réseau signalé. SDK `web3wallet` à migrer (dépendance `elliptic` vulnérable, non utilisée pour nos clés). |
| A6 | TON Connect (pont HTTP / SSE et navigateur) | `lib/tonconnect/store.ts`, `ui/TonConnectHost.tsx` | P0 | ✅ 🛡️ | Messages chiffrés et authentifiés, `from` / réseau / échéance vérifiés, compte revérifié à la signature. **Corrigé :** sans émulation, un transfert de jetons ou de NFT caché dans les données était signable ; maintenant décodé localement (`src/domain/tonconnect/payload.ts`) et bloqué. `restoreConnection` limité au portefeuille de la session. |
| A7 | WalletConnect Pay | `lib/walletconnectPay.ts`, `app/pay.tsx` | P0 | ⚠️ | Méthodes et réseaux en liste fermée. **Réserve :** la signature n'est pas comparée au montant choisi. |
| A8 | Solana Pay (transaction construite par un serveur) | `app/solana-request.tsx` | P0 | ✅ | Décodée avant signature, adresse Solana correcte (e401228). |
| A9 | Assistant IA (actions proposées) | `lib/aiActions.ts`, `components/ai/*`, `ui/CopilotSheet.tsx` | P1 | ✅ 🛡️ | Liste blanche d'écrans et de paramètres. Outils du copilote (`lib/copilotTools.ts`) à revoir. |
| A10 | Presse-papiers (coller une adresse) | `app/send.tsx` | P1 | ⬜ | Empoisonnement d'adresse, adresses sosies. |
| A11 | Import de phrase / clé | `app/import*.tsx`, `src/domain/keys` | P0 | ⚠️ | Classification des phrases vérifiée ; saisie protégée contre la capture. |
| A12 | Restauration de sauvegarde (Drive / fichier) | `src/domain/backup`, `app/restore-drive.tsx`, `lib/googleDrive.ts` | P0 | ✅ | Phrases TON acceptées, portefeuilles supplémentaires importés. OAuth Drive à revoir (⬜). |

## B. Données distantes (peuvent mentir)

| # | Source | Prio | Statut | Notes |
|---|---|---|---|---|
| B1 | Devis d'échange LI.FI / Jupiter → transaction à signer | P0 | ✅ 🛡️ | `src/domain/swap/guard.ts` : contrat et autorisation LI.FI officiels par réseau, réseau, jeton, montant, réception chez soi ; Solana : payé par nous. Revérifié au moment de signer. Testé sur devis réels. |
| B2 | Earn / staking (transactions construites) | P0 | ✅ 🛡️ | Contrats directs codés en dur (Aave, Lido, Benqi) ; routes LI.FI passées au même contrôle que B1. |
| B3 | Métadonnées de jetons (nom, symbole, décimales) | P1 | ⬜ | Usurpation de symbole, faux USDC, décimales. |
| B4 | Historique (spam, empoisonnement d'adresse) | P1 | ⬜ | `lib/historySpam.ts`. |
| B5 | NFT (métadonnées, images) | P2 | ⬜ | |
| B6 | RPC et réseaux personnalisés | P1 | ⬜ | `lib/customChainsStore.ts` : un RPC peut mentir sur solde, gas, simulation. |
| B7 | Jetons personnalisés | P1 | ⬜ | `lib/customTokensStore.ts`. |
| B8 | GoPlus, simulation | P1 | ✅ | Raisons traduites ; une panne ne doit pas afficher « sûr » (à revérifier ⬜). |
| B9 | Résolution ENS / DNS TON | P1 | ⬜ | Afficher l'adresse résolue avant envoi. |

## C. Signature et envoi (fonctions du coffre, `lib/walletStore.ts`)

| # | Fonction | Prio | Statut | Notes |
|---|---|---|---|---|
| C1 | `signAndSend` / `sendDraft` (envoi natif, toutes chaînes) | P0 | ✅ 🛡️ | Un seul chemin pour toutes les chaînes, mémo exigé vérifié, clé effacée. **Corrigé :** l'envoi est refusé si le réseau actif n'est pas celui affiché (sinon même adresse, autre réseau). |
| C2 | `sendToken`, `sendSolToken`, `sendJetton` | P0 | ✅ 🛡️ | **Corrigé :** décimales relues sur le contrat (EVM `decimals()`, TON via TonAPI) et comparées avant signature ; Solana les vérifie déjà (`transferChecked`). |
| C3 | Envoi de NFT (EVM, Solana, TON) | P0 | ⬜ | Message d'erreur corrigé (a9a8fc3). |
| C4 | `executeSwap` | P0 | ✅ 🛡️ | Contrôle B1 avant dérivation de la clé. |
| C5 | `signMessage`, `signTypedData` | P0 | ⚠️ | Décodage et alerte autre réseau ; Permit / Permit2 à vérifier. |
| C6 | `sendRawTxOn` | P0 | ⚠️ | Chain ID de la demande, `from` EVM. Clé en hexadécimal non effacée. |
| C7 | `signSolanaTransaction(s)`, `signSolanaMessage` | P0 | ✅ | Décodeur unique (1d974f1). Rafraîchissement du blockhash à revoir. |
| C8 | `signBitcoinPsbt`, `signBitcoinMessage`, `bumpBitcoin` | P0 | ⚠️ | PSBT décodé (ed70cdc) ; RBF à revoir. |
| C9 | Révocation d'approbations | P1 | ⬜ | `app/approvals.tsx`. |

## D. Secrets et verrouillage

| # | Élément | Prio | Statut | Notes |
|---|---|---|---|---|
| D1 | Stockage de la phrase (SecureStore, chiffrement, dérivation du PIN) | P0 | ✅ ⚠️ | scrypt (N=2¹⁴, sel aléatoire) + AES-GCM, SecureStore `WHEN_UNLOCKED_THIS_DEVICE_ONLY`, sauvegarde Android désactivée. Blocage jusqu'à 1 h par essai. **Corrigé :** tentative écrite comme ratée avant la vérification (tuer l'app n'offre plus d'essai gratuit). **Réserve :** la copie biométrique de la phrase n'est pas liée à l'empreinte au niveau matériel (choix documenté : clé Keystore perdue à la réinstallation). |
| D2 | Tentatives de PIN, blocage | P0 | ✅ 🛡️ | Comptées partout (`lib/walletPinLockout.test.ts`). |
| D3 | Biométrie | P0 | ✅ | Pas de repli sur le code du téléphone (1d974f1). |
| D4 | Verrouillage (rideau, fenêtres, hôtes) | P0 | ✅ | `app/_layout.tsx`, `SafeModal`, `useLocked`. Verrouillage auto en arrière-plan à revérifier (⬜). |
| D5 | Affichage de la phrase / clé privée | P0 | ✅ | Clé du réseau affiché, presse-papiers effacé, anti-capture. |
| D6 | Export chiffré des sauvegardes | P0 | ✅ | Biométrie exigée (C-01). Force du chiffrement à revoir (⬜). |
| D7 | Effacement des clés en mémoire | P1 | ⚠️ | `withSigner` efface ; clé EVM (hexadécimal) non effaçable. |
| D8 | Journaux, diagnostics, tickets de support | P1 | ⚠️ | `sanitizeLog`, détecteur de secrets ; contenu des tickets à revoir. |
| D9 | Suppression / réinitialisation | P0 | ✅ 🛡️ | PIN exigé et compté. |

## E. Infrastructure

| # | Élément | Prio | Statut | Notes |
|---|---|---|---|---|
| E1 | Mises à jour OTA non signées | P0 | ⚠️ | OTA rétablie (canal `production`) : seul le JavaScript change, pour les APK de la même version ; publication réservée au compte EAS (2FA). Reste : signature de code des mises à jour (expo-updates code signing). |
| E2 | Variables `EXPO_PUBLIC_` (aucun secret) | P0 | ✅ | Clé Helius retirée. **À faire par toi :** révoquer l'ancienne clé. |
| E3 | Historique git (secrets, fichiers privés) | P0 | ✅ 🛡️ | Historique réécrit ; `scripts/check-repo-files.mjs` en CI. |
| E4 | Dépendances (`npm audit`) | P1 | ⚠️ | 5 alertes, toutes via `@walletconnect/web3wallet` (voir A5). |
| E5 | Proxy TON (Worker) | P1 | ✅ | Liste blanche stricte, aucun journal. À redéployer par toi. |
| E6 | Bot Telegram | P2 | ✅ | Webhook signé. Déployé depuis kalyx-wallet. |
| E7 | Tableau de bord web (`extension/web`, `web/`) | P1 | ⚠️ | Reconstruit sur l'interface de l'extension en mode compagnon : aucune clé, aucun mot de passe, création ou import de clé refusés (`PHONE_ONLY`), CSP stricte avec Trusted Types, déconnexion et effacement après 30 min d'inactivité, test de bout en bout sous la CSP publiée. Reste : revue externe (programme de divulgation). |
| E8 | Runtime natif / OTA incompatible | P1 | ✅ | `runtimeVersion` = version de l'app : une mise à jour n'atteint que les APK de la même version. |
| E9 | Chaîne de publication des APK | P0 | ✅ | Build local (`eas build --local`) ou sur EAS ; SHA-256 joint, certificat de signature vérifié identique à la release précédente. Sur EAS : `scripts/publish-release.mjs`, jeton GitHub limité au dépôt de releases, variable EAS secrète. |
| E10 | « Maintenir pour envoyer » sur navigateur mobile | P2 | ✅ | Appui long : plus de sélection ni de menu « Copier » qui interrompait le maintien (Android Chrome, iOS Safari, Telegram). |

---

## Gardes automatiques

En place :
- `scripts/check-repo-files.mjs` : aucun fichier interdit dans le dépôt.
- CI « Anti-log de secret » : pas de `console.log` de phrase ou de clé dans `src/`.
- Tests : blocage du PIN, jeton de page, actions de l'assistant, décodage PSBT / Solana, fenêtres de signature traduites.

- `scripts/check-address-usage.mjs` (CI) : tout nouvel `account.address` (adresse du réseau affiché) doit être vérifié.
- `lib/nativeIntent.test.ts` : aucun lien externe n'ouvre un écran directement.
- `src/domain/tonconnect/payload.test.ts` + `lib/tonconnect/store.test.ts` : jamais de signature TON à l'aveugle.
- `src/domain/swap/guard.test.ts` (+ `guardLive.test.ts`, `EARN_LIVE=1`) : devis d'échange / Earn contrôlés.
- `src/domain/wc/explain.test.ts` : un simple envoi natif non simulé n'est pas signalé à tort ; un appel de contrat non simulé l'est toujours.
- `lib/portfolio/testnetBalances.test.ts` : soldes de test jamais comptés, jamais ceux d'un autre compte.

## Rapport Gemini du 28/09 — vérifié point par point

| # | Constat Gemini | Verdict | Suite |
|---|---|---|---|
| 1 | Graine non effacée dans `exportPrivateKey` | Réel (gravité surestimée : il faut lire la mémoire du téléphone) | Corrigé : graine et clé effacées. |
| 2 | Graine et clé BTC non effacées (WalletConnect) | Réel, et plus grave : la phrase était relue HORS du coffre | Corrigé : passe par `deriveSigner`, effacé après usage. |
| 3 | Clé AES / clair non effacés dans le coffre | Réel | Corrigé (chiffrement et déchiffrement). |
| 4 | Graine inline dans `revealEvmSigningKey` | Réel | Corrigé. |
| 5 | Entropie / graine TON non effacées | Réel | Corrigé. |
| 6 | Décimales / symbole de l'écran d'envoi | Déjà couvert | Décimales relues sur le contrat (C2), liens externes filtrés (A1). |
| 7 | Phrase laissée dans l'état après vérification abandonnée | Réel | Corrigé : effacée en quittant l'écran et au verrouillage. |
| 8 | EIP-712 : `domain.chainId` non comparé | Partiel : alerte déjà en place | Renforcé : refus dans le coffre (navigateur, WalletConnect, Pay). |
| 9 | Montant simulé en `Number` | Réel (affichage) | Corrigé : calcul entier. |
| 10 | « tx: <clé> » passe le détecteur | Réel (introduit par l'audit précédent) | Corrigé : seuls les hashes CONNUS de l'app passent. |
| 11 | Ticket dans l'URL Telegram | Fuite : non (HTTPS vers Telegram, fragment en web) ; longueur : réel | Ticket limité à 3 500 caractères ; repli web vers le support. |
| 12 | Transaction envoyée à l'IA | Réel (automatique) | Analyse à la demande, avec mention de ce qui part ; « sûr » plus en vert. |

## Journal

| Date | Commit | Lignes passées à ✅ |
|---|---|---|
| 2026-09-28 | a9a8fc3 | A3, A4, E3 |
| 2026-09-28 | e401228 | A1, A8, A9 |
| 2026-09-28 | (ce commit) | B1, B2, C4 |
| 2026-10-03 | 264abde · 9034d49 · b9bbf69 · d5edd8f | E7 (partiel), E9, E10 |
