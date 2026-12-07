/**
 * État global du wallet (Zustand).
 *
 * INVARIANTS DE SÉCURITÉ (cf. SECURITY.md) :
 *  - Ni la seed, ni la clé privée ne sont JAMAIS dans ce state.
 *  - Seules des données publiques (adresses) y vivent.
 *  - La seed n'est déchiffrée du coffre qu'à la volée, pour dériver/signer.
 *
 * MULTI-WALLET : plusieurs portefeuilles (seeds indépendantes), chacun avec son
 * coffre chiffré et ses comptes. Le wallet 'primary' garde les clés historiques
 * (aucune migration destructive). Un seul PIN d'app chiffre tous les coffres.
 * MULTI-COMPTES : au sein d'un wallet, plusieurs comptes par index HD.
 */
import { markPinEntered, pinRequiredAgain } from './pinCadence';
import { Address as TonCoreAddress, Cell as TonCell } from '@ton/core';
import { solanaTxDecode } from '../src/domain/wc/solanaTx';
import { formatExportedKey } from '../src/domain/keys/exportKey';
import { deriveBtcSigner, deriveSolanaSigner, discoverAccountIndexes, normalizeAddressCase, parseWatchAddress, revokeCalldata, runRevokeBatch, type RevokeOutcome } from '../src';
// Variantes asynchrones : PBKDF2 TON (100 000 tours) sans figer l'interface.
import { resolveTonKeyAsync, tonPublicKeyFromPhraseAsync } from '../src/domain/chains/ton/tonKeys';
import { base64, base58, hex } from '@scure/base';
import { ed25519 } from '@noble/curves/ed25519';
import { sha256 } from '@noble/hashes/sha256';
import { bytesToHex, hexToBytes, utf8ToBytes } from '@noble/hashes/utils';
import { create } from 'zustand';
import { Wallet, getBytes, isHexString } from 'ethers';
import {
  generateMnemonic,
  getAdapterV2,
  assertCurve,
  signerFromSeed,
  signerFromEvmPrivateKey,
  withSigner,
  type ChainAdapterV2,
  type ChainSigner,
  type SendRequest,
  type BitcoinPendingContext,
  type FeeSpeed,
  mnemonicToSeed,
  deriveEvmAccount,
  normalizeEvmPrivateKey,
  deriveBtcAccount,
  deriveSolanaAccount,
  evmPath,
  btcPath,
  solPath,
  getAdapter,
  hasChain,
  decryptSecret,
  encryptSecret,
  type EncryptedVault,
  assertValidPin,
  lockRemainingMs,
  isWalletError,
  WalletError,
  checkSwapQuote,
  verifyTonSwap,
  tonNeededForMessages,
  STONFI_TON_RESERVE,
  formatInputAmount,
  TonAdapterV2,
  EvmChainAdapter,
  SolanaChainAdapter,
  NATIVE_TOKEN,
  parseAmount,
  type Account,
  type MnemonicStrength,
  type SwapQuote,
  type RawTxRequest,
  listChains,
  addressFromRawKey,
  signerFromRawKey,
  parseImportedKey,
  type ChainFamily,
  type KeyFamily,
  type BackupWallet,
  classifyRecoveryPhrase,
  tonPublicKeyFromPhrase,
  TON_DEFAULT_WALLET_VERSION,
  TON_BIP39_PATH,
  type RecoveryPhraseKind,
  type ChainConfig,
} from '../src';
import { technicalLogger, recordTechnicalLog } from './technicalLogger';
import { addressForChain } from './accountAddress';
import { isRevokeInFlight, markRevokeSent, useRevokeState } from './revokeState';
import { buildAddressIndex, lookupAddress } from './isMyAddress';
import {
  saveVault,
  loadVault,
  hasVault,
  saveAccounts,
  loadAccounts,
  loadAccountsStrict,
  enableBiometricSeed,
  disableBiometricSeed,
  readBiometricSeed,
  readLegacyBiometricSeed,
  purgeLegacyBiometricSeed,
  isBiometricSeedGated,
  hasBiometricSeed,
  saveWalletsList,
  loadWalletsList,
  saveLockState,
  loadLockState,
  commitPinChange,
  rollbackPinChange,
  BACKUP_KEY_VAULT_ID,
  wipeWallet,
  wipeAll,
  upgradeVaultIfUnchanged,
  saveContacts,
  saveRecentRecipients,
  type StoredAccount,
  type WalletMeta,
} from './secureStore';
import { randomAvatarId } from './avatars';
import { authenticate, biometricPrompt } from './biometrics';
import { biometricWriteIsSilent, clearBiometricPin, hasBiometricPin, readBiometricPinRaw, writeBiometricPin } from './biometricPin';
import { submitSolanaSigned } from './solanaSubmit';
import { KV_DEVICE_ONLY, kvGet, kvSet, kvDel } from './kv';
import { isDecoySession, setDecoySession } from './sessionMode';
import { vaultNeedsUpgrade } from '../src/security/vault';
import { aura } from './aura';
import { isLegacyDefaultName } from './walletNames';
import { backupDigest, backupShape, isBackupStale } from './backupDigest';
import { dropSealedSecret, noteBackupChange, sealWalletSecret, wipeAutoSyncOnReset, withSealBatch } from './backupKeys';
import { useSettings } from './settingsStore';
import { usePendingBtc } from './pendingBtc';

/** Réseau actif mémorisé entre deux lancements (non sensible). */
const K_ACTIVE_CHAIN = 'kalyx.activeChain';
/**
 * Portefeuille et compte choisis au dernier lancement.
 *
 * Le réseau actif était persisté, ces deux-là non : `bootstrap` reprenait
 * TOUJOURS `wallets[0]` et l'indice 0. Quelqu'un qui travaille sur son second
 * compte retrouvait donc le principal à chaque retour dans l'app, et devait le
 * resélectionner — en permanence.
 */
const K_ACTIVE_WALLET = 'kalyx.activeWallet';
const K_ACTIVE_ACCOUNT = 'kalyx.activeAccount';
import { VersionedTransaction, Keypair } from '@solana/web3.js';

export const DEFAULT_CHAIN = 'ethereum'; // mainnet par défaut (les testnets sont cachés/optionnels)

/**
 * `onUnlocked` (biométrie) : appelé quand la clé de CETTE demande a été lue —
 * la fenêtre qui l'a lancée arrête alors son délai de garde de l'invite.
 *
 * `isCancelled` (biométrie) : interrogé JUSTE APRÈS la lecture, avant de rendre
 * le secret. Vrai = la fenêtre a abandonné la demande (délai de garde écoulé,
 * feuille fermée) : un Face ID réussi trop tard ne doit plus rien signer en
 * silence, alors que l'utilisateur a peut-être relancé par code (double envoi).
 */
export type Unlock = { pin: string } | { biometric: true; onUnlocked?: () => void; isCancelled?: () => boolean };
/** Frais de gas EIP-1559 choisis par l'utilisateur (palier Lent/Normal/Rapide). */
/**
 * Frais choisis par l'utilisateur.
 *
 * `speed` sert aux chaînes qui n'ont pas de notion de « prix du gaz » : sur
 * Bitcoin le palier se traduit en sat/vB, calculé par l'adapter au moment de
 * l'envoi. Sans lui, le choix Lent/Normal/Rapide était ignoré hors EVM.
 */
export type GasOverride = {
  /**
   * Frais choisis explicitement.
   *
   * OPTIONNELS depuis le passage à la v2 : le palier (`speed`) suffit, et
   * l'adapter chiffre au moment de préparer — c'est-à-dire juste avant de
   * signer, plutôt qu'avec une valeur lue quand l'écran s'est ouvert. Ce type
   * sert aussi à transporter les compléments d'un paiement, qui n'ont rien à
   * voir avec les frais.
   */
  maxFeePerGas?: bigint;
  maxPriorityFeePerGas?: bigint;
  speed?: FeeSpeed;
  /**
   * Compléments d'un paiement (Solana Pay) : repères à joindre à la
   * transaction, et texte inscrit on-chain. Sans les repères, un terminal de
   * paiement ne saura jamais que le client a payé.
   */
  references?: string[];
  memo?: string;
  /** Échéance d'une facture (TON Pay), en secondes Unix : la chaîne refusera le paiement au-delà. */
  expiresAt?: number;
};
export type SwapStatus = 'approving' | 'approvalWait' | 'swapping' | 'confirming';

interface WalletState {
  ready: boolean;
  hasWallet: boolean;
  isUnlocked: boolean;
  wallets: WalletMeta[];
  activeWalletId: string;
  accounts: StoredAccount[];
  activeAccountIndex: number;
  activeChain: string;
  account: Account | null;
  draftMnemonic: string | null;
  /** Le brouillon vient-il d'un import (phrase, Drive) plutôt que d'une création ? */
  draftWasImported: boolean;
  failedAttempts: number;
  lastFailedAt: number;

  bootstrap: () => Promise<void>;
  newDraft: (strength?: MnemonicStrength) => void;
  setImportedDraft: (mnemonic: string) => void;
  confirmDraft: (pin: string, opts?: { enableBiometric?: boolean; /** Faux pour une sauvegarde restaurée (comptes déjà listés). */ discover?: boolean }) => Promise<void>;
  unlockWithPin: (pin: string) => Promise<void>;
  /** Code de contrainte configuré ? (toujours faux en session leurre) */
  hasDuress: () => Promise<boolean>;
  /** Démarrage en session leurre (après redémarrage ; pare-feu déjà actif) : leurre ouvert, rien d'autre chargé. */
  bootDecoy: (decoyId: string) => Promise<void>;
  /** Configure (ou remplace) le code de contrainte et crée un portefeuille leurre neuf. */
  setupDuress: (mainPin: string, duressPin: string) => Promise<void>;
  /** Supprime le code de contrainte et le portefeuille leurre. */
  removeDuress: (unlock: Unlock) => Promise<void>;
  /** Adresses PUBLIQUES du leurre (pour y déposer un peu de fonds). */
  duressAccounts: () => Promise<StoredAccount[]>;
  unlockWithBiometrics: () => Promise<void>;
  /** Vérifie le PIN (déchiffre le coffre à la volée) ; lève WRONG_PIN si faux. */
  verifyPin: (pin: string) => Promise<void>;
  /** Vérifie l'identité (PIN ou biométrie) sans exposer la seed. */
  verifyUnlock: (unlock: Unlock) => Promise<void>;
  /**
   * Avant de CONNECTER le compte actif à un site ou une dApp : identité prouvée,
   * et refus (WATCH_ONLY) pour une adresse suivie — elle n'appartient pas à l'utilisateur.
   */
  verifyConnect: (unlock: Unlock) => Promise<void>;
  setActiveChain: (chainId: string) => void;
  setActiveAccount: (index: number) => void;
  addAccount: (unlock: Unlock, label?: string) => Promise<void>;
  renameAccount: (index: number, label: string) => void;
  // Multi-wallet
  createWallet: (pin: string, label?: string) => Promise<string>; // renvoie la phrase à sauvegarder
  importWallet: (mnemonic: string, pin: string, label?: string, opts?: { /** Restauration de sauvegarde : comptes déjà listés, pas de recherche réseau. */ discover?: boolean }) => Promise<void>;
  /** Importe un wallet depuis une clé privée EVM (un seul compte, EVM uniquement). */
  /**
   * Importe une clé privée : EVM en hexadécimal, Bitcoin en WIF, Solana en
   * base58 ou en tableau JSON.
   *
   * `family` tranche quand la clé pourrait servir plusieurs chaînes — 32 octets
   * sur secp256k1 valent pour l'EVM et Bitcoin, et sont aussi une graine ed25519.
   * Sans ce choix l'import échoue plutôt que de deviner : trois adresses
   * différentes sortent du même secret, et en choisir une au hasard montrerait un
   * portefeuille vide.
   */
  importPrivateKey: (
    privateKey: string,
    pin: string,
    label?: string,
    family?: KeyFamily,
  ) => Promise<void>;
  /**
   * TOUS les portefeuilles, pour une sauvegarde.
   *
   * La sauvegarde n'emportait que la phrase du portefeuille ACTIF : trois
   * portefeuilles créés, un seul sauvegardé, et la restauration réussissait — donc
   * rien n'avertissait de la perte des deux autres. C'est le pire genre de
   * sauvegarde, celle qui donne confiance et ne tient pas.
   *
   * Les secrets ne vivent que le temps de l'appel : l'appelant les chiffre
   * immédiatement et ne les garde pas.
   */
  exportAllWallets: (unlock: Unlock) => Promise<BackupWallet[]>;
  /**
   * Restaure plusieurs portefeuilles d'un coup.
   *
   * Les portefeuilles DÉJÀ présents sont ignorés, comparés par leur secret : une
   * restauration par-dessus une installation existante ne doit pas créer de
   * doublons, et l'utilisateur ne peut pas les distinguer une fois créés.
   */
  /** Ajoute les portefeuilles d'une sauvegarde ; ceux qui ne rentrent pas sont rendus, avec la raison (jamais en silence). */
  importWallets: (wallets: readonly BackupWallet[], pin: string) => Promise<ImportReport>;
  /** Recrée les comptes (numéro + nom) d'une sauvegarde pour un portefeuille à phrase BIP-39. */
  restoreAccounts: (walletId: string, accounts: readonly { index: number; label: string }[], pin: string) => Promise<void>;
  /**
   * RECHERCHE DES COMPTES d'une phrase BIP-39 : comptes 1, 2, 3… qui ont déjà
   * servi (accountDiscovery), ajoutés au portefeuille. La phrase n'est lue que
   * le temps de calculer les adresses publiques ; la recherche réseau se fait
   * SANS elle. Rend les indices ajoutés et ceux qui n'ont pas pu être vérifiés.
   */
  discoverAccounts: (
    walletId: string,
    unlock: Unlock,
    opts?: { onProgress?: (index: number) => void; /** Phrase lue (code bon) : la suite est réseau seulement. */ onUnlocked?: () => void },
  ) => Promise<{ added: number[]; uncertain: number[]; /** Pas écrits (portefeuille changé ou illisible) : à relancer. */ aborted?: boolean; /** Portefeuille supprimé : rien à annoncer. */ gone?: boolean }>;
  /**
   * Ajoute un portefeuille EN LECTURE SEULE : une adresse suivie (EVM,
   * Bitcoin, Solana), sans clé. Lève INVALID_WATCH_ADDRESS (message
   * `watch.<raison>`) ou WALLET_ALREADY_EXISTS si l'adresse est déjà là.
   */
  addWatchWallet: (address: string, label?: string) => Promise<void>;
  setActiveWallet: (id: string) => Promise<void>;
  renameWallet: (id: string, label: string) => Promise<void>;
  /** Change l'avatar de profil d'un portefeuille (lib/avatars.ts). */
  setWalletAvatar: (id: string, avatar: string) => Promise<void>;
  /** Exige le code (ou la biométrie) : supprimer un portefeuille est irréversible sans sa phrase. */
  removeWallet: (id: string, unlock: Unlock) => Promise<void>;
  lock: () => void;
  signAndSend: (to: string, amount: string, unlock: Unlock, gas?: GasOverride) => Promise<string>;
  /**
   * Prépare, signe et diffuse un envoi sur n'importe quelle chaîne.
   *
   * Chemin unique : c'est lui qui remplace les trois branches `instanceof` que
   * l'interface v1 imposait.
   */
  sendDraft: (
    adapter: ChainAdapterV2,
    from: string,
    request: SendRequest,
    unlock: Unlock,
  ) => Promise<string>;
  /**
   * Dérive le signataire de la chaîne, à partir de la seed qui ne sort pas d'ici.
   *
   * Exposé sur le store parce que les chemins de signature (envoi, message,
   * dApp) en ont tous besoin — et qu'il ne doit exister qu'UNE façon d'obtenir
   * du matériel de signature.
   */
  deriveSigner: (adapter: ChainAdapterV2, unlock: Unlock) => Promise<ChainSigner>;
  /** Accélère une transaction Bitcoin en attente (remplacement BIP-125). */
  bumpBitcoin: (txid: string, unlock: Unlock, speed?: FeeSpeed) => Promise<string>;
  /** `chainId` : réseau de l'échange s'il diffère du réseau affiché (l'or passe toujours par Solana). */
  executeSwap: (quote: SwapQuote, unlock: Unlock, onStatus?: (s: SwapStatus) => void, chainId?: string) => Promise<string>;

  signSolanaTransaction: (unlock: Unlock, txStr: string, refreshBlockhash?: boolean, opts?: { appFlow?: boolean }) => Promise<string>;
  signSolanaTransactions: (unlock: Unlock, txStrArray: string[]) => Promise<string[]>;
  signSolanaMessage: (unlock: Unlock, message: string, opts?: { appFlow?: boolean }) => Promise<{ signature: string }>;
  signBitcoinMessage: (unlock: Unlock, message: string, type?: 'ecdsa' | 'bip322') => Promise<string>;
  signBitcoinPsbt: (unlock: Unlock, psbtBase64: string, options?: { finalize?: boolean; signInputs?: number[] }) => Promise<string>;

  // Signature pour WalletConnect (requêtes dApp)
  /** `appFlow` : message composé par l'app elle-même (réclamation de NFT Kalyx), hors liste blanche des dApps. */
  signMessage: (unlock: Unlock, message: string, opts?: { appFlow?: boolean }) => Promise<string>;
  /** `expectedChainId` : réseau de la demande ; un `domain.chainId` différent est refusé (rejeu sur un autre réseau). */
  signTypedData: (unlock: Unlock, typedData: { domain: unknown; types: Record<string, unknown>; message: unknown }, expectedChainId?: number) => Promise<string>;
  /**
   * Transaction EVM brute. FERMÉE sous liste blanche, sauf `appFlow` : un
   * parcours construit par l'app vers les comptes de l'utilisateur (Earn,
   * accélération, révocation). Les dApps n'ont pas ce drapeau.
   */
  sendRawTxOn: (unlock: Unlock, chainId: string, req: RawTxRequest, opts?: { appFlow?: boolean }) => Promise<string>;
  /**
   * RÉVOCATION GROUPÉE d'autorisations ERC-20 : une seule confirmation (code ou
   * biométrie), puis une transaction par autorisation, nonces consécutifs
   * (runRevokeBatch). Rend l'issue de chacune, dans l'ordre.
   */
  revokeApprovals: (
    unlock: Unlock,
    chainId: string,
    items: readonly { token: string; spender: string }[],
    opts?: {
      onProgress?: (done: number, total: number) => void;
      /** Clé lue (code bon) : la suite est réseau seulement. */
      onUnlocked?: () => void;
      /** Faux = demande abandonnée (fenêtre fermée) : rien ne part, ou plus rien. */
      shouldContinue?: () => boolean;
    },
  ) => Promise<RevokeOutcome[]>;
  /** Envoie un token ERC-20 détenu (transfer) sur le réseau actif. */
  sendToken: (to: string, amount: string, token: { contract: string; decimals: number }, unlock: Unlock, gas?: GasOverride) => Promise<string>;
  /** Envoie un token SPL détenu (Solana) : crée l'ATA si besoin puis transfère. */
  sendSolToken: (
    to: string,
    amount: string,
    token: { mint: string; decimals: number },
    unlock: Unlock,
    extras?: { references?: string[]; memo?: string },
  ) => Promise<string>;
  /** Envoie un jetton TON (TEP-74) : message à notre portefeuille de jeton, commentaire compris. */
  sendJetton: (to: string, amount: string, token: { master: string; decimals: number }, unlock: Unlock, extras?: { memo?: string; expiresAt?: number }) => Promise<string>;
  changePin: (oldPin: string, newPin: string) => Promise<void>;
  revealPhrase: (unlock: Unlock) => Promise<string>;
  /** Révèle la clé privée EVM d'un wallet importé par clé privée. */
  exportPrivateKey: (unlock: Unlock) => Promise<string>;
  enableBiometric: (pin: string) => Promise<void>;
  disableBiometric: () => Promise<void>;
  /** Ré-enregistre le secret biométrique au format non-gated s'il manque (migration douce). */
  healBiometric: (pin: string) => Promise<void>;
  /** Efface TOUS les portefeuilles : exige le code (ou la biométrie), comme toute action irréversible. */
  reset: (unlock: Unlock) => Promise<void>;
  /**
   * CODE OUBLIÉ : efface tout de cet appareil SANS déverrouillage — l'issue de
   * secours de l'écran de code (et d'une réinstallation iOS). Aucune preuve
   * d'identité, aucune lecture de coffre : rien n'est révélé, seul ce qui est
   * détruit l'est. Restauration ensuite par la phrase de récupération.
   */
  wipeForgottenCode: () => Promise<void>;
}

/**
 * Comptes PUBLICS (adresses EVM, Bitcoin, Solana) des indices demandés, graine
 * calculée UNE fois et effacée aussitôt. Sans TON : seul le compte 0 en a un.
 */
async function deriveStoredAccountsAsync(mnemonic: string, indexes: number[]): Promise<StoredAccount[]> {
  const seed = await mnemonicToSeed(mnemonic);
  try {
    const out: StoredAccount[] = [];
    for (const index of indexes) {
      out.push(publicAccountFromSeed(seed, index, ''));
      await new Promise((r) => setTimeout(r, 0)); // rend la main à l'interface entre deux comptes
    }
    return out;
  } finally {
    seed.fill(0);
  }
}

/** Adresses publiques EVM, Bitcoin et Solana d'un indice (TON : compte 0 seulement, à part). */
function publicAccountFromSeed(seed: Uint8Array, index: number, label: string): StoredAccount {
  return {
    index,
    label,
    evmAddress: deriveEvmAccount(seed, index).address,
    btcAddress: deriveBtcAccount(seed, index).address,
    solAddress: deriveSolanaAccount(seed, index).address,
  };
}

/** Compte complet d'un indice (TON pour le compte 0), graine déjà calculée par l'appelant. */
function accountFromSeed(mnemonic: string, seed: Uint8Array, index: number, label: string): StoredAccount {
  return { ...publicAccountFromSeed(seed, index, label), ...(index === 0 ? tonFields(mnemonic, seed) : {}) };
}

/*
 * PBKDF2 (2048 tours) en ASYNCHRONE : la variante synchrone gelait l'interface
 * 1 à 3 s sur Hermes iOS (création, import, ajout de compte, signature), avant
 * même que l'indicateur d'attente ne s'affiche.
 */
async function deriveStoredAccount(mnemonic: string, index: number, label: string): Promise<StoredAccount> {
  const seed = await mnemonicToSeed(mnemonic);
  try {
    return accountFromSeed(mnemonic, seed, index, label);
  } finally {
    seed.fill(0);
  }
}

/**
 * Clé publique TON d'une phrase, pour le compte 0 SEULEMENT : Tonkeeper ne
 * dérive qu'une clé TON par phrase, et c'est celle-là qu'on garantit identique.
 *
 * Jamais bloquant : TON est une famille ajoutée, et un échec ici ne doit ni
 * empêcher de créer un portefeuille ni de le déverrouiller. Le champ restera
 * vide, et sera retenté au déverrouillage suivant.
 */
function tonFields(mnemonic: string, bip39Seed?: Uint8Array): Pick<StoredAccount, 'tonPublicKey' | 'tonVersion'> {
  try {
    return { tonPublicKey: bytesToHex(tonPublicKeyFromPhrase(mnemonic, bip39Seed)), tonVersion: TON_DEFAULT_WALLET_VERSION };
  } catch (e) {
    // Jamais bloquant, mais plus jamais muet : un TON absent de Recevoir sans
    // trace dans le journal ne se diagnostique pas.
    technicalLogger.logSys('TON: public key derivation failed', { error: e instanceof Error ? e.message : String(e) });
    return {};
  }
}

/**
 * `tonFields` sans figer l'interface : pour une phrase TON (sans graine BIP-39),
 * la dérivation native coûte 100 000 tours de PBKDF2. Mêmes champs, même repli.
 */
async function tonFieldsAsync(mnemonic: string): Promise<Pick<StoredAccount, 'tonPublicKey' | 'tonVersion'>> {
  try {
    return { tonPublicKey: bytesToHex(await tonPublicKeyFromPhraseAsync(mnemonic)), tonVersion: TON_DEFAULT_WALLET_VERSION };
  } catch (e) {
    technicalLogger.logSys('TON: public key derivation failed', { error: e instanceof Error ? e.message : String(e) });
    return {};
  }
}

/**
 * Rattrapage des AUTRES portefeuilles à phrase BIP-39, après un déverrouillage.
 *
 * Le rattrapage ne visait que le portefeuille actif : basculer ensuite sur un
 * autre chargeait ses comptes depuis le stockage, SANS clé TON — et TON Testnet
 * disparaissait de Recevoir. Le secret de chaque coffre est lu avec le même
 * code (ou le secret biométrique déjà autorisé), en arrière-plan : ce travail
 * ne doit ni retarder ni faire échouer le déverrouillage.
 */
async function backfillOtherWallets(wallets: WalletMeta[], activeId: string, readSecret: (id: string) => Promise<string | null>): Promise<void> {
  for (const w of wallets) {
    if (w.id === activeId || !isBip39Wallet(wallets, w.id)) continue;
    try {
      const accounts = await loadAccounts(w.id);
      if (!accounts?.length || accounts.every((a) => a.solAddress && (a.index !== 0 || a.tonPublicKey))) continue;
      const secret = await readSecret(w.id);
      if (secret) await backfillPhraseAccounts(w.id, secret, accounts);
    } catch (e) {
      technicalLogger.logSys('Backfill of another wallet failed', { error: e instanceof Error ? e.message : String(e) });
    }
  }
}

/**
 * Supprime les anciennes copies biométriques EN CLAIR de tous les portefeuilles.
 * Appelé après un déverrouillage réussi (et après le rattrapage qui les lit) :
 * le portefeuille d'authentification retrouve une copie protégée via
 * `healBiometric` ; les autres repassent au PIN pour signer.
 */
async function purgeLegacyBiometricCopies(wallets: WalletMeta[]): Promise<void> {
  for (const w of wallets) {
    if (w.type === 'watch') continue;
    await purgeLegacyBiometricSeed(w.id);
  }
}

/** Comptes initiaux d'un portefeuille ouvert par une phrase, selon sa sorte. */
async function accountsForPhrase(mnemonic: string, kind: RecoveryPhraseKind): Promise<StoredAccount[]> {
  if (kind === 'ton') {
    /*
     * Phrase TON : une seule clé, un seul compte, et AUCUNE adresse hors TON. Pas
     * de dérivation BIP-39 de cette phrase : elle donnerait des adresses qu'aucun
     * autre portefeuille ne montre pour elle.
     */
    return [{ index: 0, label: '', evmAddress: '', btcAddress: '', ...(await tonFieldsAsync(mnemonic)) }];
  }
  return [await deriveStoredAccount(mnemonic, 0, '')];
}

/** Un réseau TON est-il configuré ? C'est la seule condition pour ouvrir une phrase TON. */
function tonAvailable(): boolean {
  return listChains({ includeTestnets: true }).some((c) => c.family === 'ton');
}

/**
 * Sorte d'une phrase à importer — ou le refus, TRADUIT par code.
 *
 * Une phrase Tonkeeper n'est plus « invalide » : elle est reconnue. Tant qu'aucun
 * réseau TON n'est configuré, on le DIT (`import.TON_NOT_YET`) au lieu de créer un
 * portefeuille qui n'aurait rien à montrer. Dès qu'une configuration TON est
 * enregistrée, l'import fonctionne, sans interrupteur séparé qu'on oublierait.
 *
 * Exportée pour que les écrans vérifient AVANT de demander le PIN, avec la même
 * règle que le magasin — deux règles finiraient par diverger.
 */
export function phraseKindForImport(mnemonic: string): RecoveryPhraseKind {
  const kind = classifyRecoveryPhrase(mnemonic);
  if (!kind) throw new WalletError('INVALID_MNEMONIC', 'Invalid recovery phrase');
  if (kind === 'ton' && !tonAvailable()) throw new WalletError('NOT_SUPPORTED', 'import.TON_NOT_YET');
  return kind;
}

/** Compte unique (EVM) d'un wallet importé par clé privée : pas de HD, ni BTC/Solana. */
/**
 * Mémorise le portefeuille et le compte actifs.
 *
 * Un seul point de persistance, appelé partout où l'un des deux change. Six
 * endroits écrivaient `activeWalletId` sans rien enregistrer : ajouter la
 * persistance à chacun garantissait qu'un septième l'oublierait.
 */
/*
 * ─── CODE DE CONTRAINTE ──────────────────────────────────────────────────────
 * Un second code, choisi par l'utilisateur. Tapé au déverrouillage (sous la
 * menace), il ouvre un PORTEFEUILLE LEURRE — une vraie phrase, à garnir d'un
 * peu de fonds — et rien d'autre : les vrais portefeuilles ne sont ni listés,
 * ni lisibles (leurs coffres restent chiffrés avec le vrai code), et rien de la
 * session n'écrit par-dessus les vraies données (sessionMode).
 *
 * Le leurre n'est PAS dans la liste des portefeuilles : sa description vit à
 * part, dans le trousseau ; son coffre est chiffré avec le code de contrainte.
 */
/** Bilan d'une restauration : ajoutés, et ceux qui ne sont pas rentrés (avec la raison). */
export interface ImportReport {
  added: number;
  skipped: { label: string; reason: 'duplicate' | 'unsupported' | 'invalid' }[];
}

const K_DURESS = 'kalyx.duress';
type DuressMeta = { id: string; label: string; avatar?: string };

async function loadDuressMeta(): Promise<DuressMeta | null> {
  try {
    const raw = await kvGet(K_DURESS, KV_DEVICE_ONLY);
    if (!raw) return null;
    const o = JSON.parse(raw) as Partial<DuressMeta>;
    return typeof o.id === 'string' ? { id: o.id, label: typeof o.label === 'string' ? o.label : '', avatar: o.avatar } : null;
  } catch {
    return null;
  }
}

/**
 * Écriture de la liste des portefeuilles, SÛRE en session leurre : la vraie
 * liste n'est jamais touchée ; seul le leurre (nom, avatar) est mis à jour, à part.
 */
async function saveWalletsListSafe(list: WalletMeta[]): Promise<void> {
  if (!isDecoySession()) return saveWalletsList(list);
  const meta = await loadDuressMeta();
  const decoy = meta && list.find((w) => w.id === meta.id);
  if (decoy) await kvSet(K_DURESS, JSON.stringify({ id: decoy.id, label: decoy.label, avatar: decoy.avatar }), KV_DEVICE_ONLY);
}

/** En session leurre, ces actions n'existent pas (elles toucheraient aux vrais portefeuilles). */
function assertNotDecoy(): void {
  // Un échec RÉSEAU ordinaire, pas un refus : rien ne doit trahir la session leurre.
  if (isDecoySession()) throw new WalletError('RPC_UNAVAILABLE', 'Réseau indisponible');
}

function rememberActive(walletId: string, accountIndex: number): void {
  if (isDecoySession()) return; // session leurre : le portefeuille mémorisé reste le vrai
  kvSet(K_ACTIVE_WALLET, walletId).catch(() => {});
  kvSet(K_ACTIVE_ACCOUNT, String(accountIndex)).catch(() => {});
}

/** Oublie le portefeuille et le compte actifs (remise à zéro complète). */
function forgetActive(): void {
  kvDel(K_ACTIVE_WALLET).catch(() => {});
  kvDel(K_ACTIVE_ACCOUNT).catch(() => {});
}

/** Portefeuille en lecture seule : une adresse suivie, sans coffre ni clé. */
function isWatchWallet(wallets: WalletMeta[], id: string): boolean {
  return wallets.find((w) => w.id === id)?.type === 'watch';
}

/**
 * Coffre qui PROUVE l'identité (code ou biométrie). Tous les coffres partagent
 * le même code ; un portefeuille en lecture seule n'en a pas : la preuve passe
 * alors par le premier portefeuille qui en a un. Jamais pour SIGNER — le
 * secret obtenu n'appartient pas au portefeuille affiché.
 */
function authWalletId(wallets: WalletMeta[], activeId: string): string {
  if (!isWatchWallet(wallets, activeId)) return activeId;
  return wallets.find((w) => w.type !== 'watch')?.id ?? activeId;
}

/** Index de TOUTES les adresses des portefeuilles (lecture parallèle des comptes). */
async function addressIndexOf(wallets: WalletMeta[]) {
  const st = useWallet.getState();
  const list = await Promise.all(
    wallets.map(async (w) => ({ walletId: w.id, accounts: (w.id === st.activeWalletId ? st.accounts : await loadAccounts(w.id)) ?? [] })),
  );
  return buildAddressIndex(list);
}

/**
 * Une adresse SUIVIE dont on vient d'importer la clé (phrase ou clé privée)
 * n'a plus lieu d'être : elle ferait compter deux fois les mêmes fonds, l'une
 * « en lecture seule », l'autre avec clé. Elle est retirée.
 */
/** Numéro du dernier changement de portefeuille demandé (setActiveWallet). */
let switchSeq = 0;

/** Écritures de la liste des comptes, une à la fois PAR portefeuille (lire → modifier → écrire). */
const accountLocks = new Map<string, Promise<unknown>>();

/**
 * Seul chemin d'écriture concurrente des comptes : la recherche, l'ajout, la
 * restauration et le renommage passent ici, l'un après l'autre. `fn` reçoit la
 * liste DU MOMENT (état si actif, sinon stockage) et rend la nouvelle, ou null
 * pour ne rien écrire. Un enregistrement illisible n'est jamais écrasé.
 */
function updateAccounts(walletId: string, fn: (list: StoredAccount[]) => StoredAccount[] | null): Promise<StoredAccount[] | null> {
  const prev = accountLocks.get(walletId) ?? Promise.resolve();
  const run = prev.catch(() => {}).then(async () => {
    const st = useWallet.getState();
    const list = walletId === st.activeWalletId ? st.accounts : await loadAccountsStrict(walletId);
    if (!list) return null;
    const next = fn(list);
    if (!next) return null;
    await saveAccounts(walletId, next);
    if (walletId === useWallet.getState().activeWalletId) {
      const s2 = useWallet.getState();
      const idx = next.some((a) => a.index === s2.activeAccountIndex) ? s2.activeAccountIndex : next[0]?.index ?? 0;
      useWallet.setState({ accounts: next, activeAccountIndex: idx, account: toAccount(next, idx, s2.activeChain) });
    }
    return next;
  });
  accountLocks.set(walletId, run);
  return run;
}

async function dropSupersededWatch(newAccounts: StoredAccount[], supersededBy?: string): Promise<void> {
  const st = useWallet.getState();
  const mine = buildAddressIndex([{ walletId: '_new', accounts: newAccounts }]);
  const gone = st.wallets.filter((w) => w.type === 'watch' && w.watchAddress && lookupAddress(mine, w.watchAddress));
  if (!gone.length) return;
  /*
   * Aucune session à couper : une adresse suivie ne se connecte à rien
   * (verifyConnect). Appelée APRÈS un import déjà enregistré : un échec ici ne
   * doit pas faire croire que l'import a échoué (on retenterait, en double).
   */
  try {
    const wallets = useWallet.getState().wallets.filter((w) => !gone.some((g) => g.id === w.id));
    await saveWalletsListSafe(wallets);
    useWallet.setState({ wallets });
    // L'adresse suivie retirée était AFFICHÉE : on bascule sur le portefeuille qui en a la clé (ou le premier).
    if (gone.some((g) => g.id === useWallet.getState().activeWalletId)) {
      const next = supersededBy && wallets.some((w) => w.id === supersededBy) ? supersededBy : wallets[0]?.id;
      if (next) await useWallet.getState().setActiveWallet(next);
    }
    for (const w of gone) await wipeWallet(w.id).catch(() => {});
  } catch {
    /* liste inchangée : l'adresse suivie reste, sans conséquence pour l'import */
  }
}

/**
 * Coffre à utiliser pour CE mode de preuve.
 *
 * Biométrie, schéma actuel (PIN biométrique, lib/biometricPin.ts) : le geste
 * rend le PIN, qui ouvre N'IMPORTE QUEL coffre — l'actif s'il en a un, sinon le
 * premier portefeuille à clé. Changer de portefeuille actif ne casse plus rien.
 *
 * Ancien schéma (copie PAR portefeuille, en attente de migration) : l'actif s'il
 * a sa copie, sinon un portefeuille à clé qui en a une (sinon l'actif, et
 * l'échec renverra au code). On prenait l'actif même SANS copie : « biométrie
 * non activée » dès que l'utilisateur avait changé de portefeuille.
 */
async function authWalletFor(unlock: Unlock): Promise<string> {
  const { wallets, activeWalletId } = useWallet.getState();
  const id = authWalletId(wallets, activeWalletId);
  if (!('biometric' in unlock)) return id;
  if (await hasBiometricPin()) return id;
  if (await hasBiometricSeed(id)) return id;
  for (const w of wallets) {
    if (w.type === 'watch') continue;
    if (await hasBiometricSeed(w.id)) return w.id; // protégée ou ancienne copie
  }
  return id;
}

/**
 * Lit le PIN biométrique : UNE invite du système.
 * Annulée (ou refusée par l'OS) → BIOMETRIC_REFUSED, l'entrée reste ;
 * clé invalidée → BIOMETRIC_NOT_SET (témoin déjà effacé : réécrit au prochain PIN).
 */
/**
 * Clé biométrique lue pour CETTE demande : la fenêtre arrête son délai de garde,
 * puis — si elle a abandonné entre-temps — le secret n'est PAS rendu. Levée en
 * BIOMETRIC_REFUSED (`reason: 'cancelled'`) : partout, un refus biométrique est
 * un abandon silencieux, sans message d'erreur alarmant.
 */
function biometricRead(unlock: Unlock): void {
  if (!('biometric' in unlock)) return;
  unlock.onUnlocked?.();
  if (unlock.isCancelled?.()) {
    console.log('[KALYX-VAULT] reveal:biometric-abandoned');
    throw new WalletError('BIOMETRIC_REFUSED', 'Biometric request abandoned by the caller', { reason: 'cancelled' });
  }
}

async function readBiometricPin(prompt: string = biometricPrompt()): Promise<string> {
  let pin: string | null;
  try {
    pin = await readBiometricPinRaw(prompt);
  } catch (e) {
    console.log('[KALYX-VAULT] bio-pin:refused', { error: e instanceof Error ? e.message.slice(0, 120) : 'unknown' });
    throw new WalletError('BIOMETRIC_REFUSED', 'Biometric request refused');
  }
  if (!pin) {
    console.log('[KALYX-VAULT] bio-pin:invalidated');
    throw new WalletError('BIOMETRIC_NOT_SET', 'Biometric key invalidated', { reason: 'invalidated' });
  }
  return pin;
}

/**
 * Déchiffre un coffre avec le PIN rendu par la biométrie.
 *
 * Un refus (WRONG_PIN) n'est PAS une tentative de code : personne n'a tapé ce
 * PIN, et l'attaquant ne choisit pas ce que le trousseau rend. Il veut dire que
 * l'entrée ne correspond plus aux coffres (code changé sans elle) : elle est
 * effacée comme une clé invalidée, et le compteur anti-bruteforce n'est PAS touché.
 */
/**
 * COFFRE RENFORCÉ AU FIL DE L'EAU. Un coffre chiffré avec les réglages d'avant
 * (scrypt 2^14) est rechiffré, EN FOND, avec ceux d'aujourd'hui (2^15 quand le
 * calcul est natif) dès qu'il vient d'être ouvert : le secret et le code sont
 * en main, et l'utilisateur n'a rien à faire. Jamais pendant un changement de
 * code ni sur un coffre qui a bougé (secureStore.upgradeVaultIfUnchanged) ;
 * un échec laisse simplement l'ancien coffre, toujours valable.
 */
const upgrading = new Set<string>();
function upgradeVaultLater(id: string, vault: EncryptedVault, secret: string, pin: string): void {
  if (isDecoySession() || upgrading.has(id)) return;
  upgrading.add(id);
  void (async () => {
    try {
      if (!(await vaultNeedsUpgrade(vault))) return;
      const next = await encryptSecret(secret, pin);
      const done = await upgradeVaultIfUnchanged(id, vault, next);
      console.log('[KALYX-VAULT] upgrade', { walletId: id, done, N: next.N });
    } catch {
      // Ancien coffre conservé : il s'ouvre toujours.
    } finally {
      upgrading.delete(id);
    }
  })();
}

async function decryptWithBiometricPin(vault: EncryptedVault, pin: string, id?: string): Promise<string> {
  try {
    const secret = await decryptSecret(vault, pin);
    if (id) upgradeVaultLater(id, vault, secret, pin);
    return secret;
  } catch (e) {
    if (isWalletError(e) && e.code === 'WRONG_PIN') {
      console.log('[KALYX-VAULT] bio-pin:stale');
      await clearBiometricPin().catch(() => {});
      throw new WalletError('BIOMETRIC_NOT_SET', 'Biometric PIN out of date', { reason: 'stale' });
    }
    throw e;
  }
}

/** Supprime les copies biométriques PAR portefeuille (ancien schéma), remplacées par le PIN biométrique. */
async function purgePerWalletBiometric(wallets: WalletMeta[]): Promise<void> {
  const ids = new Set(['primary', ...wallets.filter((w) => w.type !== 'watch').map((w) => w.id)]);
  for (const id of ids) await disableBiometricSeed(id).catch(() => {});
}

/**
 * Lecteur de secrets pour une opération sur PLUSIEURS coffres, identité prouvée
 * UNE fois :
 *  - PIN : vérifié (et compté) une fois, puis le même PIN pour chaque coffre ;
 *  - PIN biométrique : UN geste, puis le chemin PIN pour chaque coffre ;
 *  - ancien schéma (une copie par portefeuille) avec plus d'un coffre : refus
 *    IMMÉDIAT, avant toute invite (BIOMETRIC_NOT_SET, reason `pinRequired`) —
 *    on enchaînait un geste par portefeuille, et ceux qui n'avaient pas de copie
 *    échouaient au bout du compte. L'interface propose alors le code.
 */
async function multiVaultReader(unlock: Unlock, ids: string[]): Promise<(id: string, vault: EncryptedVault) => Promise<string>> {
  if ('pin' in unlock) {
    await proveIdentity(unlock);
    const pin = unlock.pin;
    return (_id, vault) => decryptSecret(vault, pin);
  }
  if (!ids.length) {
    await proveIdentity(unlock); // rien à ouvrir : la preuve d'identité reste exigée
    return () => Promise.reject(new WalletError('VAULT_MISSING', 'Aucun coffre'));
  }
  if (await hasBiometricPin()) {
    const pin = await readBiometricPin(); // LA seule invite
    biometricRead(unlock);
    return (_id, vault) => decryptWithBiometricPin(vault, pin);
  }
  if (ids.length > 1) {
    throw new WalletError('BIOMETRIC_NOT_SET', 'Biometrics cannot open several wallets yet: use the code', { reason: 'pinRequired' });
  }
  // Un seul coffre, ancien schéma : sa propre copie, une seule invite.
  return (id) => revealMnemonic(id, unlock);
}

const DISCOVERY_MAX = 20;

type DiscoveryOutcome = { added: number[]; uncertain: number[]; aborted?: boolean; gone?: boolean };
type PreparedDiscovery = { walletId: string; fingerprint: string; known: Set<number>; candidates: Map<number, StoredAccount> };

/**
 * Étape AVEC la phrase : adresses PUBLIQUES des comptes candidats, graine
 * calculée une fois puis effacée, le fil rendu à l'interface entre deux
 * comptes. La phrase n'est retenue nulle part ensuite : la recherche réseau
 * (searchPrepared) ne reçoit que ces adresses.
 */
async function prepareDiscovery(walletId: string, mnemonic: string): Promise<PreparedDiscovery | null> {
  const st = useWallet.getState();
  const existing = walletId === st.activeWalletId ? st.accounts : await loadAccountsStrict(walletId).catch(() => null);
  if (!existing?.length) return null;
  const known = new Set(existing.map((a) => a.index));
  const wanted = [0, ...Array.from({ length: DISCOVERY_MAX }, (_, k) => k + 1).filter((i) => !known.has(i))];
  const derived = await deriveStoredAccountsAsync(mnemonic, wanted);
  return {
    walletId,
    // Empreinte : le compte 0 de CETTE phrase — l'id « primary » est réutilisé après une réinitialisation.
    fingerprint: normalizeAddressCase(derived[0].evmAddress),
    known,
    candidates: new Map(derived.filter((a) => a.index > 0).map((a) => [a.index, a])),
  };
}

/**
 * Étape RÉSEAU, sans la phrase. À l'écriture, après un réseau qui a pu durer,
 * le portefeuille doit être TOUJOURS le même (présent, compte 0 de cette
 * phrase) ; sinon rien n'est écrit et le résultat le dit (`aborted`).
 */
async function searchPrepared(p: PreparedDiscovery, onProgress?: (i: number) => void): Promise<DiscoveryOutcome> {
  const { probeAccountActivity } = await import('./accountActivity');
  const res = await discoverAccountIndexes((i) => probeAccountActivity(p.candidates.get(i)!), { known: p.known, max: DISCOVERY_MAX, onProgress });
  // Portefeuille supprimé entre-temps : rien à dire (gone), trouvé ou non.
  if (!useWallet.getState().wallets.some((w) => w.id === p.walletId)) return { added: [], uncertain: [], aborted: true, gone: true };
  if (!res.found.length) return { added: [], uncertain: res.uncertain };
  let added: number[] = [];
  let sameWallet = false;
  const written = await updateAccounts(p.walletId, (list) => {
    if (normalizeAddressCase(list.find((a) => a.index === 0)?.evmAddress ?? '') !== p.fingerprint) return null;
    sameWallet = true;
    const have = new Set(list.map((a) => a.index));
    added = res.found.filter((i) => !have.has(i)); // seulement ceux VRAIMENT ajoutés (pas ceux restaurés entre-temps)
    return added.length ? [...list, ...added.map((i) => p.candidates.get(i)!)].sort((a, b) => a.index - b.index) : null;
  }).catch(() => null);
  // Rien écrit : portefeuille changé ou illisible (à relancer) — ou tout était déjà là (rien de neuf).
  if (!written) return sameWallet && !added.length ? { added: [], uncertain: res.uncertain } : { added: [], uncertain: res.uncertain, aborted: true };
  await dropSupersededWatch(written, p.walletId);
  await noteBackupChange('accounts-discovered'); // comptes ajoutés : ils partent dans la sauvegarde
  return { added, uncertain: res.uncertain };
}

/** Recherche lancée juste après un import, avec la phrase déjà en main (pas de second déchiffrement). */
function discoverAfterImport(walletId: string, mnemonic: string): void {
  // La promesse de préparation est la seule à tenir la phrase, le temps de calculer les adresses.
  const prepared = prepareDiscovery(walletId, mnemonic);
  prepared.catch(() => {}); // jamais de rejet non géré si la recherche n'est pas lancée (déjà en cours)
  void import('./runDiscovery')
    .then((m) =>
      m.trackDiscovery(
        walletId,
        async (opts) => {
          const p = await prepared;
          opts.onUnlocked();
          // Comptes illisibles : « à relancer », jamais « aucun compte ».
          return p ? searchPrepared(p, opts.onProgress) : { added: [], uncertain: [], aborted: true };
        },
        { announce: true },
      ),
    )
    .catch(() => {}); // recherche de confort : son échec ne touche pas l'import, déjà fait
}

/**
 * Tente d'ouvrir la session LEURRE avec `pin`. La tentative ratée que le
 * déverrouillage vient de compter est EFFACÉE (le code de contrainte n'est pas
 * un code faux) ; aucun indice : même écran, même délai qu'un déverrouillage.
 */
async function enterDecoy(pin: string, prevFailed: number, prevAt: number): Promise<boolean> {
  const meta = await loadDuressMeta();
  if (!meta) return false;
  const vault = await loadVault(meta.id);
  if (!vault) return false;
  try {
    await decryptSecret(vault, pin);
  } catch {
    return false;
  }
  useWallet.setState({ failedAttempts: prevFailed, lastFailedAt: prevAt });
  await saveLockState(prevFailed, prevAt).catch(() => {});
  // Cas normal : l'app REDÉMARRE directement en session leurre (rien de la vraie session ne survit en mémoire).
  if (await (await import('./decoyCurtain')).restartIntoDecoy(meta.id)) return true;
  // Repli (pas de redémarrage possible) : rideau en place.
  const accounts = (await loadAccounts(meta.id)) ?? [];
  const st = useWallet.getState();
  const chain = st.activeChain;
  // Pare-feu d'écriture + mémoire vidée (contacts, dApps, notifications…) AVANT d'afficher quoi que ce soit.
  await (await import('./decoyCurtain')).drawCurtain(meta.id);
  useWallet.setState({
    isUnlocked: true,
    wallets: [{ id: meta.id, label: meta.label, avatar: meta.avatar }],
    activeWalletId: meta.id,
    accounts,
    activeAccountIndex: 0,
    activeChain: chain,
    account: toAccount(accounts, 0, chain),
  });
  aura.pulse('unlock');
  return true;
}

/** Prouve l'identité (code ou biométrie) sans rien signer : le secret lu est aussitôt jeté. */
/**
 * Recrée les comptes listés par une sauvegarde, à partir de la phrase EN MAIN.
 * `restoreAccounts` la lit dans le coffre (un scrypt) ; `importWallets`, qui
 * vient de l'écrire, la passe directement.
 */
async function restoreAccountsFrom(walletId: string, mnemonic: string, list: readonly { index: number; label: string }[]): Promise<void> {
  if (!isBip39Wallet(useWallet.getState().wallets, walletId) || !list.length) return;
  // Graine calculée UNE fois : elle l'était pour chaque compte recréé (N × PBKDF2).
  const seed = await mnemonicToSeed(mnemonic);
  let accounts: StoredAccount[] | null;
  try {
    accounts = await updateAccounts(walletId, (existing) => {
      const byIndex = new Map(existing.map((a) => [a.index, a]));
      for (const { index, label } of list) {
        const have = byIndex.get(index);
        if (have) {
          // Compte déjà là (le n°1, créé à l'import) : on lui rend seulement son nom.
          if (label && !have.label) byIndex.set(index, { ...have, label });
        } else {
          byIndex.set(index, accountFromSeed(mnemonic, seed, index, label));
        }
      }
      return [...byIndex.values()].sort((a, b) => a.index - b.index);
    });
  } finally {
    seed.fill(0);
  }
  if (accounts) await dropSupersededWatch(accounts, walletId);
  await noteBackupChange('accounts-restored');
}

/**
 * PIN DÉJÀ PROUVÉ pendant un import groupé (restauration d'une sauvegarde).
 *
 * Chaque preuve est un scrypt (plusieurs secondes sur téléphone) : `importWallets`
 * prouvait le code une fois, puis CHAQUE portefeuille importé le reprouvait — le
 * même code, déjà vérifié, à quelques secondes d'intervalle. Posé par
 * `importWallets` après sa propre preuve, retiré à la fin (finally). Seul ce code
 * exact en est dispensé : un autre code passe par la vérification complète.
 */
let provenPin: string | null = null;

async function proveIdentity(unlock: Unlock): Promise<void> {
  if (provenPin !== null && 'pin' in unlock && unlock.pin === provenPin) return;
  await revealMnemonic(await authWalletFor(unlock), unlock);
}

function isPrivateKeyWallet(wallets: WalletMeta[], id: string): boolean {
  return wallets.find((w) => w.id === id)?.type === 'privateKey';
}

/**
 * Portefeuille ouvert par une phrase BIP-39 — le SEUL qui dérive des comptes HD
 * multi-chaînes. Type absent = `'seed'` (rétro-compatibilité).
 *
 * À utiliser partout où l'on s'apprête à passer le secret dans
 * `mnemonicToSeedSync`. Tester « pas une clé privée » ne suffit plus : une phrase
 * TON n'est pas une clé privée, et n'est pas une phrase BIP-39 non plus.
 */
export function isBip39Wallet(wallets: WalletMeta[], id: string): boolean {
  const t = wallets.find((w) => w.id === id)?.type;
  return t === undefined || t === 'seed';
}

/** Le portefeuille ne sert-il QU'UNE famille ? Laquelle — ou `null` s'il est multi-chaînes. */
function walletFamily(wallets: WalletMeta[], id: string): ChainFamily | null {
  const w = wallets.find((x) => x.id === id);
  if (w?.type === 'tonPhrase') return 'ton';
  if (w?.type === 'privateKey' || w?.type === 'watch') return w.keyFamily ?? 'evm';
  return null;
}

/**
 * Famille servie par un portefeuille importé, ou `null` s'il vient d'une phrase.
 *
 * `keyFamily` absent vaut `'evm'` : c'est la rétro-compatibilité, tous les
 * imports antérieurs à l'ouverture aux autres chaînes étant des clés EVM.
 */
function privateKeyFamily(wallets: WalletMeta[], id: string): KeyFamily | null {
  const w = wallets.find((x) => x.id === id);
  if (w?.type !== 'privateKey') return null;
  return w.keyFamily ?? 'evm';
}

/** Premier réseau non-test d'une famille donnée, pour y basculer. */
function firstChainOfFamily(family: ChainFamily): string {
  // Réseau principal d'abord ; à défaut un réseau de test de la famille (TON se
  // développe sur son réseau de test avant d'avoir une configuration principale).
  return (
    listChains({ includeTestnets: false }).find((c) => c.family === family)?.id ??
    listChains({ includeTestnets: true }).find((c) => c.family === family)?.id ??
    DEFAULT_CHAIN
  );
}

/**
 * Compte d'une clé importée : une seule adresse, celle de sa famille.
 *
 * Les autres champs restent VIDES à dessein. Y mettre l'adresse qu'on pourrait
 * dériver du même secret sur une autre courbe laisserait croire que le
 * portefeuille détient là-bas aussi — alors que l'utilisateur n'a importé qu'une
 * clé, pour un usage.
 */
/** Compte unique d'un portefeuille d'UNE famille (clé importée, adresse suivie). */
function storedAccountForAddress(family: KeyFamily, address: string): StoredAccount {
  const base: StoredAccount = { index: 0, label: '', evmAddress: '', btcAddress: '' };
  if (family === 'bitcoin') return { ...base, btcAddress: address };
  if (family === 'solana') return { ...base, solAddress: address };
  return { ...base, evmAddress: address };
}

function storedAccountFromRawKey(family: KeyFamily, secret: Uint8Array): StoredAccount {
  return storedAccountForAddress(family, addressFromRawKey(family, secret));
}

/**
 * Attente avant le prochain essai de code, horloge corrigée. Un échec daté du
 * FUTUR (horloge reculée depuis) est ramené à maintenant, et ramené pour de
 * bon : sans cela l'attente restait figée à son palier tant que l'horloge
 * n'avait pas rattrapé la date enregistrée — des semaines, parfois.
 */
function lockRemainingNow(): number {
  const st = useWallet.getState();
  const now = Date.now();
  if (st.lastFailedAt > now) {
    useWallet.setState({ lastFailedAt: now });
    void saveLockState(st.failedAttempts, now).catch(() => {});
  }
  const wall = lockRemainingMs(st.failedAttempts, Math.min(st.lastFailedAt, now), now);
  /*
   * HORLOGE MONOTONE, en plus de celle du téléphone. Avancer l'heure système
   * effaçait l'attente : l'échec semblait vieux d'une heure. Pour un échec
   * survenu pendant CETTE exécution, l'attente se mesure aussi au chronomètre
   * interne, que les réglages ne touchent pas. (Après un redémarrage, seule
   * l'heure système reste : aucune horloge monotone ne survit sans module natif.)
   */
  const mono = monoFail && monoFail.attempts === st.failedAttempts ? lockRemainingMs(st.failedAttempts, monoFail.at, monoNow()) : 0;
  return Math.max(wall, mono);
}

/** Attente avant le prochain essai de code (écran de déverrouillage) — même règle que le portefeuille. */
export function pinLockRemainingMs(): number {
  return lockRemainingNow();
}

function monoNow(): number {
  const p = (globalThis as { performance?: { now?: () => number } }).performance;
  return typeof p?.now === 'function' ? p.now() : Date.now();
}
/** Dernier échec de code observé pendant cette exécution, daté au chronomètre monotone. */
let monoFail: { attempts: number; at: number } | null = null;

/**
 * Clé privée EVM prête à signer, quelle que soit l'origine du wallet actif :
 * dérivée de la seed (wallet HD) ou clé importée telle quelle (wallet clé privée).
 * Le secret ne vit que le temps de l'appel.
 */
async function revealEvmSigningKey(
  wallets: WalletMeta[],
  activeWalletId: string,
  accountIndex: number,
  unlock: Unlock,
): Promise<string> {
  if (walletFamily(wallets, activeWalletId) === 'ton') {
    throw new WalletError('NOT_SUPPORTED', 'import.WRONG_FAMILY:ton:evm');
  }
  /*
   * Une clé Bitcoin ou Solana importée est aussi 32 octets : sans ce refus,
   * elle serait prise pour une clé EVM et signerait depuis une AUTRE adresse
   * que celle du portefeuille (signature personnelle, typée, transaction).
   */
  const pkFamily = privateKeyFamily(wallets, activeWalletId);
  if (pkFamily && pkFamily !== 'evm') {
    throw new WalletError('NOT_SUPPORTED', `import.WRONG_FAMILY:${pkFamily}:evm`);
  }
  const secret = await revealMnemonic(activeWalletId, unlock);
  if (isPrivateKeyWallet(wallets, activeWalletId)) return normalizeEvmPrivateKey(secret);
  const seed = await mnemonicToSeed(secret);
  try {
    return deriveEvmAccount(seed, accountIndex).privateKey;
  } finally {
    seed.fill(0); // graine effacée : elle servait à chaque signature EVM et restait en mémoire
  }
}

/**
 * Configuration d'un réseau, SANS instancier d'adaptateur.
 *
 * `toAccount` et `setActiveWallet` n'ont besoin que de la famille et du drapeau
 * « réseau de test ». Passer par `getAdapter` exigeait un adaptateur v1 pour
 * chaque famille — TON n'en a pas, et ouvrir une phrase TON aurait planté ici.
 * Même message qu'avant pour un réseau inconnu.
 */
function chainConfig(chainId: string): ChainConfig {
  const config = listChains({ includeTestnets: true }).find((c) => c.id === chainId);
  if (!config) throw new Error(`Chaîne inconnue: ${chainId}`);
  return config;
}

function toAccount(accounts: StoredAccount[], activeIndex: number, chainId: string): Account | null {
  const a = accounts.find((x) => x.index === activeIndex) ?? accounts[0];
  if (!a) return null;
  const config = chainConfig(chainId);
  const family = config.family;
  const address = addressForChain(a, config);
  const path = family === 'ton' ? TON_BIP39_PATH : family === 'bitcoin' ? btcPath(a.index) : family === 'solana' ? solPath(a.index) : evmPath(a.index);
  return { chain: chainId, address, index: a.index, path };
}

/**
 * Rétro-compat : les comptes créés avant l'ajout de Solana n'ont pas de
 * `solAddress`, ceux d'avant TON pas de `tonPublicKey` (compte 0 seulement). On
 * les complète dès qu'on dispose de la phrase (au déverrouillage), en calculant
 * la graine UNE fois pour les deux, puis on persiste. Sans effet si tout est
 * déjà rempli.
 *
 * Réservé aux portefeuilles BIP-39 : l'appelant le vérifie (`isBip39Wallet`).
 */
async function backfillPhraseAccounts(
  walletId: string,
  mnemonic: string,
  accounts: StoredAccount[],
): Promise<StoredAccount[]> {
  const updated = await backfillPhraseAccountsRaw(walletId, mnemonic, accounts);
  // Adresses complétées (Solana, TON) : une lecture seule qui les suivait n'a plus lieu d'être.
  if (updated !== accounts) await dropSupersededWatch(updated, walletId);
  return updated;
}

async function backfillPhraseAccountsRaw(
  walletId: string,
  mnemonic: string,
  accounts: StoredAccount[],
): Promise<StoredAccount[]> {
  const needSol = accounts.some((a) => !a.solAddress);
  const needTon = accounts.some((a) => a.index === 0 && !a.tonPublicKey);
  if (accounts.length === 0 || (!needSol && !needTon)) return accounts;
  const seed = await mnemonicToSeed(mnemonic);
  try {
    const ton = needTon ? tonFields(mnemonic, seed) : {};
    const updated = accounts.map((a) => ({
      ...a,
      ...(a.solAddress ? {} : { solAddress: deriveSolanaAccount(seed, a.index).address }),
      ...(a.index === 0 && !a.tonPublicKey ? ton : {}),
    }));
    await saveAccounts(walletId, updated);
    return updated;
  } finally {
    seed.fill(0);
  }
}

/** Révèle la seed du wallet `id` (biométrie ou PIN), de façon transitoire. */
async function revealMnemonic(id: string, unlock: Unlock): Promise<string> {
  // Lecture seule : aucune clé. Dernier rempart, quel que soit l'écran qui demande à signer.
  if (isWatchWallet(useWallet.getState().wallets, id)) {
    throw new WalletError('WATCH_ONLY', 'Portefeuille en lecture seule : rien ne peut être signé.');
  }
  console.log('[KALYX-VAULT] reveal:start', { walletId: id, mode: 'biometric' in unlock ? 'biometric' : 'pin' });
  if ('biometric' in unlock) {
    /*
     * PIN BIOMÉTRIQUE (schéma actuel) : un geste rend le PIN, qui ouvre ce coffre
     * comme le chemin PIN — quel que soit le portefeuille.
     */
    if (await hasBiometricPin()) {
      const vault = await loadVault(id);
      if (!vault) throw new WalletError('VAULT_MISSING', 'Aucun coffre');
      const pin = await readBiometricPin();
      biometricRead(unlock); // clé lue POUR CETTE demande ; abandonnée entre-temps → rien n'est rendu
      return decryptWithBiometricPin(vault, pin, id);
    }
    /*
     * ANCIEN SCHÉMA (copie par portefeuille), gardé pour la migration : remplacé
     * par le PIN biométrique au prochain déverrouillage par code (`healBiometric`).
     *
     * Copie PROTÉGÉE par l'OS : c'est la lecture elle-même qui affiche l'invite
     * (une seule). Annulée → repli sur le PIN ; clé invalidée → idem, et la copie
     * sera réécrite au prochain PIN (`healBiometric`).
     */
    if (await isBiometricSeedGated(id)) {
      let m: string | null;
      try {
        m = await readBiometricSeed(id, biometricPrompt());
      } catch (e) {
        console.log('[KALYX-VAULT] reveal:biometric-gated-refused', { error: e instanceof Error ? e.message.slice(0, 120) : 'unknown' });
        throw new WalletError('BIOMETRIC_REFUSED', 'Biometric request refused');
      }
      console.log('[KALYX-VAULT] reveal:biometric-gated', { found: !!m });
      if (!m) throw new WalletError('BIOMETRIC_NOT_SET', 'Biometric key invalidated for this wallet');
      biometricRead(unlock); // clé lue POUR CETTE demande ; abandonnée entre-temps → rien n'est rendu
      return m;
    }
    /*
     * Aucune copie (PIN biométrique effacé après un changement de code, ou
     * jamais écrit) : on le dit AVANT l'invite. Sinon l'utilisateur posait le
     * doigt pour rien, puis on lui demandait quand même le code.
     */
    if (!(await hasBiometricSeed(id))) {
      throw new WalletError('BIOMETRIC_NOT_SET', 'No biometric vault for this wallet');
    }
    // Ancienne copie en clair : invite de l'app, PUIS lecture (migrée ensuite, cf. unlockWithBiometrics).
    const ok = await authenticate();
    /*
     * Codes typés et non messages : l'interface testait
     * `e.message.includes('refusée')`, donc elle matchait des chaînes
     * FRANÇAISES. Traduire ou reformuler ces messages aurait cassé en silence
     * le repli sur le PIN — l'utilisateur se serait retrouvé bloqué sans erreur
     * visible. C'est précisément ce que les codes du domaine existent pour
     * éviter (cf. src/domain/errors.ts).
     */
    console.log('[KALYX-VAULT] reveal:biometric-prompt', { ok });
    if (!ok) throw new WalletError('BIOMETRIC_REFUSED', 'Biometric request refused');
    const m = await readLegacyBiometricSeed(id);
    console.log('[KALYX-VAULT] reveal:biometric-secret', { found: !!m });
    if (!m) throw new WalletError('BIOMETRIC_NOT_SET', 'No biometric vault for this wallet');
    biometricRead(unlock);
    return m;
  }
  const vault = await loadVault(id);
  if (!vault) throw new WalletError('VAULT_MISSING', 'Aucun coffre');
  /*
   * LE COMPTEUR DE TENTATIVES EST ICI, pas seulement sur l'écran de
   * déverrouillage. Toutes les confirmations par PIN passent par cette fonction
   * — envoyer, signer, RÉVÉLER LA PHRASE, exporter la clé — et elles
   * déchiffraient sans compter ni respecter le blocage : avec le téléphone
   * déverrouillé entre les mains, on pouvait essayer les codes un par un sur
   * « Révéler la phrase » sans jamais être arrêté.
   */
  const st = useWallet.getState();
  if (lockRemainingNow() > 0) {
    throw new WalletError('LOCKED_OUT', 'Trop de tentatives. Réessaie plus tard.');
  }
  /*
   * La tentative est ÉCRITE comme ratée AVANT la vérification (~1 s de
   * scrypt), et effacée seulement si le code est bon. Enregistrée après, elle
   * se perdait si l'app était tuée pendant ce temps, ou avant la fin de
   * l'écriture : un essai gratuit à chaque relance.
   */
  await saveLockState(st.failedAttempts + 1, Date.now());
  console.log('[KALYX-VAULT] reveal:pin-decrypt', { failedAttempts: st.failedAttempts });
  try {
    const secret = await decryptSecret(vault, unlock.pin);
    console.log('[KALYX-VAULT] reveal:pin-ok');
    upgradeVaultLater(id, vault, secret, unlock.pin);
    useWallet.setState({ failedAttempts: 0, lastFailedAt: 0 });
    await saveLockState(0, 0);
    return secret;
  } catch (e) {
    if (isWalletError(e) && e.code === 'WRONG_PIN') {
      const failedAttempts = useWallet.getState().failedAttempts + 1;
      const lastFailedAt = Date.now();
      useWallet.setState({ failedAttempts, lastFailedAt });
      await saveLockState(failedAttempts, lastFailedAt); // survit au redémarrage
    } else {
      // Pas une erreur de code (coffre illisible…) : la tentative n'en était pas une.
      await saveLockState(st.failedAttempts, st.lastFailedAt).catch(() => {});
    }
    throw e;
  }
}

function newWalletId(): string {
  return `w${Date.now().toString(36)}${Math.floor(Math.random() * 1000)}`;
}

/**
 * Forme canonique BIP-39 d'une phrase importée : minuscules, espaces normalisés.
 * Les wordlists BIP-39 sont TOUTES en minuscules ; la seed dérivée est identique
 * (vérifié), mais stocker/afficher la forme canonique garantit la portabilité vers
 * les wallets stricts (qui rejettent « Belt » avec majuscule) et un affichage propre.
 */
function canonicalMnemonic(m: string): string {
  return m.trim().toLowerCase().replace(/\s+/g, ' ');
}

/**
 * Export de TOUS les portefeuilles à secret, chacun avec son identifiant.
 *
 * `exportAllWallets` n'en rend que le contenu ; l'activation de la sauvegarde
 * automatique (lib/backupKeys.ts) a besoin de l'identifiant pour sceller chaque
 * secret sous son nom — le retrouver par la position dans la liste serait faux
 * dès qu'un portefeuille est ajouté ou retiré pendant l'export.
 */
export async function exportWalletsWithIds(unlock: Unlock): Promise<{ id: string; wallet: BackupWallet }[]> {
  assertNotDecoy(); // session leurre : ni export (il remplacerait la vraie sauvegarde), ni changement de code
  await (await import('./whitelistStore')).assertSecretsExportable();
  const { wallets, activeWalletId } = useWallet.getState();
  /*
   * L'identité est prouvée UNE FOIS (code vérifié, ou UN geste qui rend le PIN
   * biométrique) : tous les coffres partagent le même code, et redemander à
   * chaque itération n'ajouterait aucune sécurité — seulement des invites en
   * cascade et des occasions d'échouer à moitié. Ancien schéma biométrique avec
   * plusieurs coffres : refus immédiat, sans invite (l'écran propose le code).
   */
  const readSecret = await multiVaultReader(unlock, wallets.filter((w) => w.type !== 'watch').map((w) => w.id));
  const out: { id: string; wallet: BackupWallet }[] = [];
  const exportedAccounts: Record<string, StoredAccount[]> = {};
  for (const w of wallets) {
    // Adresse suivie : aucun secret, rien à sauvegarder (elle n'a jamais eu de coffre).
    if (w.type === 'watch') continue;
    const vault = await loadVault(w.id);
    /*
     * Portefeuille à secret SANS coffre : on ne fabrique pas un secret vide,
     * mais on ne le saute plus en silence non plus. Le sauter rendait une
     * sauvegarde incomplète, annoncée réussie — l'utilisateur découvrait le
     * trou en restaurant. Mieux vaut un export refusé, qui se voit.
     */
    if (!vault) throw new WalletError('VAULT_MISSING', `Coffre absent pour un portefeuille à secret (${w.type ?? 'seed'}) : sauvegarde incomplète refusée`);
    const secret = await readSecret(w.id, vault);
    out.push({
      id: w.id,
      wallet: {
        label: w.label ?? '',
        // Une phrase TON part comme `'seed'` : la restauration la reclasse d'après
        // la phrase elle-même (`classifyRecoveryPhrase`), sans champ de plus.
        type: w.type === 'privateKey' ? 'privateKey' : 'seed',
        ...(w.type === 'privateKey' ? { keyFamily: w.keyFamily ?? 'evm' } : {}),
        secret,
        // Comptes (numéro + nom) : sans eux, la restauration ne recréait que le compte n°1.
        accounts: (exportedAccounts[w.id] = w.id === activeWalletId ? useWallet.getState().accounts : (await loadAccounts(w.id)) ?? []).map((a) => ({ index: a.index, label: a.label ?? '' })),
      },
    });
  }
  // Empreinte de CE QUI VIENT D'ÊTRE EXPORTÉ, reprise quand la sauvegarde aboutit (voir `backupDigestToRecord`).
  lastExportDigest = backupDigest(wallets, exportedAccounts);
  return out;
}

export const useWallet = create<WalletState>((set, get) => ({
  ready: false,
  hasWallet: false,
  isUnlocked: false,
  wallets: [],
  activeWalletId: 'primary',
  accounts: [],
  activeAccountIndex: 0,
  activeChain: DEFAULT_CHAIN,
  account: null,
  draftMnemonic: null,
  draftWasImported: false,
  failedAttempts: 0,
  lastFailedAt: 0,

  bootstrap: async () => {
    setDecoySession(false);
    // Changement de PIN interrompu (app tuée pendant l'écriture) : tout revient à l'ancien PIN.
    try {
      if (await rollbackPinChange()) console.log('[KALYX-VAULT] init:pin-change-rolled-back');
    } catch (e) {
      // Journal gardé : le prochain lancement réessaie. Le démarrage, lui, continue.
      console.warn('[KALYX-VAULT] init:pin-change-rollback-failed', e);
    }
    let wallets = await loadWalletsList();
    // Migration douce : un ancien wallet unique devient 'primary' (clés inchangées).
    if (wallets.length === 0 && (await hasVault('primary'))) {
      wallets = [{ id: 'primary', label: '' }];
      await saveWalletsListSafe(wallets);
    }
    /*
     * MIGRATION DES NOMS PAR DÉFAUT. Les versions précédentes écrivaient
     * « Portefeuille principal », « Compte 2 »… en français DANS le stockage.
     * Un utilisateur anglophone les voyait donc en français, et changer de
     * langue n'y changeait rien puisque le texte était figé sur le disque.
     * On vide ces libellés une fois pour toutes : vide = nom par défaut, résolu
     * à l'affichage depuis la langue active. Un nom réellement choisi par
     * l'utilisateur ne correspond à aucun de ces motifs et n'est pas touché.
     */
    if (wallets.some((w) => isLegacyDefaultName(w.label))) {
      wallets = wallets.map((w) => (isLegacyDefaultName(w.label) ? { ...w, label: '' } : w));
      await saveWalletsListSafe(wallets);
    }
    // Portefeuilles d'avant les avatars : chacun reçoit le sien, tiré au hasard, une fois.
    if (wallets.some((w) => !w.avatar)) {
      wallets = wallets.map((w) => (w.avatar ? w : { ...w, avatar: randomAvatarId() }));
      await saveWalletsListSafe(wallets);
    }
    /*
     * Portefeuille du dernier lancement, s'il existe ENCORE : il peut avoir été
     * supprimé entre-temps, et repartir sur un identifiant fantôme donnerait un
     * portefeuille vide sans rien expliquer.
     */
    const savedWallet = await kvGet(K_ACTIVE_WALLET).catch(() => null);
    const activeWalletId =
      (savedWallet && wallets.some((w) => w.id === savedWallet) ? savedWallet : wallets[0]?.id) ?? 'primary';
    let accounts = wallets.length ? (await loadAccounts(activeWalletId)) ?? [] : [];
    if (accounts.some((a) => isLegacyDefaultName(a.label))) {
      accounts = accounts.map((a) => (isLegacyDefaultName(a.label) ? { ...a, label: '' } : a));
      await saveAccounts(activeWalletId, accounts);
    }
    // Compteur anti-brute-force persistant : recharge le verrouillage temporaire.
    const lock = await loadLockState();
    // Réseau actif du dernier lancement (sinon réseau par défaut).
    const savedChain = await kvGet(K_ACTIVE_CHAIN).catch(() => null);
    const restoredChain = savedChain && hasChain(savedChain) ? savedChain : get().activeChain;
    /*
     * Un portefeuille d'UNE famille (clé importée, phrase TON, adresse suivie)
     * rouvert sur un réseau d'une autre famille n'aurait aucune adresse à
     * montrer : on le ramène sur un réseau de sa famille.
     */
    const onlyFamily = walletFamily(wallets, activeWalletId);
    const activeChain = onlyFamily && chainConfig(restoredChain).family !== onlyFamily ? firstChainOfFamily(onlyFamily) : restoredChain;

    /*
     * Compte du dernier lancement, s'il appartient bien à CE portefeuille. Un
     * indice conservé d'un autre portefeuille, ou d'un compte supprimé depuis,
     * afficherait le solde de quelqu'un d'autre — on retombe alors sur le
     * premier compte.
     */
    const savedIndex = Number(await kvGet(K_ACTIVE_ACCOUNT).catch(() => null));
    const activeAccountIndex = accounts.some((a) => a.index === savedIndex) ? savedIndex : (accounts[0]?.index ?? 0);

    set({
      ready: true,
      hasWallet: wallets.length > 0 && accounts.length > 0,
      isUnlocked: false,
      wallets,
      activeWalletId,
      accounts,
      activeAccountIndex,
      activeChain,
      account: toAccount(accounts, activeAccountIndex, activeChain),
      failedAttempts: lock.failedAttempts,
      lastFailedAt: lock.lastFailedAt,
    });
  },

  newDraft: (strength = 128) => {
    cancelRestoredBackup(); // nouvelle phrase : on ne restaure plus
    set({ draftMnemonic: generateMnemonic(strength), draftWasImported: false });
  },

  setImportedDraft: (mnemonic) => {
    const m = canonicalMnemonic(mnemonic);
    phraseKindForImport(m); // refus traduit : phrase invalide, ou TON pas encore disponible
    // Brouillon étranger à la sauvegarde attendue (autre import, restauration abandonnée) : plus rien à attendre.
    if (restoreBaseline && !restoreBaseline.expected.has(secretFingerprint('seed', m))) cancelRestoredBackup();
    set({ draftMnemonic: m, draftWasImported: true });
  },

  confirmDraft: async (pin, opts) => {
    const m = get().draftMnemonic;
    if (!m) throw new Error('Aucun mnémonique de brouillon');
    const imported = get().draftWasImported;
    /*
     * GARDE-FOU CRITIQUE — perte de fonds.
     *
     * Cette fonction est celle du TOUT PREMIER lancement : elle écrit sur le
     * coffre `primary` et REMPLACE la liste des wallets par une seule entrée.
     * L'appeler alors qu'un wallet existe déjà écrase sa phrase de récupération
     * de façon IRRÉVERSIBLE — si l'utilisateur ne l'avait pas notée, ses fonds
     * sont perdus pour toujours.
     *
     * Le cas s'est produit : `app/import.tsx` et `app/restore-drive.tsx`
     * routaient vers /set-pin sans regarder si un wallet existait. Importer
     * depuis Google après avoir créé un wallet détruisait le premier.
     *
     * Les écrans corrigés passent désormais par `importWallet`, qui AJOUTE.
     * Cette garde reste le filet : aucun chemin futur ne pourra plus détruire
     * un coffre par simple erreur de navigation.
     */
    if (get().hasWallet || get().wallets.length > 0) {
      throw new WalletError(
        'WALLET_ALREADY_EXISTS',
        'Un wallet existe déjà : utiliser importWallet, qui ajoute sans écraser.',
      );
    }
    assertValidPin(pin);
    const id = 'primary';
    const kind = phraseKindForImport(m);
    const accounts = await accountsForPhrase(m, kind);
    await saveVault(id, await encryptSecret(m, pin));
    await saveAccounts(id, accounts);
    /*
     * BIOMÉTRIE : on aligne À LA FOIS le coffre et le RÉGLAGE sur le choix fait
     * à l'écran, dans les deux sens.
     *
     * Bug corrigé : seul le coffre était écrit, et uniquement quand la case
     * était cochée. Le réglage `biometricEnabled` n'était jamais touché par la
     * création. Après une réinitialisation puis une re-création avec la case
     * DÉCOCHÉE, le réglage restait à `true` d'une vie précédente : l'écran de
     * déverrouillage demandait donc l'empreinte à chaque ouverture, puis
     * échouait — le coffre biométrique ne correspondait plus au nouveau wallet —
     * en affichant « à réactiver dans Réglages ». Symétriquement, cocher la case
     * stockait bien la seed mais laissait le réglage à `false` : la biométrie ne
     * était jamais proposée.
     *
     * C'est fait ICI et non dans l'écran : la création est le seul endroit qui
     * sait que l'état précédent doit être oublié.
     */
    /*
     * L'OS demande le geste pour écrire la copie protégée : refusé, le
     * portefeuille est quand même créé, simplement sans biométrie (activable
     * plus tard dans les réglages).
     */
    // Restes d'une vie précédente (le trousseau iOS survit à la désinstallation) : effacés dans tous les cas.
    await disableBiometricSeed(id).catch(() => {});
    await clearBiometricPin().catch(() => {});
    let biometricOn = !!opts?.enableBiometric;
    if (biometricOn) {
      try {
        await writeBiometricPin(pin, biometricPrompt());
      } catch {
        biometricOn = false;
        await clearBiometricPin().catch(() => {});
      }
    }
    useSettings.getState().setBiometricEnabled(biometricOn);
    const wallets: WalletMeta[] = [{ id, label: '', avatar: randomAvatarId(), ...(kind === 'ton' ? { type: 'tonPhrase' as const } : {}) }];
    await saveWalletsListSafe(wallets);
    noteRestoredSecret('seed', m); // restauration attendue : ce secret en fait-il partie ?
    // Synchro automatique déjà active (cas rare au premier lancement) : le secret est scellé tant qu'il est en main.
    await sealWalletSecret(id, wallets[0].type, m, pin);
    // Une phrase TON n'a d'adresse que sur TON : on ouvre directement sur ce réseau.
    const chain = kind === 'ton' ? firstChainOfFamily('ton') : get().activeChain;
    set({
      wallets,
      activeWalletId: id,
      accounts,
      activeAccountIndex: 0,
      activeChain: chain,
      account: toAccount(accounts, 0, chain),
      hasWallet: true,
      isUnlocked: true,
      draftMnemonic: null,
      draftWasImported: false,
    });
    // Phrase IMPORTÉE au premier lancement (pas une phrase neuve, qui n'a rien) : comptes 2, 3… déjà utilisés.
    // Pas pour une sauvegarde restaurée : elle liste déjà ses comptes (restoreAccounts).
    if (imported && kind !== 'ton' && opts?.discover !== false) discoverAfterImport(id, m);
  },

  unlockWithPin: async (pin) => {
    if (lockRemainingNow() > 0) {
      throw new WalletError('LOCKED_OUT', 'Trop de tentatives. Réessaie plus tard.');
    }
    const { failedAttempts, lastFailedAt, activeWalletId } = get();
    setDecoySession(false);
    try {
      const authId = authWalletId(get().wallets, activeWalletId);
      const secret = await revealMnemonic(authId, { pin });
      void markPinEntered();
      // Seule une phrase BIP-39 dérive des comptes : ni une clé privée, ni une
      // phrase TON ne passent par le rattrapage (qui ferait une dérivation BIP-39).
      const accounts = authId === activeWalletId && isBip39Wallet(get().wallets, activeWalletId)
        ? await backfillPhraseAccounts(activeWalletId, secret, get().accounts)
        : get().accounts;
      set({
        isUnlocked: true,
        failedAttempts: 0,
        lastFailedAt: 0,
        accounts,
        account: toAccount(accounts, get().activeAccountIndex, get().activeChain),
      });
      /*
       * MÊME DÉLAI qu'une ouverture par le code de contrainte (deux
       * déchiffrements) : avec un leurre configuré, on en fait un second, à
       * blanc. Un observateur ne distingue pas les deux ouvertures au chrono.
       */
      const duress = await loadDuressMeta();
      const decoyVault = duress ? await loadVault(duress.id) : null;
      if (decoyVault) await decryptSecret(decoyVault, pin).catch(() => {});
      // Impulsion d'Ouverture (docs/08 §12) : le halo s'ouvre depuis le centre.
      // L'Aura l'abandonne si aucun halo n'est visible — c'est le cas
      // aujourd'hui sur l'écran de déverrouillage, qui n'en a pas encore
      // (étape 4). L'événement est néanmoins émis ICI, à la source, parce que
      // c'est le seul endroit qui sait qu'un déverrouillage a RÉUSSI.
      aura.pulse('unlock');
      void saveLockState(0, 0); // réinitialise le compteur persistant
      void backfillOtherWallets(get().wallets, activeWalletId, async (id) => {
        const vault = await loadVault(id);
        return vault ? decryptSecret(vault, pin) : null;
      }).then(() => purgeLegacyBiometricCopies(get().wallets)).catch(() => {});
    } catch (e) {
      // Code faux pour les vrais coffres : est-ce le code de CONTRAINTE ?
      if (isWalletError(e) && e.code === 'WRONG_PIN' && (await enterDecoy(pin, failedAttempts, lastFailedAt))) return;
      // Tentative ratée déjà comptée par `revealMnemonic`.
      throw e;
    }
  },

  hasDuress: async () => !isDecoySession() && (await loadDuressMeta()) !== null,

  bootDecoy: async (decoyId) => {
    const meta = await loadDuressMeta();
    const accounts = (meta && meta.id === decoyId ? await loadAccounts(decoyId) : null) ?? [];
    if (!meta || !accounts.length) {
      // Leurre introuvable : démarrage ordinaire (verrouillé).
      await (await import('./decoyCurtain')).liftCurtain(() => {
        setDecoySession(false);
        void get().bootstrap();
      });
      return;
    }
    /*
     * Les clés de stockage du LEURRE (son cliché de soldes, indexé par ses
     * adresses) deviennent lisibles et inscriptibles : il rouvre sur ses
     * derniers soldes connus, comme un vrai portefeuille, au lieu de tout
     * recharger à chaque fois.
     */
    const own = accounts.flatMap((a) => [a.evmAddress?.toLowerCase(), a.solAddress, a.btcAddress?.toLowerCase(), a.tonPublicKey?.toLowerCase()]).filter((x): x is string => !!x && x.length >= 20);
    setDecoySession(true, [decoyId, ...own]);
    const lock = await loadLockState();
    const chain = get().activeChain;
    set({
      ready: true,
      hasWallet: true,
      isUnlocked: true,
      wallets: [{ id: meta.id, label: meta.label, avatar: meta.avatar }],
      activeWalletId: meta.id,
      accounts,
      activeAccountIndex: 0,
      activeChain: chain,
      account: toAccount(accounts, 0, chain),
      failedAttempts: lock.failedAttempts,
      lastFailedAt: lock.lastFailedAt,
    });
    // Même Impulsion d'Ouverture qu'un vrai déverrouillage.
    aura.pulse('unlock');
  },

  setupDuress: async (mainPin, duressPin) => {
    assertNotDecoy();
    assertValidPin(duressPin);
    if (duressPin === mainPin) throw new WalletError('INVALID_PIN', 'duress.SAME_AS_MAIN');
    // Même longueur que le vrai code : l'écran de déverrouillage (nombre de points) ne trahit rien.
    if (duressPin.length !== mainPin.length) throw new WalletError('INVALID_PIN', 'duress.LENGTH');
    await proveIdentity({ pin: mainPin }); // vrai code exigé
    const old = await loadDuressMeta();
    const id = newWalletId(); // identifiant ordinaire : rien ne le distingue d'un vrai portefeuille
    const m = generateMnemonic(128);
    const accounts = [await deriveStoredAccount(m, 0, '')];
    await saveVault(id, await encryptSecret(m, duressPin));
    await saveAccounts(id, accounts);
    await kvSet(K_DURESS, JSON.stringify({ id, label: '', avatar: randomAvatarId() }), KV_DEVICE_ONLY);
    if (old) await wipeWallet(old.id).catch(() => {}); // l'ancien leurre (et son code) disparaissent
    /*
     * BIOMÉTRIE COUPÉE : un visage ou une empreinte ouvrent toujours les VRAIS
     * portefeuilles — sous la contrainte, on présenterait le visage de la
     * victime et le code de contrainte ne servirait à rien.
     */
    await clearBiometricPin().catch(() => {});
    await purgePerWalletBiometric(get().wallets);
    useSettings.getState().setBiometricEnabled(false);
  },

  removeDuress: async (unlock) => {
    assertNotDecoy();
    await proveIdentity(unlock);
    const meta = await loadDuressMeta();
    if (meta) await wipeWallet(meta.id).catch(() => {});
    await kvDel(K_DURESS, KV_DEVICE_ONLY);
  },

  duressAccounts: async () => {
    if (isDecoySession()) return [];
    const meta = await loadDuressMeta();
    return meta ? (await loadAccounts(meta.id)) ?? [] : [];
  },

  unlockWithBiometrics: async () => {
    const { activeWalletId } = get();
    console.log('[KALYX-VAULT] unlockWithBiometrics:start');
    // Plus de 72 h sans le code : il est exigé avant toute biométrie (lib/pinCadence).
    if (await pinRequiredAgain()) throw new WalletError('PIN_REQUIRED', 'Code requis');
    if (await hasBiometricPin()) {
      /*
       * PIN BIOMÉTRIQUE : UN geste rend le PIN ; le coffre d'authentification
       * (l'actif, ou le premier à clé) se déchiffre comme au code, et les AUTRES
       * portefeuilles sont rattrapés avec ce même PIN, sans autre invite.
       */
      const authId = authWalletId(get().wallets, activeWalletId);
      const vault = await loadVault(authId);
      if (!vault) throw new WalletError('VAULT_MISSING', 'Aucun coffre');
      let pin: string | null = await readBiometricPin();
      const secret = await decryptWithBiometricPin(vault, pin);
      const accounts = authId === activeWalletId && isBip39Wallet(get().wallets, activeWalletId)
        ? await backfillPhraseAccounts(activeWalletId, secret, get().accounts)
        : get().accounts;
      set({
        isUnlocked: true,
        accounts,
        account: toAccount(accounts, get().activeAccountIndex, get().activeChain),
      });
      aura.pulse('unlock');
      const bioPin = pin;
      pin = null;
      void backfillOtherWallets(get().wallets, activeWalletId, async (id) => {
        const v = await loadVault(id);
        return v ? decryptSecret(v, bioPin) : null;
      })
        // Copies en clair héritées (lot 1) et copies par portefeuille : le PIN biométrique les remplace.
        .then(() => purgeLegacyBiometricCopies(get().wallets))
        .then(() => purgePerWalletBiometric(get().wallets))
        .catch(() => {});
      return;
    }
    /*
     * ANCIEN SCHÉMA (copie par portefeuille). Il rend la PHRASE, pas le PIN : la
     * migration vers le PIN biométrique est impossible ici ; elle se fait au
     * prochain déverrouillage par code (`healBiometric`).
     */
    const authId = await authWalletFor({ biometric: true });
    const legacy = !(await isBiometricSeedGated(authId));
    const secret = await revealMnemonic(authId, { biometric: true });
    /*
     * MIGRATION de l'ancienne copie en clair vers la copie protégée par l'OS,
     * juste après un geste réussi. Le système redemande le geste pour chiffrer ;
     * refusé, l'ancienne copie reste et la migration sera retentée.
     */
    if (legacy) void enableBiometricSeed(authId, secret, biometricPrompt()).catch(() => {});
    const accounts = authId === activeWalletId && isBip39Wallet(get().wallets, activeWalletId)
      ? await backfillPhraseAccounts(activeWalletId, secret, get().accounts)
      : get().accounts;
    set({
      isUnlocked: true,
      accounts,
      account: toAccount(accounts, get().activeAccountIndex, get().activeChain),
    });
    // §3.5 : la fenêtre biométrique appartient au système et ne peut pas être
    // animée. La continuité se joue au TIMING — l'impulsion part à l'instant
    // où l'OS rend la main, sans coupure visible entre lui et Kalyx.
    aura.pulse('unlock');
    // Secrets biométriques des autres portefeuilles, déjà autorisés par ce geste.
    // Sans invite : seules les anciennes copies se lisent ainsi ; les autres attendront le PIN.
    void backfillOtherWallets(get().wallets, activeWalletId, (id) => readLegacyBiometricSeed(id))
      // Lues une dernière fois ci-dessus, les copies en clair des AUTRES portefeuilles disparaissent.
      // Celle du portefeuille d'authentification est remplacée par la migration (si le geste a été accepté).
      .then(() => purgeLegacyBiometricCopies(get().wallets.filter((w) => w.id !== authId)))
      .catch(() => {});
  },

  verifyPin: async (pin) => {
    // Déchiffre le coffre à la volée : réussit = PIN correct, sinon WRONG_PIN.
    await proveIdentity({ pin });
  },

  verifyConnect: async (unlock) => {
    if (isWatchWallet(get().wallets, get().activeWalletId)) {
      throw new WalletError('WATCH_ONLY', 'Portefeuille en lecture seule : il ne se connecte à aucun site.');
    }
    await proveIdentity(unlock);
  },

  verifyUnlock: async (unlock) => {
    // Biométrie (lecture gated) ou PIN : réussit = identité prouvée, seed jetée.
    await proveIdentity(unlock);
  },

  setActiveChain: (chainId) => {
    // Garde-fou : un id inconnu (réseau perso supprimé) retomberait en crash via
    // getAdapter. On bascule alors sur le réseau par défaut, toujours valide.
    const safe = hasChain(chainId) ? chainId : DEFAULT_CHAIN;
    technicalLogger.logSys(`Switched active network to ${safe}`, { chainId: safe });
    set({ activeChain: safe, account: toAccount(get().accounts, get().activeAccountIndex, safe) });
    kvSet(K_ACTIVE_CHAIN, safe).catch(() => {});
  },

  setActiveAccount: (index) => {
    set({ activeAccountIndex: index, account: toAccount(get().accounts, index, get().activeChain) });
    // Persisté, comme le réseau actif : sans cela le choix ne survivait pas à
    // une sortie de l'app.
    rememberActive(get().activeWalletId, index);
  },

  addAccount: async (unlock, label) => {
    const { activeWalletId } = get();
    /*
     * Une clé privée n'a qu'un compte, une phrase TON aussi (une phrase, une clé).
     * Code traduit, et non plus une phrase française dans toutes les langues.
     */
    if (!isBip39Wallet(get().wallets, activeWalletId)) {
      throw new WalletError('NOT_SUPPORTED', 'import.SINGLE_ACCOUNT');
    }
    const mnemonic = await revealMnemonic(activeWalletId, unlock);
    let created: StoredAccount | null = null;
    const seed = await mnemonicToSeed(mnemonic);
    let updated: StoredAccount[] | null;
    try {
      updated = await updateAccounts(activeWalletId, (accounts) => {
        const nextIndex = accounts.reduce((max, a) => Math.max(max, a.index), -1) + 1;
        created = accountFromSeed(mnemonic, seed, nextIndex, label?.trim() || '');
        return [...accounts, created];
      });
    } finally {
      seed.fill(0);
    }
    if (!updated || !created) throw new Error('Comptes illisibles');
    const idx = (created as StoredAccount).index;
    if (get().activeWalletId === activeWalletId) {
      set({ activeAccountIndex: idx, account: toAccount(updated, idx, get().activeChain) });
      rememberActive(activeWalletId, idx);
    }
    await dropSupersededWatch([created], activeWalletId);
    await noteBackupChange('account-added');
  },

  renameAccount: (index, label) => {
    const name = label.trim();
    if (!name) return;
    // Affiché tout de suite ; écrit à son tour (jamais par-dessus une recherche ou un ajout en cours).
    set({ accounts: get().accounts.map((a) => (a.index === index ? { ...a, label: name } : a)) });
    void updateAccounts(get().activeWalletId, (list) => list.map((a) => (a.index === index ? { ...a, label: name } : a)))
      .then(() => noteBackupChange('account-renamed')) // le nom part dans la sauvegarde
      .catch(() => {});
  },

  createWallet: async (pin, label) => {
    assertNotDecoy(); // session leurre : jamais d'écriture sur les vrais portefeuilles
    // Vérifie le PIN (cohérence : un seul PIN d'app) via le wallet actif.
    await proveIdentity({ pin });
    const m = generateMnemonic(128);
    const id = newWalletId();
    const accounts = [await deriveStoredAccount(m, 0, '')];
    await saveVault(id, await encryptSecret(m, pin));
    await saveAccounts(id, accounts);
    const wallets = [...get().wallets, { id, label: label?.trim() || '', avatar: randomAvatarId() }];
    await saveWalletsListSafe(wallets);
    set({ wallets, activeWalletId: id, accounts, activeAccountIndex: 0, account: toAccount(accounts, 0, get().activeChain) });
    noteRestoredSecret('seed', m); // une phrase neuve n'est dans aucune sauvegarde : restauration attendue annulée
    // Sauvegarde automatique : scellé MAINTENANT (le PIN et la phrase sont en main). Ne lève jamais.
    await sealWalletSecret(id, 'seed', m, pin);
    // Liste blanche active : ce portefeuille ne sera « à toi » (destinataire libre) qu'après 24 h.
    void (await import('./whitelistStore')).whitelistActions.noteNewWallet(id).catch(() => {});
    rememberActive(id, 0);
    return m; // à afficher pour sauvegarde
  },

  importWallet: async (mnemonic, pin, label, opts) => {
    assertNotDecoy(); // session leurre : jamais d'écriture sur les vrais portefeuilles
    const m = canonicalMnemonic(mnemonic);
    const kind = phraseKindForImport(m);
    await proveIdentity({ pin }); // vérifie le PIN
    const id = newWalletId();
    const accounts = await accountsForPhrase(m, kind);
    await saveVault(id, await encryptSecret(m, pin));
    await saveAccounts(id, accounts);
    const meta: WalletMeta = { id, label: label?.trim() || '', avatar: randomAvatarId(), ...(kind === 'ton' ? { type: 'tonPhrase' as const } : {}) };
    const wallets = [...get().wallets, meta];
    await saveWalletsListSafe(wallets);
    noteRestoredSecret('seed', m); // restauration attendue : ce secret en fait-il partie ?
    // Sauvegarde automatique : scellé tant que la phrase est en main. Ne lève jamais.
    await sealWalletSecret(id, meta.type, m, pin);
    // Une phrase TON n'a d'adresse que sur TON : on bascule sur ce réseau.
    const chain = kind === 'ton' ? firstChainOfFamily('ton') : get().activeChain;
    set({ wallets, activeWalletId: id, accounts, activeAccountIndex: 0, activeChain: chain, account: toAccount(accounts, 0, chain) });
    // Liste blanche active : ce portefeuille ne sera « à toi » (destinataire libre) qu'après 24 h.
    void (await import('./whitelistStore')).whitelistActions.noteNewWallet(id).catch(() => {});
    rememberActive(id, 0);
    await dropSupersededWatch(accounts, id);
    if (kind !== 'ton' && opts?.discover !== false) discoverAfterImport(id, m); // comptes 2, 3… déjà utilisés, en arrière-plan
  },

  importPrivateKey: async (privateKey, pin, label, family) => {
    assertNotDecoy(); // session leurre : jamais d'écriture sur les vrais portefeuilles
    /*
     * ANALYSE AVANT TOUTE ÉCRITURE. L'import n'acceptait qu'une clé EVM en
     * hexadécimal : un WIF Bitcoin ou un export Phantom étaient refusés sans
     * explication, alors que ce sont les formes que les utilisateurs ont en main.
     */
    const parsed = parseImportedKey(privateKey);
    if (!parsed.ok) throw new WalletError('INVALID_KEY', `import.${parsed.error}`);

    /*
     * LA FAMILLE NE SE DEVINE PAS quand plusieurs sont possibles : 32 octets sur
     * secp256k1 servent l'EVM et Bitcoin, et sont aussi une graine ed25519. Trois
     * adresses différentes pour un même secret — choisir à la place de
     * l'utilisateur, c'est lui montrer un portefeuille vide.
     */
    const candidates = parsed.key.families;
    const chosen = family ?? (candidates.length === 1 ? candidates[0] : null);
    if (!chosen) throw new WalletError('INVALID_KEY', 'import.FAMILY_REQUIRED');
    if (!candidates.includes(chosen)) throw new WalletError('INVALID_KEY', 'import.FAMILY_UNSUPPORTED');

    /*
     * LE WIF NON COMPRESSÉ N'EST PLUS REFUSÉ, et mon refus précédent était mal
     * raisonné. Le drapeau de compression décrit la forme de clé publique que le
     * propriétaire avait utilisée pour SON adresse ; la clé privée, elle, est la
     * même trente-deux octets, et on en dérive parfaitement une adresse segwit
     * natif valide.
     *
     * Surtout, la distinction ne séparait rien : le détenteur d'un WIF COMPRESSÉ
     * peut tout aussi bien avoir des fonds sur l'adresse héritée de la même clé.
     * Refuser le `5…` écartait la forme que les gens ont le plus souvent en main
     * — portefeuilles papier, anciens exports — pour un risque qui existe dans
     * les deux cas.
     *
     * Ce qui protège vraiment est déjà en place : l'écran AFFICHE l'adresse
     * dérivée avant l'import, et prévient quand la clé vient d'un WIF non
     * compressé.
     */
    await proveIdentity({ pin }); // vérifie le PIN (un seul PIN d'app)
    const id = newWalletId();
    const accounts = [storedAccountFromRawKey(chosen, parsed.key.secret)];
    /*
     * Le coffre garde le secret en hexadécimal. Le préfixe `0x` est conservé pour
     * l'EVM : c'est la forme que `normalizeEvmPrivateKey` attend et que tous les
     * coffres existants contiennent.
     */
    const stored = chosen === 'evm' ? '0x' + bytesToHex(parsed.key.secret) : bytesToHex(parsed.key.secret);
    await saveVault(id, await encryptSecret(stored, pin));
    await saveAccounts(id, accounts);
    const wallets: WalletMeta[] = [
      ...get().wallets,
      { id, label: label?.trim() || '', type: 'privateKey', keyFamily: chosen, avatar: randomAvatarId() },
    ];
    await saveWalletsListSafe(wallets);
    noteRestoredSecret('privateKey', stored); // restauration attendue : ce secret en fait-il partie ?
    // Sauvegarde automatique : la clé, telle que rangée au coffre (comme l'export manuel). Ne lève jamais.
    await sealWalletSecret(id, 'privateKey', stored, pin);
    // Le réseau actif doit appartenir à la famille de la clé, sinon le compte
    // n'aurait pas d'adresse à montrer.
    const chain =
      getAdapter(get().activeChain).config.family === chosen ? get().activeChain : firstChainOfFamily(chosen);
    set({
      wallets,
      activeWalletId: id,
      accounts,
      activeAccountIndex: 0,
      activeChain: chain,
      account: toAccount(accounts, 0, chain),
    });
    // Liste blanche active : ce portefeuille ne sera « à toi » (destinataire libre) qu'après 24 h.
    void (await import('./whitelistStore')).whitelistActions.noteNewWallet(id).catch(() => {});
    rememberActive(id, 0);
    kvSet(K_ACTIVE_CHAIN, chain).catch(() => {});
    await dropSupersededWatch(accounts, id);
  },

  exportAllWallets: async (unlock) => (await exportWalletsWithIds(unlock)).map((e) => e.wallet),

  importWallets: async (list, pin) => {
    assertNotDecoy(); // session leurre : jamais d'écriture sur les vrais portefeuilles
    assertValidPin(pin);
    /*
     * DOUBLON IGNORÉ, comparé par le secret. Restaurer par-dessus une
     * installation existante créerait sinon deux portefeuilles identiques, que
     * l'utilisateur ne saurait pas distinguer. Les coffres existants sont
     * déchiffrés UNE fois (scrypt, lent) — et non une fois par entrée importée.
     */
    // Empreintes seulement : les secrets eux-mêmes ne restent pas réunis en mémoire le temps de l'import.
    const fingerprint = (secret: string) => bytesToHex(sha256(utf8ToBytes(secret)));
    const known = new Set<string>();
    if (get().wallets.length) {
      /*
       * Code vérifié D'ABORD (et compté) : faux, il échouait en silence sur
       * chaque coffre avant d'être refusé. Cette preuve déchiffre le coffre du
       * portefeuille d'authentification : son secret sert aussi au dédoublonnage
       * (il était déchiffré une seconde fois dans la boucle ci-dessous).
       */
      const authId = await authWalletFor({ pin });
      known.add(fingerprint(await revealMnemonic(authId, { pin })));
      for (const existing of get().wallets) {
        if (existing.id === authId) continue;
        const vault = await loadVault(existing.id);
        if (!vault) continue;
        try {
          known.add(fingerprint(await decryptSecret(vault, pin)));
        } catch {
          // Coffre illisible avec ce PIN : on ne peut rien conclure, on continue.
        }
      }
    }
    let added = 0;
    const skipped: ImportReport['skipped'] = [];
    // Code prouvé (ou premier portefeuille : c'est lui qui le fixe) : les imports qui suivent ne le reprouvent pas.
    provenPin = pin;
    try {
      // Un seul déchiffrement de la clé de sauvegarde pour tous les sceaux de l'import.
      await withSealBatch(async () => {
        for (const w of list) {
          const fp = fingerprint(w.secret);
          if (known.has(fp)) {
            skipped.push({ label: w.label, reason: 'duplicate' });
            continue;
          }
          known.add(fp); // deux fois le même dans la sauvegarde : un seul portefeuille
          /*
           * Un portefeuille qui ne rentre pas (famille pas encore prise en
           * charge, secret illisible) est COMPTÉ et l'import continue : il
           * arrêtait tout, et ceux d'après n'étaient jamais restaurés. Un code
           * faux, lui, arrête tout (rien ne rentrerait).
           */
          try {
            if (w.type === 'privateKey') {
              await get().importPrivateKey(w.secret, pin, w.label, w.keyFamily ?? 'evm');
            } else {
              await get().importWallet(w.secret, pin, w.label, { discover: false });
              // La phrase est EN MAIN : la relire dans le coffre qu'on vient d'écrire coûtait un scrypt de plus.
              if (w.accounts?.length) await restoreAccountsFrom(get().activeWalletId, canonicalMnemonic(w.secret), w.accounts);
            }
            added += 1;
          } catch (e) {
            // Code faux, trop d'essais, panne de stockage : tout s'arrête (rien d'autre ne rentrerait).
            if (!isWalletError(e) || e.code === 'WRONG_PIN' || e.code === 'INVALID_PIN' || e.code === 'LOCKED_OUT') throw e;
            skipped.push({ label: w.label, reason: e.code === 'NOT_SUPPORTED' ? 'unsupported' : 'invalid' });
          }
        }
      });
    } finally {
      provenPin = null;
    }
    return { added, skipped };
  },

  restoreAccounts: async (walletId, list, pin) => {
    assertNotDecoy(); // session leurre : jamais d'écriture sur les vrais portefeuilles
    // Une clé privée ou une phrase TON n'ont qu'un compte : rien à recréer.
    if (!isBip39Wallet(get().wallets, walletId) || !list.length) return;
    await restoreAccountsFrom(walletId, await revealMnemonic(walletId, { pin }), list);
  },

  discoverAccounts: async (walletId, unlock, opts = {}) => {
    if (!isBip39Wallet(get().wallets, walletId)) return { added: [], uncertain: [] };
    // Fonction interne : la phrase ne vit que dans SON cadre, terminé avant la recherche réseau.
    const p = await (async () => {
      const mnemonic = await revealMnemonic(walletId, unlock); // code faux / biométrie refusée : levé ICI
      opts.onUnlocked?.(); // identité prouvée : la fenêtre de confirmation peut se fermer
      return prepareDiscovery(walletId, mnemonic);
    })();
    return p ? searchPrepared(p, opts.onProgress) : { added: [], uncertain: [], aborted: true };
  },

  addWatchWallet: async (address, label) => {
    assertNotDecoy(); // session leurre : jamais d'écriture sur les vrais portefeuilles
    if (!get().hasWallet || !get().isUnlocked) throw new WalletError('LOCKED_OUT', 'App verrouillée');
    const parsed = parseWatchAddress(address);
    if (!parsed.ok) throw new WalletError('INVALID_WATCH_ADDRESS', `watch.${parsed.error}`);
    /*
     * DÉJÀ PRÉSENTE (dans un portefeuille à clé ou suivie) : un doublon
     * afficherait deux fois les mêmes fonds — et laisserait croire qu'une
     * adresse qu'on contrôle n'est « que » suivie.
     */
    if (lookupAddress(await addressIndexOf(get().wallets), parsed.address)) {
      throw new WalletError('WALLET_ALREADY_EXISTS', 'Adresse déjà présente dans un portefeuille');
    }
    const id = newWalletId();
    const account = storedAccountForAddress(parsed.family, parsed.address);
    await saveAccounts(id, [account]); // aucun coffre : rien de secret à ranger
    const wallets: WalletMeta[] = [...get().wallets, { id, label: label?.trim() || '', type: 'watch', keyFamily: parsed.family, watchAddress: parsed.address, avatar: randomAvatarId() }];
    await saveWalletsListSafe(wallets);
    const chain = chainConfig(get().activeChain).family === parsed.family ? get().activeChain : firstChainOfFamily(parsed.family);
    set({ wallets, activeWalletId: id, accounts: [account], activeAccountIndex: 0, activeChain: chain, account: toAccount([account], 0, chain) });
    rememberActive(id, 0);
    kvSet(K_ACTIVE_CHAIN, chain).catch(() => {}); // sinon, au relancement, un réseau d'une autre famille (adresse vide)
  },

  setActiveWallet: async (id) => {
    // Le DERNIER choix gagne : un changement plus récent annule celui-ci pendant ses attentes.
    const seq = ++switchSeq;
    // Une écriture de comptes en cours (recherche, ajout) d'abord : sinon on chargerait la liste d'avant.
    await (accountLocks.get(id) ?? Promise.resolve()).catch(() => {});
    const accounts = (await loadAccounts(id)) ?? [];
    if (seq !== switchSeq) return;
    /*
     * Un portefeuille importé ne sert QU'UNE famille : si le réseau affiché n'en
     * fait pas partie, le compte n'aurait aucune adresse à montrer. On bascule
     * donc sur un réseau de la bonne famille — et non sur l'EVM par défaut, ce
     * qui aurait présenté une adresse vide pour une clé Bitcoin ou Solana.
     */
    const onlyFamily = walletFamily(get().wallets, id);
    const chain =
      onlyFamily && chainConfig(get().activeChain).family !== onlyFamily
        ? firstChainOfFamily(onlyFamily)
        : get().activeChain;
    set({ activeWalletId: id, accounts, activeAccountIndex: 0, activeChain: chain, account: toAccount(accounts, 0, chain) });
    kvSet(K_ACTIVE_CHAIN, chain).catch(() => {}); // sinon le réseau d'une autre famille reviendrait au relancement
    /*
     * Changer de portefeuille remet le compte à zéro : laisser l'ancien indice
     * ferait rouvrir l'app sur un compte qui n'existe peut-être pas ici.
     */
    rememberActive(id, 0);
  },

  renameWallet: async (id, label) => {
    const name = label.trim();
    if (!name) return;
    const wallets = get().wallets.map((w) => (w.id === id ? { ...w, label: name } : w));
    await saveWalletsListSafe(wallets);
    set({ wallets });
    await noteBackupChange('wallet-renamed'); // le nom part dans la sauvegarde
  },

  setWalletAvatar: async (id, avatar) => {
    const wallets = get().wallets.map((w) => (w.id === id ? { ...w, avatar } : w));
    await saveWalletsListSafe(wallets);
    set({ wallets });
  },

  removeWallet: async (id, unlock) => {
    assertNotDecoy(); // session leurre : jamais d'écriture sur les vrais portefeuilles
    /*
     * Irréversible : il ne suffit PAS d'une boîte de dialogue. Une confirmation
     * restée ouverte au verrouillage automatique, ou un téléphone déverrouillé
     * laissé deux secondes, suffisait à effacer un portefeuille.
     */
    if (!get().isUnlocked) throw new WalletError('LOCKED_OUT', 'App verrouillée');
    await proveIdentity(unlock);
    const wallets = get().wallets.filter((w) => w.id !== id);
    if (wallets.length === 0) throw new Error('Impossible de supprimer le dernier portefeuille.');
    // Le code de l'app vit dans les coffres : il en faut au moins un (les lectures seules n'en ont pas).
    if (!wallets.some((w) => w.type !== 'watch')) throw new WalletError('LAST_KEY_WALLET', 'Il faut garder au moins un portefeuille avec clé.');
    // Ses connexions partent avec lui (sessions WalletConnect sur ses adresses, TON Connect liées à lui).
    const gone = ((get().activeWalletId === id ? get().accounts : await loadAccounts(id)) ?? []).flatMap((a) => [a.evmAddress, a.solAddress, a.btcAddress].filter((x): x is string => !!x));
    await Promise.race([
      import('./sessionReset').then((m) => m.disconnectWallet(id, gone)).catch(() => {}),
      new Promise((r) => setTimeout(r, 10_000)),
    ]);
    await wipeWallet(id);
    await saveWalletsListSafe(wallets);
    // Son secret scellé part avec lui : la prochaine sauvegarde automatique ne le contiendra plus.
    await dropSealedSecret(id);
    if (get().activeWalletId === id) {
      // Le suivant peut ne servir qu'une famille (clé importée, adresse suivie) : réseau ajusté.
      // Un seul `set` : jamais un état où l'actif est le portefeuille supprimé.
      const nextId = wallets[0].id;
      const accounts = (await loadAccounts(nextId).catch(() => null)) ?? [];
      const fam = walletFamily(wallets, nextId);
      const chain = fam && chainConfig(get().activeChain).family !== fam ? firstChainOfFamily(fam) : get().activeChain;
      set({ wallets, activeWalletId: nextId, accounts, activeAccountIndex: 0, activeChain: chain, account: toAccount(accounts, 0, chain) });
      rememberActive(nextId, 0);
      kvSet(K_ACTIVE_CHAIN, chain).catch(() => {});
    } else {
      set({ wallets });
    }
  },

  // Le verrouillage NE coupe PAS les sessions WalletConnect : signer exige de
  // toute façon le PIN/biométrie, donc garder la session est sûr — et éviter de
  // la couper évite un désync (le web resterait « connecté » sur une session
  // morte et les requêtes partiraient dans le vide).
  // Un brouillon de phrase n'a rien à faire dans un coffre verrouillé : un portefeuille existe déjà,
  // le flux qui l'utilisait (vérification, ajout) recommencera après le code.
  lock: () => {
    if (isDecoySession()) {
      // Fin de la session leurre : l'app REDÉMARRE (rien du leurre ne reste en mémoire). Repli : état réel rechargé.
      set({ isUnlocked: false, draftMnemonic: null, wallets: [], accounts: [], account: null, activeWalletId: '' });
      void import('./decoyCurtain').then((m) =>
        m.liftCurtain(() => {
          setDecoySession(false);
          void get().bootstrap();
        }),
      );
      return;
    }
    set(get().hasWallet ? { isUnlocked: false, draftMnemonic: null } : { isUnlocked: false });
  },

  signAndSend: async (to, amount, unlock, gas) => {
    const { account, activeChain } = get();
    if (!account) throw new Error('Aucun compte');
    const adapter = getAdapterV2(activeChain);

    /*
     * UN SEUL chemin pour les trois chaînes. Il y en avait trois, choisis par
     * `instanceof`, parce que l'interface v1 ne savait exprimer que l'EVM :
     * Bitcoin et Solana passaient par des méthodes maison. Chaque chaîne
     * ajoutée rallongeait ce branchement, et celle qu'on oubliait quelque part
     * ne cassait rien — elle disparaissait simplement d'un écran.
     */
    const request: SendRequest = {
      to,
      amount: parseAmount(amount, adapter.config.nativeDecimals).raw,
      speed: gas?.speed,
      references: gas?.references,
      memo: gas?.memo,
      expiresAt: gas?.expiresAt,
    };
    return get().sendDraft(adapter, account.address, request, unlock);
  },

  /**
   * Prépare, signe, diffuse. Le signataire est dérivé ICI et effacé aussitôt.
   *
   * La seed ne sort pas de ce module : elle est lue, dérivée, puis remise à
   * zéro. L'adapter ne reçoit que le matériel de signature de SA chaîne, donc
   * rien qui permette de remonter au portefeuille entier.
   */
  sendDraft: async (adapter, from, request, unlock) => {
    const { activeWalletId, wallets, account } = get();
    if (!account) throw new Error('Aucun compte');

    // LISTE BLANCHE : dernier verrou avant toute signature d'envoi, quel que soit l'écran.
    await (await import('./whitelistStore')).assertRecipientAllowed(request.to);
    const draft = await adapter.prepareSend(from, request);
    // Dernier verrou, quel que soit l'écran : un dépôt sans le commentaire exigé est perdu.
    if (draft.warnings.some((w) => w.code === 'MEMO_REQUIRED')) {
      throw new WalletError('MEMO_REQUIRED', 'La destination exige un commentaire');
    }
    const signer = await get().deriveSigner(adapter, unlock);
    const signed = await withSigner(signer, (s) => adapter.signSend(draft, s));
    const outcome = await adapter.broadcastSend(signed);

    /*
     * Contexte de remplacement, quand la chaîne en produit un. Bitcoin en a
     * besoin : les UTXO dépensés disparaissent de l'ensemble disponible, donc
     * sans les conserver ici aucune accélération n'est constructible ensuite.
     */
    if (adapter.config.family === 'bitcoin' && outcome.opaque) {
      usePendingBtc.getState().remember(from, outcome.txid, outcome.opaque as BitcoinPendingContext);
    }
    void activeWalletId;
    void wallets;
    return outcome.txid;
  },

  deriveSigner: async (adapter, unlock) => {
    const { account, activeWalletId, wallets } = get();
    if (!account) throw new Error('Aucun compte');
    const family = adapter.config.family;

    /*
     * Portefeuille importé par CLÉ PRIVÉE : pas de seed, donc pas de
     * dérivation possible — et une clé secp256k1 EVM ne donne ni adresse
     * Bitcoin ni compte Solana. Le refus est explicite plutôt que silencieux.
     */
    const pkFamily = privateKeyFamily(wallets, activeWalletId);
    if (pkFamily) {
      /*
       * Une clé importée sert SA famille et rien d'autre. Le refus nomme les deux
       * familles : « Solana non disponible » sans dire ce que le portefeuille sait
       * faire n'apprend rien à celui qui vient d'importer un WIF.
       */
      if (family !== pkFamily) {
        throw new WalletError('NOT_SUPPORTED', `import.WRONG_FAMILY:${pkFamily}:${family}`);
      }
      if (pkFamily === 'evm') {
        return signerFromEvmPrivateKey(
          await revealEvmSigningKey(wallets, activeWalletId, account.index, unlock),
        );
      }
      /*
       * Clé BRUTE, sans dérivation. Appliquer BIP-84 ou SLIP-0010 à un secret qui
       * EST déjà la clé produirait une autre clé, donc une autre adresse que celle
       * affichée à l'import.
       */
      const raw = (await revealMnemonic(activeWalletId, unlock)).replace(/^0x/i, '');
      const secret = hexToBytes(raw);
      try {
        return signerFromRawKey(pkFamily, secret);
      } finally {
        secret.fill(0);
      }
    }

    /*
     * TON : depuis la PHRASE, et non depuis la graine BIP-39 — la dérivation
     * dépend de la sorte de phrase (règle de Tonkeeper, `resolveTonKey`). Une
     * phrase TON ne sert que TON ; une phrase BIP-39 sert TON sur son compte 0,
     * le seul que Tonkeeper montre pour elle.
     */
    const onlyFamily = walletFamily(wallets, activeWalletId);
    if (onlyFamily === 'ton' && family !== 'ton') {
      throw new WalletError('NOT_SUPPORTED', `import.WRONG_FAMILY:ton:${family}`);
    }
    if (family === 'ton') {
      if (account.index !== 0) throw new WalletError('NOT_SUPPORTED', 'import.TON_FIRST_ACCOUNT');
      const key = await resolveTonKeyAsync(await revealMnemonic(activeWalletId, unlock));
      /*
       * La clé dérivée doit être celle dont on affiche l'adresse. Si elles
       * divergeaient, on signerait pour un autre compte que celui montré.
       */
      const shown = get().accounts.find((a) => a.index === 0)?.tonPublicKey;
      if (!shown || shown !== bytesToHex(key.publicKey)) {
        key.seed.fill(0);
        throw new Error('TON public key mismatch');
      }
      return { curve: 'ed25519', secretKey: key.seed, publicKey: key.publicKey };
    }

    const seed = await mnemonicToSeed(await revealMnemonic(activeWalletId, unlock));
    try {
      return signerFromSeed(family, seed, account.index);
    } finally {
      // La seed est remise à zéro dès la dérivation faite : elle n'a aucune
      // raison de survivre à l'appel qui l'a demandée.
      seed.fill(0);
    }
  },

  bumpBitcoin: async (txid, unlock, speed) => {
    const { account, activeChain } = get();
    if (!account) throw new Error('Aucun compte');
    const adapter = getAdapterV2(activeChain);
    if (!adapter.capabilities.accelerate || !adapter.prepareAcceleration) {
      throw new WalletError('NOT_SUPPORTED', 'Cette chaîne ne permet pas d’accélérer une transaction.');
    }

    const pending = usePendingBtc.getState().txs.find((t) => t.txid === txid);
    if (!pending) throw new WalletError('BUMP_NOT_FOUND', 'Transaction introuvable ou trop ancienne pour être accélérée.');
    if (pending.from !== account.address) throw new Error('Cette transaction vient d’un autre compte.');

    const context: BitcoinPendingContext = {
      dest: pending.to,
      target: BigInt(pending.target),
      feeRate: pending.feeRate,
      inputs: pending.inputs,
      fee: BigInt(pending.fee),
    };

    const draft = await adapter.prepareAcceleration(account.address, { txid, opaque: context }, speed);
    const signer = await get().deriveSigner(adapter, unlock);
    const signed = await withSigner(signer, (s) => adapter.signSend(draft, s));
    const outcome = await adapter.broadcastSend(signed);

    // `remember` évince l'originale : elle partage les mêmes entrées, donc elle
    // n'est plus accélérable — proposer de le faire mènerait à un rejet.
    if (outcome.opaque) {
      usePendingBtc.getState().remember(account.address, outcome.txid, outcome.opaque as BitcoinPendingContext);
    }
    return outcome.txid;
  },

  executeSwap: async (quote, unlock, onStatus, chainId) => {
    const { account, activeWalletId, wallets } = get();
    const activeChain = chainId ?? get().activeChain;
    if (!account) throw new Error('Aucun compte');
    const adapter = getAdapter(activeChain);

    /*
     * Dernier contrôle, au moment de signer, sur le devis lui-même (voir
     * `src/domain/swap/guard.ts`) : réseau actif, contrat et autorisation LI.FI
     * officiels, et arrivée sur UNE DE NOS adresses — l'échange est toujours
     * vers soi. Refusé avant que la clé soit dérivée.
     */
    const own = get().accounts.find((a) => a.index === get().activeAccountIndex);
    const tonAddress = adapter.config.family === 'ton' ? addressForChain(own, adapter.config) : '';
    const receivers = [own?.evmAddress, own?.solAddress, tonAddress].filter((x): x is string => !!x);
    const fromAddress = quote.tx.type === 'evm' ? own?.evmAddress ?? '' : quote.tx.type === 'ton' ? tonAddress : own?.solAddress ?? '';
    const passes = receivers.some((toAddress) =>
      checkSwapQuote(quote, { fromEvmChainId: adapter.config.evmChainId, fromToken: quote.fromToken.address, fromAmount: quote.fromAmount, fromAddress, toAddress }).ok,
    );
    if (!passes) throw new WalletError('NOT_SUPPORTED', 'Devis d’échange refusé : il ne correspond pas à ce qui a été demandé');

    if (quote.tx.type === 'evm' && adapter instanceof EvmChainAdapter) {
      const signerKey = await revealEvmSigningKey(wallets, activeWalletId, account.index, unlock);

      const fromAddr = quote.fromToken.address.toLowerCase();
      if (fromAddr !== NATIVE_TOKEN.toLowerCase() && quote.approvalAddress) {
        const allowance = await adapter.getAllowance(quote.fromToken.address, account.address, quote.approvalAddress);
        if (allowance < quote.fromAmount) {
          onStatus?.('approving');

          /*
           * REMISE À ZÉRO D'ABORD, quand une autorisation non nulle existe déjà.
           *
           * USDT sur Ethereum — et quelques autres jetons antérieurs à la
           * finalisation d'ERC-20 — font échouer `approve(spender, montant)`
           * tant que l'autorisation courante n'est pas nulle. Quelqu'un ayant
           * déjà autorisé 100 USDT et voulant en échanger 200 voyait donc son
           * échange échouer sur un revert que rien n'expliquait.
           *
           * Le surcoût d'une transaction ne concerne QUE ce cas — autorisation
           * non nulle et insuffisante —, c'est-à-dire exactement celui qui
           * échouait. Les autres ne paient rien de plus.
           */
          if (allowance > 0n) {
            const resetHash = await adapter.sendContractTx(
              {
                to: quote.fromToken.address,
                data: adapter.buildApproveData(quote.approvalAddress, 0n),
                chainId: Number(quote.tx.chainId),
              },
              account.address,
              signerKey,
            );
            await adapter.waitForTx(resetHash);
          }

          const approveData = adapter.buildApproveData(quote.approvalAddress, quote.fromAmount);
          const approveHash = await adapter.sendContractTx(
            { to: quote.fromToken.address, data: approveData, chainId: Number(quote.tx.chainId) },
            account.address,
            signerKey,
          );
          onStatus?.('approvalWait');
          await adapter.waitForTx(approveHash);
          // Allowance VISIBLE sur le RPC avant la tx principale (nœuds publics en retard).
          const seen = await adapter.waitForAllowance(quote.fromToken.address, account.address, quote.approvalAddress, quote.fromAmount);
          if (!seen) throw new Error("L'autorisation est confirmée mais pas encore visible sur le réseau. Réessaie dans quelques secondes.");
        }
      }

      onStatus?.('swapping');
      const tx = { ...quote.tx, chainId: Number(quote.tx.chainId) };
      const hash = await adapter.sendContractTx(tx, account.address, signerKey);
      onStatus?.('confirming');
      await adapter.waitForTx(hash);
      return hash;
    } else if (quote.tx.type === 'ton' && adapter.config.family === 'ton') {
      /*
       * STON.fi (src/domain/swap/stonfi.ts). Messages construits par l'app et
       * relus (tout revient à nous) ; ici, le portefeuille pTON du routeur est
       * relu SUR LA CHAÎNE, puis la transaction est émulée : un échec prévu
       * n'est jamais signé.
       */
      const v2 = getAdapterV2(activeChain) as TonAdapterV2;
      const swapTx = quote.tx;
      await verifyTonSwap(swapTx, (owner, master) => v2.jettonWalletOf(owner, master));
      onStatus?.('swapping');
      const draft = await v2.prepareDappTransfer(tonAddress, {
        messages: swapTx.messages.map((m) => ({
          to: TonCoreAddress.parse(m.to).toString({ bounceable: true }),
          amount: m.amount,
          bounce: true,
          payload: TonCell.fromBase64(m.payload),
        })),
        validUntil: Math.floor(Date.now() / 1000) + 300,
      });
      /*
       * SOLDE AVANT ÉMULATION. Un échange STON.fi joint ~0,3 TON de gas au
       * message : sans ce contrôle, un solde trop juste ne donnait qu'« action
       * non disponible », sans dire qu'il manquait du TON ni combien.
       */
      const needed = tonNeededForMessages(swapTx.messages);
      if (draft.balance < needed) {
        throw new WalletError('INSUFFICIENT_GAS', 'TON insuffisant pour le gas STON.fi', {
          need: formatInputAmount(needed, 9),
          have: formatInputAmount(draft.balance, 9),
          gas: formatInputAmount(STONFI_TON_RESERVE, 9),
        });
      }
      if (draft.emulation?.failed) throw new WalletError('SWAP_SIMULATION_FAILED', 'La simulation indique que cet échange échouerait');
      const signer = await get().deriveSigner(v2, unlock);
      const signed = await withSigner(signer, (s) => v2.signDappTransfer(draft, s));
      await v2.broadcastDapp(signed);
      onStatus?.('confirming');
      return signed.txid;
    } else if (quote.tx.type === 'solana' && adapter.config.family === 'solana') {
      onStatus?.('swapping');
      // Blockhash rafraîchi à la signature (un devis peut dater de >60 s), puis
      // simulation OBLIGATOIRE → envoi → attente de confirmation : on ne dit
      // « swap exécuté » que si Solana a confirmé.
      const signedTxStr = await get().signSolanaTransaction(unlock, quote.tx.data, true, { appFlow: true }); // échange construit par l'app
      // Soldes contrôlés sur la simulation : jamais plus de sortie que le montant demandé (src/domain/swap/solanaGuard.ts).
      const fromAddr = quote.fromToken.address;
      const nativeIn = fromAddr === NATIVE_TOKEN || fromAddr === '11111111111111111111111111111111';
      const owner = get().accounts.find((a) => a.index === get().activeAccountIndex)?.solAddress;
      return submitSolanaSigned(signedTxStr, (st) => onStatus?.(st === 'sending' ? 'swapping' : 'confirming'), {
        chainId: activeChain,
        ...(owner ? { expect: { owner, fromMint: nativeIn ? null : fromAddr, fromAmount: quote.fromAmount } } : {}),
      });
    } else {
      throw new Error(`Swap impossible: type de transaction (${(quote.tx as { type?: string }).type}) incompatible avec le réseau actif`);
    }
  },


  signSolanaTransaction: async (unlock, txStr, refreshBlockhash = false, opts) => {
    if (!opts?.appFlow) await (await import('./whitelistStore')).assertDappAllowed(); // fermé par défaut (dApps)
    const { account } = get();
    if (!account) throw new Error('Aucun compte');
    /*
     * Dérivation par le chemin unique, donc clé EFFACÉE après usage. Elle était
     * tirée à la main ici et restait vivante jusqu'au ramasse-miettes — sur un
     * chemin appelé par n'importe quelle dApp connectée.
     */
    // Même décodeur que la fenêtre qui a DÉCRIT la transaction : on signe ce qui a été montré.
    // Décodée AVANT la dérivation : une entrée malformée ne fait jamais sortir la clé.
    const decoded = solanaTxDecode(txStr);
    if (!decoded) throw new WalletError('NOT_SUPPORTED', 'Transaction Solana illisible');
    const bytes = decoded.bytes;
    const isBase64 = decoded.encoding === 'base64';

    let tx: VersionedTransaction;
    try {
      tx = VersionedTransaction.deserialize(bytes);
    } catch {
      throw new WalletError('NOT_SUPPORTED', 'Transaction Solana illisible');
    }

    const signer = await get().deriveSigner(getAdapterV2('solana'), unlock);
    assertCurve(signer, 'ed25519');

    if (refreshBlockhash) {
      try {
        const adapter = getAdapter('solana') as SolanaChainAdapter;
        const res = await (adapter as any).rpc('getLatestBlockhash', [{ commitment: 'finalized' }]);
        if (res?.value?.blockhash) {
          tx.message.recentBlockhash = res.value.blockhash;
        }
      } catch (e) {
        console.warn('Failed to refresh blockhash', e);
      }
    }

    /*
     * `withSigner` efface la clé après la signature, y compris si `tx.sign`
     * lève — et c'est le chemin d'erreur qui compte, une dApp pouvant envoyer
     * une transaction malformée.
     */
    const serialized = await withSigner(signer, async (sk) => {
      assertCurve(sk, 'ed25519');
      tx.sign([Keypair.fromSeed(sk.secretKey)]);
      return tx.serialize();
    });
    return isBase64 ? base64.encode(serialized) : base58.encode(serialized);
  },

  signSolanaTransactions: async (unlock, txStrArray) => {
    await (await import('./whitelistStore')).assertDappAllowed(); // demandé par des dApps seulement : fermé sous liste blanche
    const res: string[] = [];
    for (const tx of txStrArray) {
      res.push(await get().signSolanaTransaction(unlock, tx));
    }
    return res;
  },

  signSolanaMessage: async (unlock, message, opts) => {
    if (!opts?.appFlow) await (await import('./whitelistStore')).assertDappAllowed(); // un message signé peut autoriser un transfert
    const { account } = get();
    if (!account) throw new Error('Aucun compte');
    // Même décodage que la fenêtre qui l'a MONTRÉ ; refusé avant toute dérivation de clé.
    const { solanaMessageBytes, looksLikeSolanaTransaction } = await import('./solanaMessage');
    const { bytes: msgBytes } = solanaMessageBytes(message);
    if (looksLikeSolanaTransaction(msgBytes)) {
      throw new WalletError('NOT_SUPPORTED', 'Ce « message » est une transaction Solana : signature refusée');
    }
    const signer = await get().deriveSigner(getAdapterV2('solana'), unlock);
    assertCurve(signer, 'ed25519');
    const signature = await withSigner(signer, async (sk) => {
      assertCurve(sk, 'ed25519');
      return ed25519.sign(msgBytes, sk.secretKey);
    });
    return { signature: base58.encode(signature) };
  },

  signBitcoinMessage: async (unlock, message, type = 'ecdsa') => {
    await (await import('./whitelistStore')).assertDappAllowed(); // un message signé peut autoriser un transfert
    const { account } = get();
    if (!account) throw new Error('Aucun compte');

    /*
     * Passe par l'adapter v2 et par `withSigner` : la clé est effacée après la
     * signature, succès ou échec. Elle restait auparavant vivante jusqu'au
     * ramasse-miettes, alors qu'elle n'avait plus aucune raison d'exister.
     *
     * Spec WalletConnect Bitcoin : `message` est du TEXTE (UTF-8). Aucune
     * heuristique hex/base64 — « test » est un message, pas un encodage.
     */
    const adapter = getAdapterV2('bitcoin');
    if (!adapter.signMessage) throw new Error('Signature de message indisponible sur Bitcoin');
    const signer = await get().deriveSigner(adapter, unlock);
    return withSigner(signer, (sk) => adapter.signMessage!(message, sk, type === 'ecdsa' ? 'bip137' : 'bip322'));
  },

  signBitcoinPsbt: async (unlock, psbtBase64, options) => {
    await (await import('./whitelistStore')).assertDappAllowed(); // demandé par des dApps seulement : fermé sous liste blanche
    const { account } = get();
    if (!account) throw new Error('Aucun compte');
    // PSBT lu AVANT la dérivation : une entrée malformée ne fait jamais sortir la clé.
    const btc = await import('@scure/btc-signer');
    let tx: InstanceType<typeof btc.Transaction>;
    try {
      const psbtBytes = psbtBase64.toLowerCase().startsWith('70736274') ? hex.decode(psbtBase64) : base64.decode(psbtBase64);
      tx = btc.Transaction.fromPSBT(psbtBytes);
    } catch {
      throw new WalletError('NOT_SUPPORTED', 'PSBT illisible');
    }
    const signer = await get().deriveSigner(getAdapterV2('bitcoin'), unlock);
    assertCurve(signer, 'secp256k1');

    // Clé effacée après la signature, y compris si le PSBT est malformé — et
    // il vient d'une dApp, donc il peut l'être.
    await withSigner(signer, async (sk) => {
      assertCurve(sk, 'secp256k1');
      if (options?.signInputs && options.signInputs.length > 0) {
        for (const idx of options.signInputs) {
          tx.signIdx(sk.privateKey, idx);
        }
      } else {
        tx.sign(sk.privateKey);
      }
    });

    if (options?.finalize) {
      tx.finalize();
    }

    const finalBytes = tx.toPSBT();
    const isHex = psbtBase64.toLowerCase().startsWith('70736274');
    return isHex ? hex.encode(finalBytes) : base64.encode(finalBytes);
  },

  signMessage: async (unlock, message, opts) => {
    if (!opts?.appFlow) await (await import('./whitelistStore')).assertDappAllowed(); // un message signé peut autoriser un transfert
    const { account, activeWalletId, wallets } = get();
    if (!account) throw new Error('Aucun compte');
    const pk = await revealEvmSigningKey(wallets, activeWalletId, account.index, unlock);
    const data = isHexString(message) ? getBytes(message) : message;
    return new Wallet(pk).signMessage(data);
  },

  signTypedData: async (unlock, typedData, expectedChainId) => {
    await (await import('./whitelistStore')).assertDappAllowed(); // demandé par des dApps seulement : fermé sous liste blanche
    const { account, activeWalletId, wallets } = get();
    if (!account) throw new Error('Aucun compte');
    /*
     * Une signature EIP-712 porte son réseau dans `domain.chainId`. Signée
     * pour un autre réseau que celui de la demande (un « Permit » mainnet
     * demandé depuis une page de test), elle est rejouable là-bas. Refusée,
     * comme le fait MetaMask — avant de dériver la clé.
     */
    const domainChain = (typedData.domain as { chainId?: unknown } | null)?.chainId;
    if (expectedChainId !== undefined && domainChain !== undefined && domainChain !== null) {
      let n: number;
      try {
        n = Number(typeof domainChain === 'string' && /^0x/i.test(domainChain) ? BigInt(domainChain) : domainChain);
      } catch {
        n = NaN;
      }
      if (n !== expectedChainId) {
        throw new WalletError('NOT_SUPPORTED', `Signature pour le réseau ${String(domainChain)} demandée sur le réseau ${expectedChainId} : refusée`);
      }
    }
    const pk = await revealEvmSigningKey(wallets, activeWalletId, account.index, unlock);
    const { EIP712Domain: _drop, ...types } = (typedData.types ?? {}) as Record<string, unknown>;
    return new Wallet(pk).signTypedData(
      typedData.domain as never,
      types as never,
      typedData.message as never,
    );
  },

  sendRawTxOn: async (unlock, chainId, req, opts) => {
    if (!opts?.appFlow) await (await import('./whitelistStore')).assertDappAllowed(); // fermé par défaut
    const { account, accounts, activeAccountIndex, activeWalletId, wallets } = get();
    if (!account) throw new Error('Aucun compte');
    const adapter = getAdapter(chainId);
    if (!(adapter instanceof EvmChainAdapter)) throw new WalletError('NOT_SUPPORTED', 'Chaîne non supportée');
    // `from` = adresse EVM du compte actif (identique sur toutes les chaînes EVM),
    // même si la chaîne ACTIVE est Solana/Bitcoin (ex. Earn sur Avalanche depuis Solana).
    const stored = accounts.find((a) => a.index === activeAccountIndex);
    const from = stored?.evmAddress ?? account.address;
    const pk = await revealEvmSigningKey(wallets, activeWalletId, account.index, unlock);
    return adapter.sendContractTx(req, from, pk);
  },

  revokeApprovals: async (unlock, chainId, items, opts = {}) => {
    // Un lot à la fois (même après avoir quitté l'écran) : deux lots liraient le même nonce.
    if (useRevokeState.getState().progress) throw new Error('Une révocation est déjà en cours');
    const { account, accounts, activeAccountIndex, activeWalletId, wallets } = get();
    if (!account) throw new Error('Aucun compte');
    const adapter = getAdapter(chainId);
    if (!(adapter instanceof EvmChainAdapter) || !adapter.config.evmChainId) throw new WalletError('NOT_SUPPORTED', 'Chaîne non supportée');
    // Adresse EVM du compte (jamais celle du réseau affiché, qui peut être Solana ou Bitcoin).
    const from = accounts.find((a) => a.index === activeAccountIndex)?.evmAddress;
    if (!from) throw new WalletError('NOT_SUPPORTED', 'Ce compte n’a pas d’adresse EVM');
    // UNE confirmation : la clé est lue une fois, pour tout le lot (et oubliée ensuite).
    const pk = await revealEvmSigningKey(wallets, activeWalletId, account.index, unlock);
    if (opts.shouldContinue && !opts.shouldContinue()) return items.map(() => ({ status: 'notSent' as const }));
    if (useRevokeState.getState().progress) throw new Error('Une révocation est déjà en cours');
    useRevokeState.setState({ progress: { done: 0, total: items.length } });
    opts.onUnlocked?.();
    try {
    // Pas un sou de natif : inutile de simuler N fois, le message est clair tout de suite.
    if ((await adapter.getBalance(from)).raw === 0n) {
      throw new WalletError('INSUFFICIENT_FUNDS', `Solde en ${adapter.config.nativeSymbol} insuffisant pour payer les frais réseau.`);
    }
    const first = await adapter.getNonce(from); // « pending » : compte les transactions déjà en attente
    const chainIdNum = adapter.config.evmChainId;
    return await runRevokeBatch(
      items,
      first,
      {
        // Déjà à 0 — ou révocation envoyée il y a peu, pas encore minée (le réseau lit encore l'ancienne valeur).
        check: async (it) =>
          (await isRevokeInFlight(chainId, from, it.token, it.spender, async (h) => (await adapter.getReceiptInfo(h)) !== null)) ||
          (await adapter.getAllowanceStrict(it.token, from, it.spender)) === 0n
            ? 'revoked'
            : 'active',
        send: async (it, suggested) => {
          // Une autre transaction (WalletConnect, envoi) a pu partir pendant le lot : le plus grand gagne.
          const nonce = Math.max(suggested, await adapter.getNonce(from).catch(() => suggested));
          try {
            const hash = await adapter.sendContractTx({ to: it.token, data: revokeCalldata(it.spender), value: 0n, chainId: chainIdNum, nonce }, from, pk);
            markRevokeSent(chainId, from, it.token, it.spender, hash);
            return { hash, nonce };
          } catch (e) {
            // Diffusion interrompue : peut-être partie — retenue, pour ne pas la repayer à l'aveugle.
            if ((e as { afterSign?: boolean })?.afterSign) markRevokeSent(chainId, from, it.token, it.spender, null);
            throw e;
          }
        },
        shouldContinue: opts.shouldContinue,
      },
      (done, total) => {
        useRevokeState.setState({ progress: { done, total } });
        opts.onProgress?.(done, total);
      },
    );
    } finally {
      useRevokeState.setState({ progress: null });
    }
  },

  sendToken: async (to, amount, token, unlock, gas) => {
    const { account, activeChain } = get();
    if (!account) throw new Error('Aucun compte');
    const adapter = getAdapterV2(activeChain);
    if (!adapter.capabilities.tokenSend) {
      throw new WalletError('NOT_SUPPORTED', 'Envoi de jeton non supporté sur ce réseau');
    }
    return get().sendDraft(
      adapter,
      account.address,
      {
        to,
        amount: parseAmount(amount, token.decimals).raw, // lève si montant invalide
        token: { id: token.contract, symbol: 'TOKEN', decimals: token.decimals },
        speed: gas?.speed,
        references: gas?.references,
        memo: gas?.memo,
      },
      unlock,
    );
  },

  /**
   * Envoi d'un jeton SPL.
   *
   * Conservé pour ne pas casser ses appelants, mais c'est désormais LE MÊME
   * chemin que `sendToken` : un envoi de jeton est un envoi de jeton, et le
   * fait que l'un s'appelle contrat et l'autre mint est un détail que l'adapter
   * absorbe.
   */
  sendSolToken: async (to, amount, token, unlock, extras) => {
    const { account, activeChain } = get();
    if (!account) throw new Error('Aucun compte');
    const adapter = getAdapterV2(activeChain);
    if (!adapter.capabilities.tokenSend) {
      throw new WalletError('NOT_SUPPORTED', 'Envoi de jeton non supporté sur ce réseau');
    }
    return get().sendDraft(
      adapter,
      account.address,
      {
        to,
        amount: parseAmount(amount, token.decimals).raw,
        token: { id: token.mint, symbol: 'TOKEN', decimals: token.decimals },
        references: extras?.references,
        memo: extras?.memo,
      },
      unlock,
    );
  },

  sendJetton: async (to, amount, token, unlock, extras) => {
    const { account, activeChain } = get();
    if (!account) throw new Error('Aucun compte');
    const adapter = getAdapterV2(activeChain);
    if (adapter.config.family !== 'ton' || !adapter.capabilities.tokenSend) {
      throw new WalletError('NOT_SUPPORTED', 'Envoi de jeton non supporté sur ce réseau');
    }
    return get().sendDraft(
      adapter,
      account.address,
      { to, amount: parseAmount(amount, token.decimals).raw, token: { id: token.master, symbol: 'JETTON', decimals: token.decimals }, memo: extras?.memo, expiresAt: extras?.expiresAt },
      unlock,
    );
  },

  changePin: async (oldPin, newPin) => {
    assertNotDecoy(); // session leurre : ni export (il remplacerait la vraie sauvegarde), ni changement de code
    assertValidPin(newPin);
    // L'ancien PIN est vérifié par le chemin commun : compteur et blocage compris.
    await proveIdentity({ pin: oldPin });
    // Le nouveau code ne doit pas être le code de contrainte (il ouvrirait le vrai portefeuille, et le leurre deviendrait inaccessible).
    if (!isDecoySession()) {
      const meta = await loadDuressMeta();
      // Même longueur que le code de contrainte : sinon l'écran de déverrouillage (nombre de points) le trahirait, ou le refuserait.
      if (meta && newPin.length !== oldPin.length) throw new WalletError('INVALID_PIN', 'duress.LENGTH');
      const vault = meta ? await loadVault(meta.id) : null;
      if (vault && (await decryptSecret(vault, newPin).then(() => true, () => false))) throw new WalletError('INVALID_PIN', 'duress.SAME_AS_MAIN');
    }
    /*
     * TOUT OU RIEN. Tous les coffres sont d'abord re-chiffrés EN MÉMOIRE (le
     * scrypt, lent, se fait ici, avant toute écriture) ; puis les anciens vont au
     * journal, les nouveaux sont écrits, et le journal est effacé. Une erreur
     * d'écriture remet les anciens ; une app tuée entre-temps les retrouve au
     * lancement (`rollbackPinChange`). Jamais un mélange de deux PIN.
     */
    const before: { id: string; vault: EncryptedVault }[] = [];
    const after: { id: string; vault: EncryptedVault }[] = [];
    for (const w of get().wallets) {
      const vault = await loadVault(w.id);
      if (!vault) continue;
      const m = await decryptSecret(vault, oldPin); // lève WRONG_PIN si faux
      before.push({ id: w.id, vault });
      after.push({ id: w.id, vault: await encryptSecret(m, newPin) });
    }
    /*
     * BDK DE LA SAUVEGARDE AUTOMATIQUE : chiffrée par le PIN, elle suit le
     * changement DANS LE MÊME JOURNAL que les coffres. À part, une app tuée
     * entre les deux la laisserait sous l'ancien PIN : plus aucun nouveau
     * portefeuille ne serait scellé. Illisible avec l'ancien PIN : on ne la
     * touche pas (le scellement échouera, et l'invite à réactiver le dira).
     */
    const bdkVault = await loadVault(BACKUP_KEY_VAULT_ID).catch(() => null);
    if (bdkVault) {
      try {
        const k = await decryptSecret(bdkVault, oldPin);
        before.push({ id: BACKUP_KEY_VAULT_ID, vault: bdkVault });
        after.push({ id: BACKUP_KEY_VAULT_ID, vault: await encryptSecret(k, newPin) });
      } catch {
        recordTechnicalLog('WALLET', 'Backup key not re-encrypted on PIN change', { error: 'unreadable' });
      }
    }
    /*
     * PIN BIOMÉTRIQUE : il deviendrait faux. Effacé AVANT l'écriture des coffres,
     * dans le même flux : quoi qu'il arrive ensuite (échec, remise par le
     * journal, app tuée), aucune entrée biométrique ne survit avec un code qui
     * ne correspond à aucun coffre. Réécrit plus bas si c'est sans geste (iOS),
     * sinon au prochain déverrouillage par code (`healBiometric`).
     */
    const hadBioPin = await hasBiometricPin();
    await clearBiometricPin();
    await commitPinChange(before, after);
    /*
     * iOS écrit l'entrée protégée SANS invite : réécrite tout de suite, après le
     * journal effacé (tous les coffres sont alors sous le nouveau code). Android
     * exigerait un geste inattendu au milieu du changement de code : on attend
     * le prochain déverrouillage par code. Échec : même chose, sans bruit.
     */
    if (hadBioPin && biometricWriteIsSilent()) await writeBiometricPin(newPin, biometricPrompt()).catch(() => {});
  },

  revealPhrase: async (unlock) => {
    await (await import('./whitelistStore')).assertSecretsExportable(); // liste blanche en vigueur : pas d'export des secrets
    const { activeWalletId, wallets } = get();
    if (isPrivateKeyWallet(wallets, activeWalletId)) {
      throw new WalletError('NO_RECOVERY_PHRASE', 'Ce portefeuille a été importé par clé privée : il n’a pas de phrase de récupération.');
    }
    return revealMnemonic(activeWalletId, unlock);
  },

  exportPrivateKey: async (unlock) => {
    await (await import('./whitelistStore')).assertSecretsExportable();
    const { activeWalletId, wallets, account } = get();
    if (isWatchWallet(wallets, activeWalletId)) throw new WalletError('WATCH_ONLY', 'Portefeuille en lecture seule : aucune clé à exporter.');
    if (!account) throw new Error('Aucun compte');
    // Wallet clé privée : la clé stockée EST la clé privée. Wallet HD : dérivée du compte actif.
    const pkFamily = privateKeyFamily(wallets, activeWalletId);
    if (pkFamily) {
      const secret = await revealMnemonic(activeWalletId, unlock);
      /*
       * On rend le secret TEL QU'IL EST STOCKÉ pour une clé non EVM : le
       * normaliser en clé EVM y ajouterait un `0x` et laisserait croire à une clé
       * Ethereum, alors que c'est une clé Bitcoin ou Solana.
       */
      return pkFamily === 'evm' ? normalizeEvmPrivateKey(secret) : secret.replace(/^0x/i, '');
    }
    // Une phrase TON n'a pas de clé EVM : la dériver en BIP-39 inventerait un compte.
    if (!isBip39Wallet(wallets, activeWalletId)) throw new WalletError('NOT_SUPPORTED', 'import.WRONG_FAMILY:ton:evm');
    /*
     * LA CLÉ DU RÉSEAU AFFICHÉ, dans le format des autres wallets de cette
     * famille. On rendait toujours la clé EVM : sur Solana, l'utilisateur collait
     * dans Phantom une clé qui ouvrait un autre compte.
     */
    const family = chainConfig(get().activeChain).family;
    if (family === 'ton') throw new WalletError('NOT_SUPPORTED', 'Pas de clé privée TON exportable : utiliser la phrase');
    const seed = await mnemonicToSeed(await revealMnemonic(activeWalletId, unlock));
    // Graine et clé dérivée effacées une fois la chaîne d'export formée (comme `deriveSigner`).
    try {
      if (family === 'bitcoin') {
        const k = deriveBtcSigner(seed, account.index).privateKey;
        try { return formatExportedKey('bitcoin', k); } finally { k.fill(0); }
      }
      if (family === 'solana') {
        const s = deriveSolanaSigner(seed, account.index);
        try { return formatExportedKey('solana', s.secretKey, s.publicKey); } finally { s.secretKey.fill(0); }
      }
      return deriveEvmAccount(seed, account.index).privateKey;
    } finally {
      seed.fill(0);
    }
  },

  enableBiometric: async (pin) => {
    // Code de contrainte configuré : la biométrie le contournerait (elle ouvre toujours les vrais portefeuilles).
    if (!isDecoySession() && (await loadDuressMeta())) throw new WalletError('NOT_SUPPORTED', 'duress.BIOMETRIC', { reason: 'duressBiometric' });
    // PIN vérifié (et compté) AVANT d'être confié au trousseau : jamais un code faux sous biométrie.
    await proveIdentity({ pin });
    try {
      await writeBiometricPin(pin, biometricPrompt());
    } catch (e) {
      const detail = e instanceof Error ? e.message : String(e);
      console.warn('[KALYX-VAULT] biometric:enable-failed', { error: detail.slice(0, 200) });
      await clearBiometricPin().catch(() => {});
      /*
       * Seul Android demande le geste à l'écriture : là, une annulation est un
       * refus. iOS n'affiche rien en écrivant ; un échec y vient du système
       * (NSFaceIDUsageDescription absent du binaire, Face ID non configuré,
       * trousseau) et « Authentification annulée » mentait.
       */
      if (/cancel/i.test(detail)) throw new WalletError('BIOMETRIC_REFUSED', 'Biometric request refused');
      throw new WalletError('NOT_SUPPORTED', detail, { reason: 'biometricUnavailable' });
    }
    // Une seule entrée biométrique : les copies par portefeuille (ancien schéma) disparaissent.
    await purgePerWalletBiometric(get().wallets);
  },

  disableBiometric: async () => {
    // L'entrée unique ET toutes les anciennes copies par portefeuille : une copie
    // oubliée resterait lisible au geste alors que l'utilisateur a coupé la biométrie.
    await clearBiometricPin();
    await purgePerWalletBiometric(get().wallets);
  },

  healBiometric: async (pin) => {
    /*
     * MIGRATION et réparation, après un déverrouillage PAR CODE avec la
     * biométrie activée : c'est le seul moment où l'on a le PIN (un geste de
     * l'ancien schéma rend la phrase, pas le code). Entrée absente, invalidée
     * (empreinte ajoutée) ou effacée par un changement de code → réécrite ;
     * les copies par portefeuille sont alors supprimées.
     */
    if (isDecoySession()) return;
    if (await loadDuressMeta()) return; // biométrie interdite avec un code de contrainte
    if (await hasBiometricPin()) {
      await purgePerWalletBiometric(get().wallets);
      return;
    }
    await proveIdentity({ pin }); // jamais un code faux sous biométrie
    await writeBiometricPin(pin, biometricPrompt()); // Android : geste demandé ; refusé → anciennes copies gardées
    await purgePerWalletBiometric(get().wallets);
  },

  reset: async (unlock) => {
    if (isDecoySession()) {
      /*
       * Réinitialisation demandée DANS la session leurre : seul le leurre est
       * effacé (les vrais portefeuilles ne sont même pas listés ici, et l'id
       * « primary » d'un nouveau portefeuille écraserait le vrai coffre). L'app
       * revient verrouillée, sur l'état réel.
       */
      await proveIdentity(unlock);
      const meta = await loadDuressMeta();
      if (meta) await wipeWallet(meta.id).catch(() => {});
      await kvDel(K_DURESS, KV_DEVICE_ONLY).catch(() => {});
      get().lock();
      return;
    }
    // Même règle que la suppression d'un portefeuille, pour TOUS à la fois.
    console.log('[KALYX-VAULT] reset:start', { isUnlocked: get().isUnlocked, wallets: get().wallets.length });
    if (!get().isUnlocked) throw new WalletError('LOCKED_OUT', 'App verrouillée');
    await proveIdentity(unlock);
    console.log('[KALYX-VAULT] reset:verified, wiping');
    /*
     * Toutes les connexions coupées AVANT l'effacement (WalletConnect, TON
     * Connect, sites du navigateur) — 10 s au plus : un relais injoignable ne
     * doit pas bloquer la réinitialisation. Import tardif : ces modules
     * dépendent du coffre.
     */
    await Promise.race([
      import('./sessionReset').then((m) => m.disconnectEverything()).catch(() => {}),
      new Promise((r) => setTimeout(r, 10_000)),
    ]);
    await wipeAll(get().wallets);
    await clearBiometricPin().catch(() => {}); // l'entrée biométrique unique part avec les coffres
    // Sauvegarde automatique : clés locales effacées, moteur remis à zéro (jeton Google révoqué par lui).
    await wipeAutoSyncOnReset();
    cancelRestoredBackup(); // une restauration attendue appartenait à l'ancienne vie de l'app
    // Le leurre part avec le reste.
    const duress = await loadDuressMeta();
    if (duress) await wipeWallet(duress.id).catch(() => {});
    await kvDel(K_DURESS, KV_DEVICE_ONLY).catch(() => {});
    // La liste blanche part avec les portefeuilles (un nouvel utilisateur repart de zéro).
    await import('./whitelistStore').then((m) => m.whitelistActions.wipe()).catch(() => {});
    // Une recherche des comptes en cours appartenait à l'ancien portefeuille (l'id « primary » sera réutilisé).
    void import('./runDiscovery').then((m) => m.clearDiscoveries()).catch(() => {});
    // Le portefeuille et le compte mémorisés n'ont plus d'objet : les laisser
    // ferait chercher, au prochain lancement, un identifiant qui n'existe plus.
    forgetActive();
    set({
      hasWallet: false,
      isUnlocked: false,
      wallets: [],
      activeWalletId: 'primary',
      accounts: [],
      activeAccountIndex: 0,
      account: null,
      draftMnemonic: null,
      draftWasImported: false,
    });
  },

  wipeForgottenCode: async () => {
    /*
     * Ni `isUnlocked` ni preuve d'identité exigés, et le blocage anti-essais
     * n'est PAS consulté : c'est précisément quand on ne peut plus ouvrir
     * l'app qu'il faut cette issue. Elle ne donne rien à un voleur — elle
     * détruit, elle ne lit pas. Le journal ne dit ni combien de portefeuilles,
     * ni s'il y avait un leurre.
     */
    console.log('[KALYX-VAULT] forgotten-code:wipe');
    /*
     * Session leurre : le pare-feu de lib/kv.ts ignorerait EN SILENCE chaque
     * effacement des vraies clés — « tout effacé » aurait menti, et le
     * résultat aurait différé selon le code tapé avant. On en sort d'abord :
     * le même geste a le même effet, quoi qu'il y ait derrière.
     */
    if (isDecoySession()) setDecoySession(false);
    // Connexions coupées d'abord, 10 s au plus (un relais injoignable ne bloque pas l'issue de secours).
    let stopGuard = () => {};
    await Promise.race([
      import('./sessionReset').then((m) => m.disconnectEverything()).catch(() => {}),
      new Promise<void>((r) => {
        const id = setTimeout(r, 10_000);
        stopGuard = () => clearTimeout(id);
      }),
    ]);
    stopGuard();
    // Liste RELUE du trousseau en plus de la mémoire : app verrouillée, celle-ci peut être incomplète.
    const stored = await loadWalletsList().catch(() => [] as WalletMeta[]);
    const all = [...get().wallets, ...stored.filter((w) => !get().wallets.some((x) => x.id === w.id))];
    // LÈVE si le trousseau refuse : rien ne prétend alors que tout est parti (compteur intact, plus bas).
    await wipeAll(all);
    const duress = await loadDuressMeta();
    if (duress) await wipeWallet(duress.id).catch(() => {});
    await kvDel(K_DURESS, KV_DEVICE_ONLY).catch(() => {});
    await clearBiometricPin().catch(() => {});
    // Sauvegarde automatique : clés locales et vault de la clé de sauvegarde effacés, jeton Google révoqué.
    await wipeAutoSyncOnReset().catch(() => {});
    cancelRestoredBackup();
    await import('./whitelistStore').then((m) => m.whitelistActions.wipe()).catch(() => {});
    void import('./runDiscovery').then((m) => m.clearDiscoveries()).catch(() => {});
    forgetActive();
    /*
     * Ce qui SURVIT à une désinstallation iOS (trousseau) et dit à qui était
     * l'appareil : carnet d'adresses, destinataires récents, nom de profil.
     * La langue, le thème, la devise restent : ils ne disent rien et évitent
     * de rouvrir l'app dans une langue inattendue.
     */
    await quietly(() => saveContacts([]));
    await quietly(() => saveRecentRecipients([]));
    await quietly(() => import('./contactsStore').then((m) => m.useContacts.getState().load()));
    await quietly(() => import('./recentRecipientsStore').then((m) => m.useRecentRecipients.getState().load()));
    const st = useSettings.getState();
    await quietly(() => st.setBiometricEnabled(false));
    await quietly(() => st.setProfileName?.(''));
    await quietly(() => st.setPinLength?.(0));
    await quietly(() => st.setBackupVerified?.(false));
    // Plus aucun coffre à protéger : le compteur d'essais repart de zéro pour le PROCHAIN code.
    await saveLockState(0, 0).catch(() => {});
    set({
      hasWallet: false,
      isUnlocked: false,
      wallets: [],
      activeWalletId: 'primary',
      accounts: [],
      activeAccountIndex: 0,
      account: null,
      draftMnemonic: null,
      draftWasImported: false,
      failedAttempts: 0,
      lastFailedAt: 0,
    });
  },
}));

/** Étape de nettoyage accessoire : un échec (même synchrone) n'arrête pas l'effacement. */
async function quietly(step: () => unknown): Promise<void> {
  try {
    await step();
  } catch {
    /* étape suivante */
  }
}

// Chaque nouvel échec de code est daté AUSSI au chronomètre monotone (voir `lockRemainingNow`).
useWallet.subscribe((s, prev) => {
  if (s.failedAttempts > prev.failedAttempts) monoFail = { attempts: s.failedAttempts, at: monoNow() };
  else if (s.failedAttempts === 0) monoFail = null;
});

/*
 * ── EMPREINTE DE SAUVEGARDE (voir lib/backupDigest.ts) ──
 *
 * L'empreinte COURANTE est tenue à jour ici, hors de l'interface : les comptes
 * des portefeuilles non actifs ne sont qu'en stockage (lecture asynchrone), et
 * le centre de sécurité, l'accueil et le Copilot ont besoin d'une réponse
 * immédiate. Recalculée à chaque changement de portefeuilles ou de comptes ;
 * `null` tant qu'elle n'est pas connue, et toujours en session leurre (le
 * leurre n'a pas de sauvegarde, et rien ne doit en parler).
 */
export const useLiveBackupDigest = create<{ digest: string | null }>(() => ({ digest: null }));
let liveDigestGen = 0;

async function digestOf(wallets: readonly WalletMeta[], activeWalletId: string, activeAccounts: readonly StoredAccount[]): Promise<{ digest: string; shape: string }> {
  const accounts: Record<string, readonly StoredAccount[]> = {};
  for (const w of wallets) {
    if (w.type === 'watch') continue;
    accounts[w.id] = (w.id === activeWalletId ? activeAccounts : await loadAccounts(w.id)) ?? [];
  }
  return { digest: backupDigest(wallets, accounts), shape: backupShape(wallets.map((w) => ({ ...w, accounts: accounts[w.id] }))) };
}

/*
 * RESTAURATION AU PREMIER LANCEMENT : la sauvegarde restaurée EST l'état local.
 *
 * Sans cela, une restauration depuis Drive laissait l'app sans sauvegarde
 * connue (ou « à refaire »), alors que tout ce qu'elle contient vient
 * précisément de cette sauvegarde. Mais le constat ne se fait qu'une fois la
 * restauration TERMINÉE — elle s'étale sur plusieurs étapes (`confirmDraft`,
 * comptes, autres portefeuilles, dans `set-pin`) — et seulement si l'app était
 * VIDE avant : restaurée à côté de portefeuilles existants, la sauvegarde en
 * contient moins que le local, elle reste « à mettre à jour ».
 *
 * On retient donc la FORME de la sauvegarde (types, noms, comptes — pas les
 * identifiants, recréés) ; dès que l'empreinte courante est calculée sur un
 * état de même forme, la sauvegarde est marquée à jour avec CETTE empreinte. Un
 * état qui n'y arrive jamais (portefeuille en double ignoré, restauration
 * partielle, nom perdu) n'est jamais déclaré à jour : c'est le côté sûr. Délai
 * borné : passé, l'attente est oubliée.
 */
const RESTORE_BASELINE_TTL = 15 * 60_000;
/*
 * La FORME seule ne suffit pas : abandonner la restauration puis créer ou
 * importer une AUTRE phrase de même forme (un portefeuille, sans nom) aurait
 * déclaré « à jour » une sauvegarde qui ne la contient pas. On retient donc
 * aussi les empreintes (sha256) des SECRETS de la sauvegarde, et celles des
 * secrets réellement ajoutés depuis : les deux ensembles doivent être égaux.
 * Ces empreintes ne quittent jamais la mémoire (ni stockage, ni journal).
 */
let restoreBaseline: { shape: string; expected: Set<string>; added: Set<string>; until: number } | null = null;

/**
 * Empreinte d'un secret, sous la forme que la sauvegarde et le coffre lui
 * donnent tous deux : phrase normalisée ; clé hexadécimale en minuscules (la
 * casse n'y change rien). Une clé dans un autre format (WIF…) est prise telle
 * quelle : si elle diffère du coffre, la sauvegarde reste « à mettre à jour »,
 * le côté sûr.
 */
function secretFingerprint(type: 'seed' | 'privateKey', secret: string): string {
  let norm = type === 'seed' ? secret.trim().toLowerCase().replace(/\s+/g, ' ') : secret.trim();
  if (type === 'privateKey' && /^(0x)?[0-9a-f]+$/i.test(norm)) norm = norm.toLowerCase().replace(/^0x/, '');
  return bytesToHex(sha256(utf8ToBytes(`${type}:${norm}`)));
}

/** À appeler APRÈS le déchiffrement réussi d'une sauvegarde, AVANT de la restaurer. */
export function expectRestoredBackup(list: readonly BackupWallet[]): void {
  // Des portefeuilles existent déjà (ou session leurre) : la sauvegarde ne sera pas « l'état local ».
  if (isDecoySession() || useWallet.getState().wallets.length > 0) {
    restoreBaseline = null;
    return;
  }
  restoreBaseline = {
    shape: backupShape(list),
    expected: new Set(list.map((w) => secretFingerprint(w.type, w.secret))),
    added: new Set(),
    until: Date.now() + RESTORE_BASELINE_TTL,
  };
}

/** Restauration abandonnée (sortie de l'écran, autre brouillon, réinitialisation) : plus rien à attendre. */
export function cancelRestoredBackup(): void {
  restoreBaseline = null;
}

/**
 * Secret ajouté au coffre pendant une restauration attendue. Un secret qui
 * n'est pas dans la sauvegarde l'annule : l'état local ne sera plus jamais
 * égal à la sauvegarde.
 */
function noteRestoredSecret(type: 'seed' | 'privateKey', secret: string): void {
  if (!restoreBaseline) return;
  const fp = secretFingerprint(type, secret);
  if (!restoreBaseline.expected.has(fp)) {
    restoreBaseline = null;
    return;
  }
  restoreBaseline.added.add(fp);
}

function settleRestoreBaseline(digest: string, shape: string): void {
  const b = restoreBaseline;
  if (!b) return;
  if (Date.now() > b.until) {
    restoreBaseline = null;
    return;
  }
  if (shape !== b.shape) return;
  // Mêmes secrets, ni plus ni moins (doublons de la sauvegarde ignorés à l'import : ensemble contre ensemble).
  if (b.added.size !== b.expected.size || [...b.expected].some((fp) => !b.added.has(fp))) return;
  restoreBaseline = null;
  useSettings.getState().markEncryptedBackup('drive', digest);
}

function refreshLiveBackupDigest() {
  const gen = ++liveDigestGen;
  const { wallets, activeWalletId, accounts } = useWallet.getState();
  if (isDecoySession()) {
    useLiveBackupDigest.setState({ digest: null });
    return;
  }
  digestOf(wallets, activeWalletId, accounts)
    // Génération : un calcul lent (lecture des comptes) ne remplace pas un plus récent.
    .then(({ digest, shape }) => {
      if (gen === liveDigestGen && !isDecoySession()) {
        useLiveBackupDigest.setState({ digest });
        settleRestoreBaseline(digest, shape);
      }
    })
    .catch(() => {
      if (gen === liveDigestGen) useLiveBackupDigest.setState({ digest: null });
    });
}

useWallet.subscribe((s, prev) => {
  if (s.wallets !== prev.wallets || s.accounts !== prev.accounts || s.activeWalletId !== prev.activeWalletId) refreshLiveBackupDigest();
});

/** Empreinte du dernier export complet (mémoire seulement : perdue au redémarrage, c'est voulu). */
let lastExportDigest: string | null = null;


/**
 * Empreinte à enregistrer avec la sauvegarde qui vient de réussir : celle du
 * CONTENU exporté s'il est connu (un portefeuille ajouté entre l'export et la
 * fin de l'envoi n'y est pas), sinon l'empreinte courante — retour de Drive
 * après un redémarrage de l'app, par exemple. `null` si rien n'est connu :
 * la sauvegarde sera alors traitée comme « à vérifier ».
 */
export function backupDigestToRecord(): string | null {
  if (isDecoySession()) return null;
  return lastExportDigest ?? useLiveBackupDigest.getState().digest;
}

/** Sauvegarde chiffrée connue mais périmée (portefeuille, compte ou nom changé depuis). */
export function useBackupStale(): boolean {
  const live = useLiveBackupDigest((s) => s.digest);
  const at = useSettings((s) => s.encryptedBackupAt);
  const saved = useSettings((s) => s.backupDigest);
  return isBackupStale({ encryptedBackupAt: at, backupDigest: saved }, live);
}

/** Même réponse, hors composant (contexte du Copilot). */
export function backupStaleNow(): boolean {
  const s = useSettings.getState();
  return isBackupStale({ encryptedBackupAt: s.encryptedBackupAt ?? null, backupDigest: s.backupDigest ?? null }, useLiveBackupDigest.getState().digest);
}
