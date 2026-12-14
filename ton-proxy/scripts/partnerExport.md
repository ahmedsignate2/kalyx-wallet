# D1 export for the partner agreement statement

Database `kalyx-referral` (`698065e6-48f9-4039-9b33-307d0b81ede7`). Four queries, one per table of the `export.json` file read by `partnerChain.ts`:

```sql
-- deal: the enrolled agreement (startMs = enrolled_at, endMs = enrolled_at + 30 days)
SELECT partner, device, enrolled_at, share_bps, cap_cents FROM partner_deals WHERE status = 'used';

-- links: every referral link
SELECT address, referrer, device, created_at FROM ref_links;

-- wallets: Solana addresses linked to EVM addresses (proven by both keys)
SELECT sol, ref FROM ref_wallets;

-- partnerDevices: the partner's devices (ref_devices) + the enrollment device
SELECT device FROM ref_devices WHERE address = '<partner address>';

-- swaps: swaps recorded by the relay (optional, gives the applied rate)
SELECT tx, applied_bps FROM ref_swaps;
```

Run: `node --experimental-strip-types scripts/partnerChain.ts export.json output.json`

The statement only counts what ARRIVED in the fee wallet (USDC / USDT), in the referred user's transaction. Everything else
(fee in SOL / ETH, unsupported network, swap missing from the chain) is listed as "to check by hand" and never counted.
