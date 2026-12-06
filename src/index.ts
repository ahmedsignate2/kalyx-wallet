/**
 * Point d'entrée public du moteur (couche non-custodial, testée).
 *
 * L'app mobile n'importe QUE d'ici. Elle ne touche jamais aux détails internes
 * ni, surtout, aux clés brutes : le moteur ne renvoie que des données publiques
 * (adresses, soldes, transactions signées).
 */

// Crypto de base
export {
  generateMnemonic,
  validateMnemonic,
  mnemonicToSeed,
  mnemonicToSeedSync,
  entropyToMnemonic,
  type MnemonicStrength,
} from './crypto/mnemonic';
export { deriveEvmAccount, evmPath, evmAccountFromPrivateKey, normalizeEvmPrivateKey, type EvmAccount } from './crypto/hd';
export { deriveBtcAccount, deriveBtcSigner, btcPath, type BtcAccount, type BtcSigner } from './crypto/btc';
export {
  deriveSolanaAccount,
  deriveSolanaSigner,
  isValidSolanaAddress,
  isWalletAddress,
  solPath,
  type SolAccount,
  type SolSigner,
} from './crypto/solana';
export { BitcoinChainAdapter } from './domain/chains/BitcoinChainAdapter';
export { SolanaChainAdapter } from './domain/chains/SolanaChainAdapter';
export { getRandomBytes } from './crypto/random';

// Erreurs typées
export { WalletError, isWalletError, type WalletErrorCode } from './domain/errors';

// Validation
export {
  checkEvmAddress,
  normalizeEvmAddress,
  isValidEvmAddress,
  type AddressCheck,
} from './domain/validation/address';
export {
  checkBtcAddress,
  isValidBtcAddress,
  normalizeBtcAddress,
  btcAddressKind,
  type BtcAddressKind,
  assertValidBtcAddress,
  type BtcAddressCheck,
} from './domain/validation/btcAddress';
export {
  parseAmount,
  assertSufficientFunds,
  formatAmount,
  formatBalance,
  type ParsedAmount,
} from './domain/validation/amount';
// Formatage lisible (précision selon la grandeur) — LA règle d'affichage des montants
export { formatTokenAmount, formatNumber, formatInputAmount, formatFiat, formatPercent, formatDecimalString, setNumberLocale, decimalSeparator, billionSuffix, trimDecimalZeros } from './domain/validation/format';

// Sauvegarde de seed
export {
  createBackupChallenge,
  verifyBackupChallenge,
  verifyFullMnemonic,
  type WordChallenge,
  type ChallengeAnswer, unknownWords } from './domain/wallet/backupChallenge';

// Sécurité : coffre chiffré + politique de PIN
export {
  encryptSecret,
  decryptSecret,
  serializeVault,
  deserializeVault,
  type EncryptedVault,
} from './security/vault';
export {
  checkPin,
  assertValidPin,
  lockRemainingMs,
  isLockedOut,
  PIN_MIN,
  PIN_MAX,
  type PinCheck,
} from './security/pin';

// Prix de jetons groupés (DefiLlama) — une requête pour tous les réseaux.
export { getLlamaTokenPricesUsd, getUsdFxRate, llamaKey, LLAMA_CHAIN } from './domain/prices/defillama';

// Prix de marché (CoinGecko)
export {
  getPrices,
  getMarkets,
  getMarketsByIds,
  peekMarkets,
  peekMarketsByIds,
  getTrendingIds,
  peekTrendingIds,
  parseTrendingIds,
  inTrendingOrder,
  attachPriceCacheStorage,
  getCoinDetail,
  getMarketChart,
  getMarketChartPoints,
  peekMarketChartPoints,
  parseMarketChartPoints,
  getTokenPrices,
  searchCoins,
  parseSearchCoins,
  parseSimplePrices,
  parseMarkets,
  parseCoinDetail,
  parseMarketChart,
  parseTokenPrices,
  sortMarkets,
  CHART_PERIODS,
  MARKET_CATEGORIES,
  changeFor,
  type MarketCategory,
  type MarketPeriod,
  type CoinPrice,
  type MarketCoin,
  type MarketOrder,
  type CoinDetail,
  type ChartPeriod,
  type ChartPoint,
  type SearchCoin,
} from './domain/prices/coingecko';

// Tokens ERC-20 (Alchemy)
export {
  getErc20Tokens,
  hasAnyErc20Balance,
  getErc20TokensStrict,
  getTokenMetadata,
  getCustomTokens,
  isSpamToken,
  parseTokenBalances,
  parseTokenMetadata,
  type Erc20Token,
  type TokenMeta,
} from './domain/tokens/alchemyTokens';
export { erc20TransferData } from './domain/tokens/transfer';
export { knownTokensFor, KNOWN_ERC20_BY_CHAIN } from './domain/tokens/knownTokens';
// Décodage local d'une transaction avant signature (mini-simulation)
export { decodeTx, isRiskyTx, type DecodedTx } from './domain/tx/decodeTx';
// Alertes de prix (logique de déclenchement)
export { alertTriggered, type PriceAlert } from './domain/alerts/priceAlerts';
// Export CSV des transactions
export { transactionsToCsv, type CsvContext, type CsvLabels } from './domain/export/txCsv';
// Export manuel chiffré de la seed
export {
  createBackup,
  createWalletsBackup,
  restoreBackup,
  backupWalletCount,
  BACKUP_VERSION,
  type BackupEnvelope,
  type BackupWallet,
  type BackupError,
} from './domain/backup/cloudBackup';
export {
  parseTransferFeeConfig,
  transferFeeFor,
  amountAfterTransferFee,
  type TransferFeeConfig,
} from './domain/tokens/token2022';
export {
  parseTokenAccounts,
  mergeTokenAccounts,
  KNOWN_MINTS,
  SPL_TOKEN_PROGRAM,
  SPL_TOKEN_2022_PROGRAM,
  type SplToken,
} from './domain/tokens/splTokens';

// QR — analyse du contenu scanné (adresses, URIs de paiement, wc:, URL)
export { parseQr, parseEip681Number, type QrResult } from './domain/qr/parse';
export {
  qrTargetFamily,
  kalyxChainIdForEvm,
  describeQr,
  sendIntentFor,
  type QrFamily,
  type QrDescription,
  type SendIntent,
} from './domain/qr/route';

// Liens profonds — extraction d'intentions depuis une URL externe
export {
  extractWcUri,
  extractPaymentUri,
  extractBrowseUrl,
  extractPayLink,
  PAY_SCHEMES,
} from './domain/qr/deeplink';

/*
 * Chaînes — interface v2.
 *
 * Coexiste avec la v1 pendant la migration. Le reste de l'app utilise encore la
 * v1 ; ces exports existent pour que `walletStore` et les écrans puissent
 * basculer chaîne par chaîne, sans que rien ne soit à moitié converti.
 */
export { getAdapterV2, findAdapterV2, forgetAdapterV2, resetAdaptersV2 } from './domain/chains/v2/registry';
export { signerFromSeed, signerFromEvmPrivateKey, signerFromRawKey, addressFromRawKey } from './domain/chains/v2/derive';
export { withSigner, wipeSigner, assertCurve } from './domain/chains/v2/signer';
export { capabilities, NO_CAPABILITIES } from './domain/chains/v2/capabilities';
export { EvmAdapterV2, type EvmPayload } from './domain/chains/v2/EvmAdapterV2';
export { SolanaAdapterV2, SOL_RENT_EXEMPT_MIN, type SolanaPayload } from './domain/chains/v2/SolanaAdapterV2';
/*
 * TON : squelette qui refuse tout. Volontairement PAS dans le registre v2 —
 * exporté pour que le travail à venir soit visible, pas pour être appelé.
 */
export { TonAdapterV2, TON_TARGET_CAPABILITIES, type TonPayload } from './domain/chains/v2/TonAdapterV2';
export { JETTON_TRANSFER_TON, USDT_TON_MASTER, type TonJettonBalance } from './domain/chains/ton/tonJettons';
export { normalizeTonDomain, type TonNft } from './domain/chains/ton/tonNfts';
export {
  BitcoinAdapterV2,
  type BitcoinPayload,
  type BitcoinPendingContext,
} from './domain/chains/v2/BitcoinAdapterV2';
export type {
  ChainAdapterV2,
  SendRequest,
  SendDraft,
  SignedSend,
  BroadcastOutcome,
  TxWaitHint,
  TxState,
  PendingRef,
  FeeQuote,
  FeeQuotes,
  SendSpeed,
  TokenRef,
  TokenHolding,
  DraftWarning,
} from './domain/chains/v2/types';
export type { ChainCapabilities, MessageSigningKind } from './domain/chains/v2/capabilities';
export type { ChainSigner, SignerCurve, Secp256k1Signer, Ed25519Signer } from './domain/chains/v2/signer';

// WalletConnect Pay — réseaux couverts et garde-fou de signature (pur)
export {
  payAccountsFor,
  caip10,
  parseCaip2,
  checkPayAction,
  checkPayPayload,
  PAY_EVM_CHAIN_IDS,
  PAY_ALLOWED_METHODS,
  type PayMethod,
  type PayActionCheck,
  type PayRefusal,
} from './domain/pay/payChains';
export { WcConnectError, isWcConnectError, type WcConnectCode } from './domain/wc/connectError';
export {
  crc16Xmodem,
  parseTonAddress,
  formatTonAddress,
  toRawTonAddress,
  parseRawTonAddress,
  isValidTonAddress,
  type TonAddress,
} from './domain/chains/ton/tonAddress';
export {
  tonWords,
  isValidTonMnemonic,
  tonMnemonicNeedsPassword,
  tonSeedFromMnemonic,
  TON_MNEMONIC_WORDS,
} from './domain/chains/ton/tonMnemonic';
export { resolveTonKey, tonKeyKind, tonPublicKeyFromPhrase, TON_BIP39_PATH, type TonKey, type TonKeyKind } from './domain/chains/ton/tonKeys';
export { classifyRecoveryPhrase, type RecoveryPhraseKind } from './domain/keys/recoveryPhrase';
export {
  tonWalletAddress,
  tonW5WalletId,
  TON_DEFAULT_WALLET_VERSION,
  TON_IMPORT_WALLET_VERSIONS,
  TON_DEFAULT_SUBWALLET_ID,
  type TonWalletVersion,
} from './domain/chains/ton/tonWallet';
export {
  parseImportedKey,
  type KeyFamily,
  type KeyFormat,
  type ParsedKey,
  type KeyParseError,
  type KeyParseResult,
} from './domain/keys/importKey';
export { decideNoOption, needsCollect, preselectOption, type NoOptionAction, type NoOptionInput } from './domain/pay/payFlow';
export {
  PAY_SUPPORTED_ASSETS,
  payEligibleHoldings,
  payCoverageLines,
  evmChainOfCaip,
  payAcceptedChains,
  splitByAcceptance,
  payRequestedUsd,
  isShortForPayment,
  type PayOptionLike,
  type PaySupportedAsset,
  type PayEligibleHolding,
  type PayCoverageLine,
} from './domain/pay/payAssets';

// Solana Pay — requêtes de transaction (pur, `fetch` injecté)
export {
  parseTxRequestIdentity,
  parseTxRequestPayload,
  fetchTxRequestIdentity,
  fetchTxRequestPayload,
  checkTxRequest,
  type TxRequestRefusal,
  type TxRequestIdentity,
  type TxRequestPayload,
} from './domain/pay/solanaTxRequest';

// NFT (Alchemy)
export { getNfts, parseNfts, getNftRarity, getNftFloor, parseFloorPrice, type NftItem, type NftFloor } from './domain/nft/alchemyNft';
export { parseTraits, parseRarity, withRarity, type NftTrait, type NftTraitRarity } from './domain/nft/traits';
export { parseBurnTarget, buildBurnMessage, burnIx, closeAccountIx, MAX_BURN_ACCOUNTS, type BurnTarget, type BurnRefusal } from './domain/nft/solBurn';
export { getSolanaNfts } from './domain/nft/solanaNft';

// Réserve de gas dynamique (swap/bridge/dépôt), estimée sur le RPC de chaque réseau
export { normalizeAddressCase, isCaseInsensitiveAddress } from './domain/validation/addressCase';
export { withTimeout } from './domain/chains/net';
export { estimateGasReserve, evmReserveFromFeeData, solanaReserveFromPriorityFees, SWAP_GAS_UNITS, SOL_BASE_FEE, type GasReserve } from './domain/chains/gasReserve';

// Anti-empoisonnement d'adresse + formats lisibles
export { detectPoisoning, groupAddress, shortAddress, addressFamilies, type PoisoningMatch, type AddressFamily } from './domain/validation/poisoning';

// Signature expliquée (§4.7) : simulation + explication humaine + niveau de risque
export { simulateTx, staticSimulation, parseAlchemySimulation, type Simulation, type AssetChange } from './domain/tx/simulate';
export { simulateSolanaTx } from './domain/tx/solanaSimulate';
export { explainRequest, type SignExplanation, type SignRisk, type ExplainInput, type ExplainT, type ExplainKey } from './domain/wc/explain';
export { summarizePsbt, type PsbtSummary } from './domain/wc/psbtSummary';
export { describeSolanaTransaction, KNOWN_SOLANA_PROGRAMS, type SolanaTxDescription } from './domain/wc/solanaTx';

// Activité humanisée (§4.6)
export { humanizeTx, groupByDay, type HumanTx, type HumanizeCtx, type TxGroup, type ActivityKey, type ActivityTranslate } from './domain/tx/humanize';

// Glyphe d'adresse (étoile unique par adresse, vérification visuelle)
export { glyphFor, starPath, GLYPH_PALETTE, type AddressGlyphSpec } from './domain/wallet/glyph';

// Earn — moteur stake / lend (catalogue vérifié, encodeurs ABI, APY)
export * from './domain/earn';

// ENS — résolution de noms Ethereum (forward / reverse / avatar)
export {
  looksLikeEnsName,
  resolveEnsName,
  lookupEnsName,
  resolveEnsAvatar,
  type EnsProvider,
} from './domain/ens/ens';

// GoPlus Security — détection de risques avant signature
export {
  assessAddress,
  assessToken,
  isPhishingSite,
  parseAddressSecurity,
  parseTokenSecurity,
  parsePhishingSite,
  type RiskAssessment,
  type RiskLevel,
} from './domain/security/goplus';

// Approbations ERC-20 (révocation façon revoke.cash)
export {
  APPROVAL_TOPIC,
  addressTopic,
  addressFromTopic,
  spendersFromLogs,
  isUnlimited,
  revokeCalldata,
  runRevokeBatch,
  type RevokeOutcome,
  type ApprovalItem,
} from './domain/approvals/approvals';

// Swap / Bridge (LI.FI)
export {
  getSwapQuote as getLifiQuote,
  parseSwapQuote,
  NATIVE_TOKEN,
  KALYX_FEE,
  KALYX_INTEGRATOR,
  type SwapQuote,
  type QuoteParams,
  type SwapTxRequest,
} from './domain/swap/lifi';
export { SwapError, type SwapErrorCode } from './domain/swap/swapError';
export { getRelayQuote } from './domain/swap/relay';
export { setKalyxFeeBps, kalyxFeeBps, STANDARD_FEE_BPS } from './domain/swap/feeRate';
export { getBestQuote } from './domain/swap/index';
export { premiumFee, premiumKind, goldFeeBps, GOLD_MINT_SOLANA, GOLD_TARGET_BPS, PREMIUM_FEE_BPS } from './domain/swap/premium';
export { checkSwapQuote, lifiContractFor, type SwapExpectation, type SwapQuoteRefusal } from './domain/swap/guard';
export { checkSolanaBalanceDeltas, balancesFromSimulation, SOL_SLACK_LAMPORTS, type SolanaBalanceExpect, type SolanaBalances } from './domain/swap/solanaGuard';
export { verifyTonSwap, getStonfiQuote, STONFI_ROUTERS, STONFI_TON_RESERVE, tonNeededForMessages } from './domain/swap/stonfi';

// WalletConnect : décodage lisible des demandes de signature
export {
  hexToText,
  parseSiwe,
  siweDomainMismatch,
  summarizeTypedData,
  type SiweMessage,
  type TypedDataSummary,
} from './domain/wc/message';

// Chaînes (plugins)
export { getAdapter, listChains, hasChain, nativeOfChain, chainNameOf, chainMetaOf, registerChain, unregisterChain } from './domain/chains/registry';
export { chainIconUrl, embeddedChainLogo, embeddedTokenLogo, CHAIN_LOGO_PREFIX, TOKEN_LOGO_PREFIX } from './domain/chains/icons';
export { PAY_LOGO_PATH } from './domain/ramp/buyLogos.generated';
export { BRAND_PATH, BRAND_COLOR } from './domain/ramp/brandLogos';
export { EvmChainAdapter, type RawTxRequest } from './domain/chains/EvmChainAdapter';
export { computeFeeTiers, type FeeOptions, type FeeTier, type FeeSpeed } from './domain/chains/gas';
export {
  parseBtcFeeRates,
  bumpedRate,
  FALLBACK_RATES,
  MIN_RELAY_RATE,
  MAX_SANE_RATE,
  type BtcFeeRates,
} from './domain/chains/btcFees';
export { estimateVsize, OUTPUT_VBYTES, CHANGE_KIND, DUST_SATS, type Utxo } from './domain/chains/btcTx';
export type { BtcSendResult } from './domain/chains/BitcoinChainAdapter';
export {
  signBip137Message,
  signBip322Message,
  recoverBip137PublicKey,
  bip137Digest,
  encodeVarInt,
  BIP137_SIGNATURE_BYTES,
  type BtcMessageSigner,
} from './domain/chains/btcSign';
export { ALL_CHAINS, ETHEREUM, BNB, POLYGON, BASE, SEPOLIA, BASE_SEPOLIA, BITCOIN, SOLANA, SOLANA_DEVNET, TON, TON_TESTNET, buildExplorerTxUrl } from './domain/chains/configs';
// Sauvegarde portable des réseaux EVM personnalisés (export/import)
export {
  serializeNetworks,
  parseNetworksBackup,
  NETWORKS_BACKUP_VERSION,
  customChainId,
  CUSTOM_FAMILIES,
  DEFAULT_DECIMALS,
} from './domain/chains/customNetworks';
export type {
  ChainAdapter,
  ChainConfig,
  Account,
  Balance,
  TxSummary,
  TxLeg,
  TxParsed,
  TransferParams,
  TransferIntent,
  UnsignedTx,
  ChainFamily,
} from './domain/chains/types';

// Anti-Drainer Security & Simulation
export {
  simulateSendTransaction,
  simulateEvmTransaction,
  simulateSolanaTransaction,
  checkEvmAddressReputation,
  checkSolanaAddressReputation,
  type SimulationResult,
} from './services/security/simulationService';

// EVM Transaction Replacement (Speed Up / Cancel)
export {
  calculateReplacementGas,
  buildSpeedUpTx,
  buildCancelTx,
  fetchOriginalEvmTx,
  executeReplacement,
  type GasParams,
  type CalculatedReplacementGas,
  type OriginalEvmTx,
} from './services/transactions/replacementService';


export { parseWatchAddress, type WatchFamily, type WatchAddressError } from './domain/wallet/watchAddress';
export { discoverAccountIndexes, combineActivity, type AccountActivity, type DiscoveryResult } from './domain/wallet/accountDiscovery';
export {
  WHITELIST_DELAY_MS,
  EMPTY_WHITELIST,
  checkRecipient,
  addEntry as whitelistAdd,
  removeEntry as whitelistRemove,
  enable as whitelistEnable,
  requestDisable as whitelistRequestDisable,
  settle as whitelistSettle,
  isEnforced as whitelistEnforced,
  noteWallet as whitelistNoteWallet,
  isTrustedWallet as whitelistTrustedWallet,
  hoursUntil as whitelistHoursUntil,
  isEntryActive as whitelistEntryActive,
  parseWhitelist,
  type WhitelistState,
  type WhitelistEntry,
  type Verdict as WhitelistVerdict,
} from './domain/security/whitelist';

// Achat de crypto (MoonPay) — choix des actifs, moyens de paiement, retour du widget
export {
  buyableAssets,
  rampWalletAddress,
  btcToTestnet,
  pickFiat,
  amountProblem,
  paymentMethodsFor,
  needsSystemBrowser,
  parseBuyRedirect,
  buyTrackerUrl,
  isMoonpayHost,
  isStablecoin,
  groupBuyTokens,
  networkFeeTier,
  buyProgress,
  type BuyToken,
  type BuyStepState,
  type RampTxLike,
  type RampCurrency,
  type BuyAsset,
  type BuyPaymentMethod,
} from './domain/ramp/moonpay';

// Score de risque d'une signature (commun à l'app et à l'extension)
export { scoreRisk, levelOf as riskLevelOf, type RiskScore, type RiskFactor, type RiskSignals, type RiskLevel as ScoreLevel } from './domain/security/riskScore';
export { spenderRisk } from './domain/security/spenderRisk';
export { knownSpender } from './domain/security/knownSpenders';
