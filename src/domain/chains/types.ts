/**
 * Architecture de plugins multi-chaînes.
 *
 * Chaque blockchain est un module indépendant qui implémente `ChainAdapter`.
 * Ajouter un réseau EVM (Base, Arbitrum, Avalanche…) = une entrée de config.
 * Ajouter une chaîne non-EVM (Bitcoin, Solana) = un nouvel adapter, sans
 * modifier le reste du wallet.
 *
 * Règle de sécurité : un adapter ne STOCKE jamais de clé privée. La clé est
 * passée en paramètre au moment de signer, puis remise à zéro par l'appelant.
 */

/**
 * Familles de chaînes connues du type. `ton` y figure pour que l'adapter
 * squelette compile et que les points d'extension soient visibles ; aucune
 * chaîne TON n'est enregistrée, et l'adapter refuse toutes les opérations.
 */
export type ChainFamily = 'evm' | 'bitcoin' | 'solana' | 'ton';

export interface ChainConfig {
  /** Identifiant interne stable ('ethereum', 'bnb', 'polygon', 'sepolia'). */
  id: string;
  name: string;
  family: ChainFamily;
  /** chainId EVM (numérique) ; ignoré pour les familles non-EVM. */
  evmChainId?: number;
  /** Clé d'identification pour l'API LI.FI (ex: "1" pour Ethereum, "SOL" pour Solana). */
  lifiKey?: string;
  /** Clé d'identification pour l'API Relay (souvent équivalente, ex: "1", "solana"). */
  relayId?: string;
  nativeSymbol: string;
  nativeDecimals: number;
  rpcUrls: string[];
  /**
   * Réseau à l'arrêt (plus aucun nœud public ne répond) : absent des listes,
   * des soldes et des scans, mais toujours connu (getChain / getAdapter) pour
   * l'historique et les anciennes données en cache.
   */
  retired?: boolean;
  explorerUrl?: string;
  /**
   * API explorateur compatible Etherscan (txlist), en REPLI quand l'API Etherscan V2
   * ne couvre pas ce réseau sur le plan gratuit (ex. Base, Optimism → « Free API access
   * is not supported for this chain »). Base URL SANS query, ex. `https://base.blockscout.com/api`.
   */
  explorerApi?: string | false;
  testnet?: boolean;
  /** Id CoinGecko de la monnaie native (pour le prix fiat). Absent = testnet. */
  coingeckoId?: string;
  /** Plateforme CoinGecko (pour le prix des tokens ERC-20 par contrat). */
  coingeckoPlatform?: string;
}

/** Données publiques d'un compte — jamais de clé privée ici. */
export interface Account {
  chain: string;
  address: string;
  index: number;
  path: string;
}

export interface Balance {
  raw: bigint;
  decimals: number;
  symbol: string;
}

export interface TxSummary {
  /**
   * Réseau d'origine, identifiant Kalyx.
   *
   * INDISPENSABLE, et longtemps absent. Une transaction sans sa chaîne oblige
   * celui qui l'affiche à deviner ses décimales et son symbole — et l'accueil
   * devinait le RÉSEAU ACTIF, alors qu'il agrège l'historique de tous. Un envoi
   * de 1 000 satoshis vu depuis Base ressortait en
   * « 0,000000000000001 ETH » : ni le montant ni la monnaie n'étaient les bons,
   * et la contre-valeur suivait le mauvais symbole.
   *
   * Les analyseurs purs ne la connaissent pas — ils lisent la réponse d'un
   * indexeur, pas une configuration. Ils rendent donc un `TxParsed`, et c'est
   * l'adaptateur qui l'estampille : il est le seul à savoir de quelle chaîne il
   * parle, et il est le passage obligé de tous les analyseurs.
   */
  chain: string;
  hash: string;
  from: string;
  to: string;
  value: bigint; // plus petite unité (wei)
  timestamp: number; // unix (secondes)
  direction: 'in' | 'out' | 'self';
  status: 'success' | 'failed' | 'pending';
  type?: string;
  asset?: string;
  decimals?: number; // e.g. "SWAP", "TRANSFER", "NFT"
  description?: string; // Texte lisible fourni par l'indexeur (ex: Helius)
  /**
   * TON : hachage NORMALISÉ (hex) du message externe qui a déclenché cette
   * transaction. C'est l'identifiant rendu juste après un envoi — et il diffère
   * du hachage de la transaction (`hash`). Sans lui, l'écran de suivi cherchait
   * l'un sous le nom de l'autre et restait sur « en attente » après une
   * transaction confirmée.
   */
  messageHash?: string;
  /**
   * Adresse du TOKEN transféré (contrat ERC-20/721, mint SPL, maître de jetton
   * TON). Le symbole seul ne suffit pas à juger un token : n'importe qui peut
   * déployer un « USDT ». C'est sur elle que le filtre anti-spam se fonde.
   */
  contract?: string;
  /** Identifiant d'un NFT transféré. */
  tokenId?: string;
  /**
   * Tous les mouvements d'une même transaction, quand il y en a plusieurs : un
   * swap sort un token et en fait entrer un autre. Sans eux, l'une des deux
   * jambes disparaissait (dédoublonnage par hachage) et un échange se lisait
   * comme un simple envoi.
   */
  legs?: TxLeg[];
  /**
   * Transaction SIGNÉE par le propriétaire (il en est l'expéditeur). Un faux
   * token peut émettre un « transfert depuis toi » sans ta signature : c'est
   * ainsi que « EṬH » ou « UṢDC » apparaissent comme des envois. `undefined`
   * quand la source ne permet pas de le savoir.
   */
  byOwner?: boolean;
  /**
   * Numéro de bloc, seulement quand l'indexeur n'a pas fourni d'horodatage :
   * l'adaptateur s'en sert pour retrouver la date (sinon « 1er janvier 1970 »).
   */
  block?: number;
}

/** Un mouvement de valeur à l'intérieur d'une transaction. */
export interface TxLeg {
  direction: 'in' | 'out';
  value: bigint;
  /** Symbole ; absent pour la monnaie native du réseau. */
  asset?: string;
  decimals?: number;
  contract?: string;
  tokenId?: string;
  /** NFT (ERC-721/1155). */
  nft?: boolean;
}

/**
 * Transaction analysée, avant estampillage de la chaîne.
 *
 * C'est ce que rendent les analyseurs purs (`parseBtcTx`, `parseSolanaTx`,
 * `parseTxList`, …). Le type le dit, donc TypeScript refuse de laisser passer
 * une liste non estampillée jusqu'à l'interface.
 */
export type TxParsed = Omit<TxSummary, 'chain'>;

export interface TransferParams {
  to: string;
  /** Montant en chaîne décimale saisi par l'utilisateur ("0.5"). */
  amount: string;
}

/** Intention de transfert validée, hors frais/nonce (100 % hors-ligne). */
export interface TransferIntent {
  to: string;
  value: bigint;
  evmChainId: number;
}

/** Transaction complète prête à signer (frais et nonce renseignés). */
/**
 * Transaction prête à signer.
 *
 * Les frais sont exprimés SOIT en EIP-1559 (`maxFeePerGas` +
 * `maxPriorityFeePerGas`), SOIT en legacy (`gasPrice`) — jamais les deux. Cette
 * alternative était absente : le type imposait le 1559, donc l'envoi de la pièce
 * native échouait sur toute chaîne qui ne le propose pas, y compris les réseaux
 * personnalisés que l'utilisateur ajoute lui-même.
 */
export interface UnsignedTx extends TransferIntent {
  nonce: number;
  gasLimit: bigint;
  maxFeePerGas?: bigint;
  maxPriorityFeePerGas?: bigint;
  /** Frais legacy (type 0) : renseigné seulement si la chaîne n'a pas l'EIP-1559. */
  gasPrice?: bigint;
}

export interface ChainAdapter {
  readonly config: ChainConfig;

  /** Dérive le compte #index (données publiques uniquement). */
  deriveAccount(seed: Uint8Array, index?: number): Account;

  /** Solde natif (réseau). */
  getBalance(address: string): Promise<Balance>;

  /** Récupère le bytecode déployé à une adresse (pour EVM). */
  getCode?(address: string): Promise<string>;

  /** Récupère les détails d'une transaction par son hash (pour EVM). */
  getTransaction?(hash: string): Promise<any>;

  /** Récupère les données de frais actuelles (pour EVM). */
  getFeeData?(): Promise<any>;

  /** Historique des transfers natifs (réseau). Liste vide si indispo. */
  getHistory(address: string): Promise<TxSummary[]>;

  /** Construit + valide une intention de transfert (hors-ligne). */
  buildTransfer(params: TransferParams): TransferIntent;

  /** Complète l'intention avec nonce + frais estimés (réseau). */
  prepareTransfer(
    from: string,
    params: TransferParams,
    /** Frais EIP-1559 imposés (palier utilisateur) ; sinon suggestion réseau. */
    gas?: { maxFeePerGas: bigint; maxPriorityFeePerGas: bigint },
  ): Promise<UnsignedTx>;

  /** Signe hors-ligne. `privateKey` transite, n'est jamais stockée. */
  signTransaction(tx: UnsignedTx, privateKey: string): Promise<string>;

  /** Diffuse la transaction signée, renvoie le hash (réseau). */
  broadcast(rawSignedTx: string): Promise<string>;
}
