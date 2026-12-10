# kalyx-ton-proxy — relais Kalyx

Cloudflare Worker qui sert de relais à l'app, à l'extension et au site. Les clés d'API
restent ici, côté serveur — jamais dans l'app, où elles seraient partagées par tous les
utilisateurs. Il couvre :

- **TonAPI** (ci-dessous), **RPC** Alchemy / Helius, **API REST** à clé (CoinGecko, LI.FI,
  Relay.link, Etherscan, Helius) ;
- l'**achat** par carte (Stripe, MoonPay) ;
- le **parrainage**, l'**accord partenaire** et le NFT Kalyx (base D1 `REF_DB`) ;
- les **notifications** de réception (Expo Push, webhooks Alchemy, tâche planifiée chaque minute).

```
GET/POST https://<worker>/<mainnet|testnet>/v2/…   → TonAPI (liste blanche)
GET      https://<worker>/health                    → { ok: true }
```

## Sécurité
- **Liste blanche** (`src/routes.ts`) : 10 routes, celles dont l'app a besoin, relevées
  sur TonAPI. Tout le reste → 404. Paramètres inconnus ou hors bornes → 400. Ce
  n'est pas un proxy ouvert : la clé ne peut pas servir à autre chose.
- **POST** : `{ boc }` seul, re-sérialisé, 64 Ko maximum.
- **Débit** par IP (limiteurs Cloudflare) : lectures 30 / 10 s, envois 10 / 60 s.
- **Cache** à la périphérie : cours 60 s, métadonnées de jeton 300 s, état /
  jetons / historique d'une adresse 10 s. **Jamais** le seqno (un seqno périmé
  fait refuser l'envoi suivant), ni le suivi d'une transaction, ni les envois.
- **Quota TonAPI** : il est global à la clé (1 requête/s en gratuit). Une lecture
  en 429 est retentée une fois ; une **diffusion** en 429 ou en panne part par
  TON Center — même BOC, aucun échec visible. Pour un vrai trafic : plan Lite.
- **Origines web** autorisées dans `wrangler.toml` ; l'app native n'envoie pas d'Origin.
- **Aucun journal** : ni adresse, ni message, ni IP. Aucun en-tête TonAPI relayé.

## Déploiement
```bash
cd ton-proxy
npm install
npx wrangler login                 # une fois
npx wrangler secret put TONAPI_KEY # colle la clé TonAPI (jamais dans un fichier)
npx wrangler deploy
curl https://kalyx-ton-proxy.<ton-sous-domaine>.workers.dev/health
```

## Tests
```bash
npm test        # liste blanche et corps POST (node --test)
npm run typecheck
```

## Achat de crypto (MoonPay)

Le même worker signe les URL du widget MoonPay : la **clé secrète** reste ici.

```
GET  /moonpay/currencies                → devises et actifs (cache 1 h)
GET  /moonpay/quote?currencyCode=eth&baseCurrencyCode=eur&baseCurrencyAmount=100
POST /moonpay/url  { currencyCode, walletAddress, baseCurrencyCode, baseCurrencyAmount, paymentMethod, theme }
                                         → { url } signée
```
- Le worker **construit** l'URL (liste fermée de paramètres validés) : ce n'est pas un signeur ouvert.
- URL liée à l'IP de l'appareil (`allowedIpAddress`, obligatoire chez MoonPay pour la production).
- Aucun paramètre de commission : Kalyx n'ajoute aucun frais.
- Signature vérifiée contre le vecteur de test officiel (`src/moonpay.test.ts`).

### Mode test (bac à sable)
```bash
# 1. wrangler.toml : MOONPAY_ENV = "sandbox" et MOONPAY_PUBLISHABLE_KEY = "pk_test_…"
# 2. la clé secrète de test, jamais dans un fichier :
npx wrangler secret put MOONPAY_SECRET_KEY      # sk_test_…
npx wrangler deploy
curl https://kalyx-ton-proxy.<ton-sous-domaine>.workers.dev/moonpay/currencies | head -c 300
```
Cartes de test : https://dev.moonpay.com/widget/sandbox-testing — jamais hors du bac à sable.

### Production
`MOONPAY_ENV = "production"`, `pk_live_…`, `wrangler secret put MOONPAY_SECRET_KEY` (sk_live_…).
Une clé de test avec `production` (ou l'inverse) est refusée net.
Ajouter `kalyxwallet.com` aux domaines autorisés du tableau de bord MoonPay.

## Relais RPC (Alchemy, Helius) — aucune clé dans l'app ni l'extension

```
POST /rpc/alchemy/<réseau>   → Alchemy (JSON-RPC, méthodes en liste blanche, lots ≤ 25)
POST /rpc/helius             → Helius (Solana, méthodes en liste blanche)
POST /v1/erc20  { address, chains: [réseaux] } → tokens ERC-20, 8 réseaux par requête
GET  /nft/<réseau>/<getNFTsForOwner|computeRarity|getFloorPrice>?…  → NFT (paramètres en liste blanche)
POST /v1/prices { tokens: [{ chain, address }] } → prix Alchemy, 25 tokens, gardés 1 min
```
- **Solana** : `/rpc/helius` bascule tout seul sur Alchemy Solana si Helius sature ou n'est pas configuré.
- **Réseaux** : avant de servir un réseau Alchemy, le Worker vérifie `eth_chainId` (mémorisé 1 jour).

**Économie du quota**, pour rester dans les plans gratuits :
- **Une requête pour tous les réseaux** (`/v1/erc20`) au lieu d'une par réseau ; réponse gardée 30 s.
- **Cache à la périphérie** : métadonnées de token 1 jour (communes à tout le monde).
- **Quota mémorisé** : si Alchemy ou Helius répond « quota » (429, capacité mensuelle),
  le Worker le retient (1 min pour un débit, 1 h pour une capacité épuisée) et répond
  aussitôt `503 { error: "quota" }` avec `retry-after`, sans rappeler le fournisseur.
- **Côté clients** : sur ce 503, ou si le Worker lui-même dépasse son quota, l'app et
  l'extension se mettent en pause sur le relais et passent à leurs replis GRATUITS
  (nœuds publics, tokens principaux lus directement). Rien ne casse.
- Les appels qui ne demandent pas de clé (soldes natifs, prix DefiLlama, liste de
  tokens LI.FI…) ne passent PAS par le relais : ils partent directement de l'appareil, sans compter dans le quota.

## Relais des API REST à clé (CoinGecko, LI.FI, Relay.link, Etherscan, Helius)

Chemins et paramètres en liste blanche (`src/apis.ts`) : ce n'est pas un proxy ouvert,
un paramètre inconnu (dont `apikey`, `x_cg_pro_api_key`…) est refusé en 400.

```
GET  /cg/api/v3/<simple/price|simple/token_price/…|coins/<id>|coins/<id>/market_chart|coins/markets|search|search/trending>
GET  /lifi/v1/<quote|tokens|status>                      (devis jamais en cache)
POST /relaylink/quote                                     (corps JSON ≤ 16 Ko)
GET  /etherscan/v2/api?module=account&action=<txlist|tokentx|txlistinternal|tokennfttx>&…
GET  /helius/v0/addresses/<adresse>/<transactions|names>
POST /helius/v0/transactions/simulate                     (corps JSON ≤ 64 Ko)
```
- **Cache partagé** par chemin normalisé (prix 1 min, marchés 2 min, graphiques 5 min,
  listes de tokens 1 h, historiques 10-15 s) ; quota mémorisé **par service**.
- Etherscan répond 200 même en erreur : ces réponses-là ne sont jamais gardées.
- **Requêtes regroupées** : des requêtes identiques simultanées ne déclenchent qu'UN
  appel au fournisseur, partagé entre tous les clients.
- **Copie de secours** : si le fournisseur tombe (quota, panne, clé refusée), le 503
  joint la dernière réponse RÉELLE (`x-kalyx-stale: 1`), d'âge borné : prix 10 min,
  marchés 1 h, graphiques et fiches 6 h, listes de tokens et recherches 1 jour,
  historiques 1 h. Jamais pour un devis ni une simulation.

**Ordre des replis vu par l'appareil** : relais (cache partagé) → fournisseur de
secours côté relais (Helius → Alchemy Solana) → appel direct de l'appareil sans clé
(CoinGecko, LI.FI) → copie de secours du relais → explorateurs Blockscout et nœuds
publics (historique, soldes). Les données sont toujours réelles, au pire datées.
- Côté clients : une clé locale `EXPO_PUBLIC_*` garde l'appel direct (comme avant) ;
  sans clé, le relais ; relais saturé → l'accès public sans clé (CoinGecko, LI.FI,
  Etherscan sans clé → explorateurs Blockscout ; Helius → signatures RPC).

```bash
npx wrangler secret put ALCHEMY_KEY      # clé Alchemy
npx wrangler secret put HELIUS_KEY       # clé Helius
npx wrangler secret put ETHERSCAN_KEY    # clé Etherscan (V2, tous réseaux)
npx wrangler secret put LIFI_KEY         # clé LI.FI
npx wrangler secret put COINGECKO_KEY    # clé CoinGecko « Demo » (facultative : sans elle, chaque appareil appelle CoinGecko lui-même)
npx wrangler secret put RELAY_LINK_KEY   # clé Relay.link (sans elle : pas de devis Relay)
npx wrangler deploy
```
`ALLOWED_EXTENSIONS` (wrangler.toml) : `*` pendant la bêta, puis l'identifiant du store.

Si une clé LI.FI ou Relay.link est refusée (401/403), le relais retente **sans clé** :
le devis reste possible, avec un débit plus faible.

## Parrainage et accord partenaire

```
GET  /referral/status | /referral/code       état et code d'un wallet
POST /referral/register | redeem | link | consume | swap
POST /partner/enroll                          enrôlement partenaire (code à usage unique)
POST /push/register | /push/unregister        jeton Expo Push de l'appareil
POST /hook/alchemy                            webhook Alchemy (signature vérifiée)
POST /search  { q, lang }                     recherche web de l'assistant (Tavily)
```

- Chaque écriture est signée par la clé du wallet ; jamais le même appareil, jamais sa
  propre adresse, pas de boucle, 5 nouveaux filleuls par jour au plus.
- **Accord partenaire** : code à usage unique, enrôlement sur un wallet neuf, adresses
  EVM et Solana liées par les deux clés (`/referral/link`).
- **Relevé de fin de mois** : exporter la base (requêtes dans
  [scripts/partnerExport.md](scripts/partnerExport.md)), puis
  `node --experimental-strip-types scripts/partnerChain.ts export.json sortie.json`.
  Le relevé ne compte que la commission **arrivée sur la chaîne** (Solana, Base, Polygon,
  BNB Chain par nœuds publics ; Ethereum et Arbitrum via Etherscan). Le reste (Optimism,
  commission en SOL ou ETH, échange introuvable) est listé « à contrôler à la main » et
  jamais compté. Le paiement ne dépasse jamais la part prévue de ce qui est arrivé, ni le
  plafond.

Secrets supplémentaires : `ALCHEMY_HOOKS` et `ALCHEMY_NOTIFY_TOKEN` (notifications),
`STRIPE_SECRET_KEY`, `MOONPAY_*`, `NFT_AUTHORITY_KEY`.

## Recherche web de l'assistant (Tavily)

`POST /search { q, lang }` (en-tête facultatif `x-kalyx-device`). Ordre : **cache D1** (la même question, mots
dans n'importe quel ordre, accents et ponctuation ignorés, ne coûte rien : 2 h pour l'actualité, 24 h sinon ; une recherche PROCHE déjà faite, 60 % de mots communs après synonymes, aussi)
→ **15 recherches par appareil et par jour** → **30 par jour pour tout Kalyx** (`SEARCH_DAILY_MAX`) → quota
Tavily (432/433/429 mémorisés) → Tavily. Une limite atteinte répond 429 avec `reason`
(`device_limit`, `daily_limit`, `quota`) : l'app passe à la recherche du fournisseur d'IA (Anthropic, OpenRouter),
sinon à DuckDuckGo + Wikipédia.

```bash
npx wrangler secret put TAVILY_KEY   # facultatif : sans clé, accès « keyless » de Tavily, plus limité
```
