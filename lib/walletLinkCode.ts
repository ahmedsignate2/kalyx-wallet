/**
 * Partie pure (sans React Native) du lien EVM ↔ Solana d'un même wallet. IDENTIQUE à ton-proxy/src/walletLink.ts :
 * si l'un change, l'autre doit changer (voir walletLink.test.ts).
 */
export const linkMessage = (ref: string, sol: string): string => `Kalyx wallet link\nEVM: ${ref.trim().toLowerCase()}\nSolana: ${sol.trim()}`;
