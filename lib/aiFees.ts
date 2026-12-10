/**
 * Frais réseau d'un envoi simple du natif, mesurés à l'instant (outil <FRAIS/> de l'assistant).
 * Lecture seule sur le RPC ; null si le réseau ne répond pas ou n'est pas pris en charge.
 */
import type { ChainAdapter } from '../src/domain/chains/types';
import { SOL_BASE_FEE, BTC_TYPICAL_VBYTES } from '../src/domain/chains/gasReserve';
import { CU_SOL_TRANSFER } from '../src/domain/chains/solPriority';

/** Gas d'un transfert de natif sur EVM. */
export const EVM_TRANSFER_GAS = 21_000n;

/** Pur : frais EVM d'un transfert (prix max EIP-1559, sinon prix legacy). */
export function evmTransferFee(fee: { maxFeePerGas: bigint | null; gasPrice: bigint | null }): bigint | null {
  const p = fee.maxFeePerGas ?? fee.gasPrice;
  return p && p > 0n ? p * EVM_TRANSFER_GAS : null;
}

/** Pur : frais Solana d'un transfert (frais de base + priorité médiane récente). */
export function solanaTransferFee(prioFees: number[]): bigint {
  const sorted = prioFees.filter((f) => Number.isFinite(f) && f >= 0).sort((a, b) => a - b);
  const median = sorted.length ? sorted[Math.floor(sorted.length / 2)] : 0;
  return SOL_BASE_FEE + (BigInt(Math.round(median)) * BigInt(CU_SOL_TRANSFER)) / 1_000_000n;
}

export async function estimateTransferFee(adapter: ChainAdapter): Promise<bigint | null> {
  const fam = adapter.config.family;
  if (fam === 'evm') {
    const evm = adapter as unknown as { getFeeData: () => Promise<{ maxFeePerGas: bigint | null; gasPrice: bigint | null }> };
    return evmTransferFee(await evm.getFeeData());
  }
  if (fam === 'solana') {
    const sol = adapter as unknown as { rpc: <T>(m: string, p: unknown[]) => Promise<T> };
    const res = await sol.rpc<{ prioritizationFee?: number }[]>('getRecentPrioritizationFees', [[]]);
    return solanaTransferFee((res ?? []).map((x) => Number(x?.prioritizationFee ?? 0)));
  }
  if (fam === 'bitcoin') {
    const btc = adapter as unknown as { getFeeRates?: () => Promise<{ normal: number }> };
    if (typeof btc.getFeeRates !== 'function') return null;
    const r = await btc.getFeeRates();
    return BigInt(Math.max(1, Math.ceil(r.normal))) * BTC_TYPICAL_VBYTES;
  }
  return null;
}
