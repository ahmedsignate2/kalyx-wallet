/**
 * Identifiant CoinGecko des jetons connus (Solana : mint ; EVM : contrat en
 * minuscules). Sans lui, un jeton n'avait ni variation 24 h ni historique :
 * l'USDC sur Solana ou l'or (XAUt0) rendaient la performance du portefeuille
 * « inconnue » pour tout le monde. Liste fermée : on ne devine jamais un
 * identifiant à partir d'un symbole (un faux « USDC » porterait le même).
 */
export const TOKEN_CG: Record<string, string> = {
  // Solana
  So11111111111111111111111111111111111111112: 'wrapped-solana',
  EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v: 'usd-coin',
  Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB: 'tether',
  AymATz4TCL9sWNEEV9Kvyz45CHVhDZ6kUgjTJPzLpU9P: 'tether-gold',
  JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN: 'jupiter-exchange-solana',
  DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263: 'bonk',
  EKpQGSJtjMFqKZ9KQanSqYXRcF8fBopzLHYxdM65zcjm: 'dogwifcoin',
  J1toso1uCk3RLmjorhTtrVwY9HJ7X8V9yYac6Y7kGCPn: 'jito-staked-sol',
  mSoLzYCxHdYgdzU16g5QSh3i5K3z3KZK7ytfqcJm7So: 'msol',
  '4k3Dyjzvzp8eMZWUXbBCjEvwSkkk59S5iCNLY3QrkX6R': 'raydium',
  HZ1JovNiVvGrGNiiYvEozEVgZ58xaU3RKwX8eACQBCt3: 'pyth-network',
  jtojtomepa8beP8AuQc6eXt5FriJwfFMwQx2v2f9mCL: 'jito-governance-token',
  // Ethereum
  '0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48': 'usd-coin',
  '0xdac17f958d2ee523a2206206994597c13d831ec7': 'tether',
  '0x2260fac5e5542a773aa44fbcfedf7c193bc2c599': 'wrapped-bitcoin',
  '0xc02aaa39b223fe8d0a0e5c4f27ead9083c756cc2': 'weth',
  '0x68749665ff8d2d112fa859aa293f07a622782f38': 'tether-gold',
  '0x45804880de22913dafe09f4980848ece6ecbaf78': 'pax-gold',
  // Base (WETH : même adresse sur toutes les chaînes OP Stack)
  '0x833589fcd6edb6e08f4c7c32d4f71b54bda02913': 'usd-coin',
  '0x4200000000000000000000000000000000000006': 'weth',
  '0x63706e401c06ac8513145b7687a14804d17f814b': 'aave',
  // Avalanche
  '0xb97ef9ef8734c71904d8002f8b6bc66dd9c48a6e': 'usd-coin',
  '0x2b2c81e08f1af8835a78bb2a90ae924ace0ea4be': 'benqi-liquid-staked-avax',
  // BNB Chain
  '0x55d398326f99059ff775485246999027b3197955': 'tether',
  '0x8ac76a51cc950d9822d68b83fe1ad97b32cd580d': 'usd-coin',
};

/** Identifiant CoinGecko d'un jeton (mint Solana exact, contrat EVM en minuscules). */
export const cgOfToken = (chainId: string, contract: string | undefined): string | undefined =>
  contract ? TOKEN_CG[chainId === 'solana' ? contract : contract.toLowerCase()] : undefined;
