# Coverage by chain — EVM, Bitcoin, Solana

> TON (one of the 64 main networks) has its own page: [10-TON.md](10-TON.md).

**Why this document.** When asked "is it complete?", I answered "yes, except…" three
times, then found more gaps with each new search. The problem wasn't the gaps, it was
the method: I was auditing at random, so I was answering at random. This document lists
the ENTIRE SURFACE, capability by capability and chain by chain. An empty cell is a
known gap, not an oversight that will resurface at the next review.

It is updated with the code. A capability added without its row here is one less
thing checked the next time the question is asked.

Legend:
- **OK** — implemented and covered by tests.
- **OK (untested)** — implemented, but no test covers it.
- **Absent (by choice)** — deliberately absent, with the reason.
- **MISSING** — a real, unaddressed gap.
- **n/a** — the concept doesn't exist on this chain.

---

## 1. Accounts and reading

| Capability | EVM | Bitcoin | Solana |
|---|---|---|---|
| HD derivation | OK (BIP-44) | OK (BIP-84, P2WPKH) | OK (SLIP-0010 ed25519) |
| Native balance | OK | OK | OK |
| Token balances | OK (Alchemy + known list) | n/a | OK (BOTH programs, including Token-2022) |
| Native history | OK | OK | OK |
| Token history | OK | n/a | OK (`pre/postTokenBalances`, swaps labeled) |
| NFTs | OK (Alchemy) | Absent (by choice) — ordinals need separate indexing | MISSING |
| Address validation | OK (EIP-55, mixed case rejected) | OK (P2PKH, P2SH, P2WPKH, P2WSH, P2TR) | OK (32 bytes + curve point) |

## 2. Sending

| Capability | EVM | Bitcoin | Solana |
|---|---|---|---|
| Native send | OK (1559 **and** legacy) | OK (to all 4 formats) | OK |
| Token send | OK (ERC-20) | n/a | OK (SPL **and** Token-2022) |
| Estimated gas limit | OK | n/a (UTXO model) | Absent (by choice) — fixed budget, kept tight |
| Fee tiers | OK (3) | OK (3) | OK (priority at the 75th percentile) |
| Fees charged by the token | n/a | n/a | OK (Token-2022 extension, shown) |
| Dust threshold | n/a | OK (per output type) | n/a |
| Reserve for "send all" | OK | OK | OK |
| Recipient warning | OK (contract, poisoning, never used) | OK (poisoning) | OK (PDA / token account) |
| Simulation before signing | OK | **MISSING** — no simple UTXO equivalent | OK (Helius, if a key is present) |

## 3. After sending

| Capability | EVM | Bitcoin | Solana |
|---|---|---|---|
| Confirmation tracking | OK | OK | OK (`confirmSignature`, expiry detected) |
| Speed up | OK (same nonce, +20 %) | OK (RBF, BIP-125) | n/a — a transaction not included expires, nothing is debited |
| Cancel | OK (nonce to self) | OK (RBF to self) — *available on the v2 adapter* | n/a |
| Telling "failed" from "expired" | OK | OK | OK (`TX_FAILED` / `TX_EXPIRED`) |

## 4. dApps and signing

| Capability | EVM | Bitcoin | Solana |
|---|---|---|---|
| Message signing | OK (`personal_sign`, `eth_sign`) | OK (BIP-137 **and** BIP-322) | OK (`solana_signMessage`) |
| Typed data | OK (`eth_signTypedData_v4`) | n/a | n/a |
| Transaction signing | OK (`eth_sendTransaction`) | OK (PSBT) | OK (single and batch) |
| Network switching | OK (`wallet_switchEthereumChain`, `wallet_addEthereumChain`) | n/a | n/a |
| Built-in dApp browser | OK | Absent (by choice) | OK |

## 5. Cross-cutting

| Capability | EVM | Bitcoin | Solana |
|---|---|---|---|
| Payment URI | OK (EIP-681) | OK (BIP-21, `req-` respected) | OK (full Solana Pay: `reference`, `label`, `message`, `memo`, transaction requests) |
| Deep link + universal link | OK | OK | OK |
| Custom networks | OK | Absent (by choice) — see §23, testnet addresses are rejected | OK (personal RPC) |
| Swap | OK | **MISSING** — no UTXO aggregator connected | OK |
| Earn | OK | Absent (by choice) | Partial |

---

## What remains, ranked

**Real gaps, by impact:**

1. **Bitcoin swaps.** No UTXO aggregator is connected. This is an external
   integration, not a gap in our architecture.
3. **Solana NFTs.** Tokens are read, NFTs are not.
4. **Bitcoin simulation.** There is no simple equivalent of `eth_call` on a
   UTXO model; the checks (dust, balance, fees, address format) are done
   before signing, which covers most of the risk.

**Resolved since:** Solana Pay was so incomplete it was unusable for
commerce. `reference` was simply IGNORED — yet it is the only way for a
merchant to find the transaction among those arriving at their address, so
their terminal stayed on "pending" even though the funds had left. And the spec
allows it to repeat, which the request parser overwrote. `label`, `message` and
`memo` were ignored on Solana even though they were read for Bitcoin. TRANSACTION
requests (`solana:https://…`), half of the spec, returned "QR not recognized".

**Resolved since:** the confirmation NOTIFICATION on Bitcoin and Solana.
`lib/txWatch` only tracked EVM, because v1 only had `waitForTx` there: a Bitcoin
or Solana send was never confirmed; the user saw "sent" and nothing afterwards,
whatever happened to their transaction. v2 makes `waitForTx` mandatory on all three
and tells the outcomes apart — confirmed, failed (included then rejected, fees paid),
dropped (never included, funds untouched).

**Resolved since:** Bitcoin cancellation. It exists on `BitcoinAdapterV2` —
the same RBF mechanism as speeding up, but sending the funds back to yourself,
which spends the same inputs and voids the original. It will be visible
in the interface once v2 is wired in.

**What is NOT a gap, and should no longer be searched for:**

- No Bitcoin NFTs (ordinals): separate indexing, out of scope.
- No Solana cancellation: a transaction that isn't included expires on its own
  and debits nothing. Cancelling makes no sense.
- No estimated gas limit on Solana: the compute-unit budget is fixed and kept
  tight, because priority fees are paid on the REQUESTED limit, not the
  consumed one.

**A limit no test will lift:** none of this has been run against a real
network. The tests mock the network. One real end-to-end BTC send,
of a small amount, is worth more than fifty more tests.

---

## Known, accepted limitations

**53 domain error messages are HARD-CODED in French.** Every
`new WalletError(code, 'message')` in `src/domain` carries a text, and that text
reaches the user through toasts (`toast.error(t('sendFailed'), e.message)`).
A user in English therefore sees "Adresse Bitcoin invalide" or "Solde
Bitcoin insuffisant (frais inclus)".

The error code itself is well structured: the fix is to translate from
`e.code` in the screens instead of showing `e.message`, and to reduce
the message to a diagnostic aid. This isn't a design flaw but interface
debt, systemic and older than all this work. **Not addressed.**

**The EVM private key passes through a string.** `ethers` exposes its
signing via `new Wallet(privateKeyHex)`, which forces us to rebuild a
hex string from the bytes. A JavaScript string is IMMUTABLE:
`wipeSigner` zeroes the original `Uint8Array`, but the hex copy
stays in memory until garbage collection.

This is a limitation of `ethers`, not of the design — and it already existed before v2,
where the key travelled as hex end to end. v2 shrinks the window:
the string is only built at signing time, and not carried around.

Working around it would mean signing by hand with `@noble/curves` instead
of using `Wallet` — so reimplementing RLP encoding and the serialization
of type 0 and type 2 transactions. In-house signing code, which is
exactly where a mistake costs the most, to close a window
measured in milliseconds on a device that is already unlocked. **Not adopted**
for now; to reconsider if the rest of the surface tightens.

Solana, Bitcoin and TON are not affected: `@noble/curves` and
`@scure/btc-signer` sign bytes directly. Their signing paths —
send, message, PSBT, dApp transaction — all go through `withSigner`, so the
key is wiped after use, on success or failure.

**Two EVM paths remain outside the wipe cycle** for the same reason:
`signMessage` (personal_sign) and `signTypedData`. They receive a hex
key from `revealEvmSigningKey` and hand it to `ethers`. Routing them through
v2 would change nothing — ethers would rebuild the string — and
`signMessage` would lose a nuance that matters: `personal_sign` on
hex data must sign the DECODED BYTES, not the text of the
hex, a distinction the v2 signature (`message: string`) doesn't carry.
Migrating them on principle alone would break signatures that dApps
verify. **Left on v1, deliberately.**

---

## Status of the migration to `ChainAdapterV2`

The v1 interface was modeled on EVM: Bitcoin and Solana threw
`NOT_SUPPORTED` on three methods and used custom methods, which
forced `walletStore` and the screens to branch on `instanceof`. v2 sets up
a typed pipeline — prepare, sign, broadcast, confirm — with an opaque
per-chain payload and declared capabilities.

**Migrated, and called by the app:**

| Path | Status |
|---|---|
| Native coin send (3 chains) | v2 — a single `sendDraft` |
| Token send (ERC-20, SPL, Token-2022) | v2 — same path |
| Speed up / cancel | v2, governed by capabilities |
| Confirmation tracking | v2 — all three chains, outcomes distinguished |
| On-screen fee tiers | v2 — `quoteFees`, real UTXO selection for BTC |
| Bitcoin message signing (BIP-137 / BIP-322) | v2 |
| Solana signing (transaction, message) | v2 for derivation and wiping |
| Bitcoin PSBT signing | v2 for derivation and wiping |

**Left on v1, with the reason:**

| Path | Why |
|---|---|
| Swap | Chain-specific operation, absent from the v2 interface |
| Raw dApp transaction (`eth_sendTransaction`) | Purely EVM concept |
| ERC-20 approvals, earn, `isContract` | Purely EVM concepts |
| `signMessage` (personal_sign), `signTypedData` | Hex key imposed by ethers; and `personal_sign` on hex data must sign the DECODED bytes, a nuance the v2 signature doesn't carry |

These remaining `instanceof` checks are NOT forgotten branching: they are
operations that only exist on one chain. Inventing generic capabilities
to cover them would make the interface vaguer, not more accurate.

**What the migration surfaced, and was worth it for:**

1. `BroadcastOutcome.opaque` — Solana reasons in block height, not
   wall-clock time; without this marker, waiting ended with a plain timeout.
2. `PendingRef.opaque` — a Bitcoin replacement must reuse the same
   inputs, and spent UTXOs can't be recovered after the fact.

Both were found while migrating the second and third chains. Migrating
all three at once would have surfaced them afterwards, on three adapters
already written.

**What no test guarantees:** the app's send path went from code proven
in production to new code, verified only against a mocked network.
One real send per chain, of a tiny amount, is still required
before the migration can be considered done.
