# TON (The Open Network) — what to know before writing a line

Preparatory document. No TON code is functional yet: there is only a skeleton
(`src/domain/chains/v2/TonAdapterV2.ts`) that refuses every operation and is
not registered anywhere.

This document exists because TON resembles none of the three chains already
supported, and three of its quirks LOSE FUNDS if they are discovered along the
way. Better to settle them first.

---

## 1. The structuring decision: which derivation?

TON uses ed25519, like Solana. But there are **two incompatible ways** to go
from a recovery phrase to a key, and they give DIFFERENT addresses for the same
phrase.

**a. Native TON derivation.** The phrase (24 words) goes through PBKDF2-SHA512
with the salt `TON default seed`, and the first 32 bytes of the result form the
ed25519 seed. There is no derivation path: one phrase gives ONE key.
This is what Tonkeeper, TonHub and the official wallet do. TON phrases
also have their own validity rule, distinct from BIP-39.

**b. SLIP-0010 on `m/44'/607'/…`.** Coin type 607 is TON. This is what
Ledger uses, and it fits seamlessly with what Kalyx already does for Solana.

**A consequence to accept, whatever the choice:** with (b), the TON address
Kalyx shows for a given phrase WILL NOT be the one Tonkeeper shows for the same
phrase. A user who imports their Tonkeeper phrase into Kalyx will see an empty
account and will rightly conclude that the wallet is broken.

**Recommendation: (a), native derivation.** A wallet that doesn't show the funds
of an imported phrase is unusable, however elegant its architecture. The cost is
a derivation branch unlike any other in `signerFromSeed` — and the fact that our
already-computed BIP-39 seed is useless here: we need the PHRASE, not the seed.
It's the only chain in this situation, and it reaches all the way up to
`deriveSigner` in `walletStore`.

> **DECIDED, THEN CORRECTED (09/26): Tonkeeper's rule, not (a) alone.**
>
> The recommendation above missed one fact: **every phrase Kalyx creates is
> BIP-39.** Re-read in Tonkeeper's code
> (`tonkeeper-web/packages/core/src/service/mnemonicService.ts`), the choice isn't
> made per wallet but per PHRASE:
>
> 1. valid TON phrase (`mnemonicValidate` from `@ton/crypto`) → native derivation;
> 2. otherwise a valid BIP-39 phrase → SLIP-0010 on **`m/44'/607'/0'`**, no passphrase;
> 3. otherwise, invalid.
>
> Applying native derivation to everything would have given, for every Kalyx phrase,
> a TON address different from Tonkeeper's: the empty wallet this paragraph wanted
> to avoid, the other way round. ORDER matters too: the TON check doesn't look at
> length, so a 12-word BIP-39 phrase can pass it (about once in 256) — Tonkeeper
> then derives it natively, and so do we.
>
> Implemented in `tonKeys.ts` (`resolveTonKey`). Validated against the five official
> `@ton/crypto` vectors, and against Tonkeeper's path function copied verbatim to
> produce the BIP-39 vectors. Two differences between our previous version and
> `@ton/crypto` were fixed along the way: it required 24 words (wrong), and didn't
> check that the words are in the list.
>
> **Consequence for import:** Tonkeeper phrases do NOT pass the BIP-39 check
> (none of the five official vectors does). The current import, which only accepts
> BIP-39, would reject them all.

---

## 2. The address is not derived from the key

On EVM, Bitcoin and Solana, the address is computed from the public key. **On
TON, it isn't.** A TON address is the hash of a contract's initial state:
`hash(code, data)`. The `code` is that of the chosen wallet contract, the
`data` contains the public key and a subwallet ID.

Direct consequence: **the same key gives different addresses depending on the
contract version.** The versions in circulation are v3R2, v4R2 and W5 (v5).

> **DECIDED: we create in W5 (`v5r1`), and read v4R2 and v3R2 on import.**
> W5 is Tonkeeper's `defaultWalletVersion` in all its apps (mobile, web,
> extension, desktop, Telegram mini-app): a Kalyx phrase imported into Tonkeeper
> finds the same address there. Tonkeeper also computes v3R1, v3R2, v4R2 and W5 beta
> addresses on import; we cover v4R2 and v3R2, where funds from pre-W5 wallets
> sit. v3R1 and W5 beta remain to be added if a real case comes up.
>
> On W5, the network goes into the `wallet_id` (`−239` mainnet, `−3` testnet): the
> testnet gives ANOTHER address, not just another spelling.

**Implemented** in `tonWallet.ts`. For the address, the contract code only enters
through its hash and depth (the `StateInit` cell references it without
containing it): two constants per version, taken from `@ton/core`. Checked on
nine keys × three versions against the addresses `@ton/ton` computes.

This breaks an implicit assumption in the rest of the code: `deriveAccount(seed, index)`
returns an address. On TON, the contract version will also be needed — and `index`
doesn't mean the same thing, the closest concept being the `subwallet_id`.

---

## 3. Bounceable addresses: the trap that costs funds

A TON address is written in base64url over 36 bytes: a flag byte, a workchain
byte, the 32 hash bytes, and two CRC bytes. **The flag carries a `bounceable`
flag.**

- **Bounceable** (`EQ…`): if the recipient contract doesn't exist or rejects
  the message, the funds COME BACK to the sender, minus fees.
- **Non-bounceable** (`UQ…`): the funds stay at the address even if the
  account isn't deployed yet.

The practical rule: send as **non-bounceable** to an undeployed wallet, as
**bounceable** to a contract. Getting it wrong one way bounces a payment;
the other way, it can send it into a contract that can't handle it.

So the same address is written two ways, and **both are valid**. An address
validator that only checked the CRC would let both through silently.
`prepareSend` will need to raise a `DESTINATION_NOT_WALLET` warning or
equivalent when the form doesn't match the recipient account's real state —
which means READING that state before sending.

There is also a testnet flag in that same byte. As with Bitcoin, a testnet
address must be rejected on mainnet.

---

## 4. The account must be deployed

A TON wallet only exists on-chain once its contract is deployed. The
first outgoing message must carry the `StateInit`, which costs a few
fractions of a TON.

Consequence: **you can't send from an account that has never received.**
And the `ACTIVATES_DESTINATION` warning, already planned in the v2 interface,
serves twice here — when deploying your own wallet, and when deploying the
recipient's jetton wallet.

---

## 5. `seqno` and `valid_until`

TON has no global nonce. Each wallet contract keeps a `seqno`, read through a
`get` method. A message carries a `valid_until`: past that moment, it is rejected.

This maps exactly to fields already present in the v2 interface:

| TON concept | v2 field |
|---|---|
| `valid_until` | `SendDraft.expiresAt` |
| `seqno` at preparation time | `BroadcastOutcome.opaque` |
| transfer comment | `SendRequest.memo` |

These three fields were added while migrating Solana and Bitcoin. They weren't
invented for TON, but they were waiting for it.

---

## 6. The memo is not optional

A TON transfer can carry a **comment**: a message body whose first 32 bits are
zero, followed by the UTF-8 text.

**Exchanges require it.** A TON deposit without the requested memo arrives at
the exchange's shared address without being attributed to an account, and
recovering it means a support ticket — when possible at all.

That's why `memo` was put in `SendRequest` from the start of the v2 design, and
why `ChainCapabilities.memo` exists. The send screen will need to show the field
when the capability is declared, and warn when it is empty for a destination that
looks like an exchange.

---

## 7. No fee tiers

TON fees aren't negotiated: the network computes them and takes them from the
amount attached to the message. There is no equivalent of gas price or sat/vB.

So `capabilities.feeTiers = false`, and the send screen won't show a speed
selector — which already works, since tiers have been governed by the
capability since the v2 migration.

For the same reason, **no speed-up or cancel**: a message not included before
its `valid_until` expires, and nothing is debited. It's the same situation as
Solana, and it maps to `TxState.expired`.

---

## 8. Jettons

TON tokens don't live in a central registry. Each holder has their own
**jetton wallet contract**, whose address is computed through a `get` method
(`get_wallet_address`) on the token's master contract.

A transfer means sending a message to YOUR jetton wallet, which forwards it to
the recipient's. Three consequences:

1. **Sending a jetton costs TON.** You must attach enough to pay for the message
   and its forwarding (`forward_ton_amount`). A jetton balance without TON can't
   be transferred — saying so beforehand is essential.
2. **The recipient's jetton wallet may not exist** and will be deployed along the
   way, at our expense. Hence `ACTIVATES_DESTINATION`.
3. The jetton wallet address must be RESOLVED on-chain before sending, exactly
   like the program of a Token-2022 mint on Solana.

---

## 9. Confirmation: no identifier before sending

The three current chains return a transaction identifier as soon as it is signed.
**TON doesn't.** An external message has no "transaction hash" in the usual
sense; we have the hash of the BOC sent, and the resulting transaction carries
its own identifier, known only after inclusion.

The two workable approaches:

- **Track the `seqno`**: if it increased, the message went through. Simple, but
  doesn't tell which transaction is ours if several go out.
- **Look up the transaction by message hash** among the account's recent
  transactions. More precise, chattier on the RPC side.

`BroadcastOutcome.txid` will need to carry the message hash, and `waitForTx` do
the matching. This isn't an implementation detail: it's the only way not to
fall back into "broadcast therefore successful", the assumption that showed
"sent" on Solana for a dropped transaction.

---

## 10. Dependencies and tooling

> **DECIDED (09/26): `@ton/core` 0.63.1 alone, pinned; `@ton/crypto` replaced.**
>
> On React Native, `@ton/crypto` loads its mobile variant, which requires the
> NATIVE module `react-native-fast-pbkdf2` at import: the build would have failed.
> Rather than one more native module (with no compatibility guarantee for RN 0.86)
> for a useless PBKDF2 — derivation goes through `@noble` —, `@ton/crypto` is replaced
> by `src/crypto/tonCoreCrypto.ts`, in `metro.config.js` AND `jest.config.js`.
> `@ton/core` only borrows three functions from it (`sha256_sync`, `sign`,
> `signVerify`); a test reads the installed `@ton/core` code and fails if a future
> version calls another one. `.npmrc` (`legacy-peer-deps`) stops npm from
> installing `@ton/crypto` automatically.
>
> Checked with a real Android and web bundle (temporary import, removed afterwards):
> our module is used, and neither `@ton/crypto`, `react-native-fast-pbkdf2`,
> tweetnacl nor jssha are in it. Cost: 106 KB raw for `@ton/core`, 11 KB
> for our TON code, contract code included. Jest loads `@ton/core` as
> CommonJS without transformation.
>
> Dependencies change: everything ships in the same build.


The official ecosystem is `@ton/core`, `@ton/crypto` and `@ton/ton`. Two points
to check BEFORE adding them:

1. **Module format.** `@scure/btc-signer` is pure ESM, which required adding a
   transformation in `jest.config.js`. If the TON packages are too, they'll need
   to be added to the same pattern — which is ANCHORED, and the anchoring is
   precisely what was missing the first time.
2. **The build.** A native dependency only exists after rebuilding the APK: ship
   it with a build.

---

## What v2 already provides, and what needs adding

**Ready:** `memo`, `expiresAt`, `BroadcastOutcome.opaque`, `activatesDestination`,
`TxState.expired`, declared capabilities, ed25519 signer, wiping via
`withSigner`.

**To add:**

| Need | Where |
|---|---|
| `ton` family | `ChainFamily` — done |
| Native TON derivation from the PHRASE | `signerFromSeed` isn't enough: it receives a seed, not the phrase |
| Wallet contract version in the config | `ChainConfig` |
| Address form (bounceable or not) in the draft | Probably one more `DraftWarning` |

The most costly point is derivation: it's the only chain where the
already-computed BIP-39 seed is useless, and it reaches up to `walletStore`.


---

## 12. Progress

**Done, pure, and validated against the ecosystem (09/26).**

- `tonKeys.ts` — phrase → key, with Tonkeeper's rule and order (§1).
- `tonMnemonic.ts` — native derivation and validity check, aligned with
  `@ton/crypto`: the five official vectors pass.
- `tonWallet.ts` — a key's address for W5, v4R2 and v3R2, mainnet and
  testnet (§2).
- `tonAddress.ts` — parsing and writing addresses. **Fixed:** writing
  added `==` at the end (50 characters instead of 48), which no wallet
  accepts; the tests never compared against a real address.
- `crypto/slip10.ts` — SLIP-0010 ed25519, now shared by Solana and TON.
- `tonTransfer.ts` — building and signing a transfer (external message,
  BOC) for W5, v4R2 and v3R2: deployment on first send, comment (including
  long ones), multiple recipients, testnet, sending the whole balance.
  **Identical byte for byte** to `@ton/ton` on seven reference cases produced
  with the REAL `@ton/crypto`. Refuses anything that would target another
  account or network: an initial state that doesn't give back the address, a key
  that isn't the account's, a testnet address on mainnet, a deadline in milliseconds.
- `tonWalletCode.ts` — code of the three contracts, checked against the hash used
  for addresses.
- **Import and signing (store)** — a Tonkeeper phrase is RECOGNIZED
  (`classifyRecoveryPhrase`) and opens a `tonPhrase` wallet, limited to TON:
  no EVM, Bitcoin or Solana address is derived from it, not at import, not at
  unlock, not when adding an account (refused), not on key export (refused).
  As long as no TON network is configured, import SAYS SO
  (`import.TON_NOT_YET`, 15 languages) instead of "invalid phrase"; it will open
  by itself once a TON configuration exists. BIP-39 wallets get their TON public
  key on account 0 (backfilled on unlock for older ones). `deriveSigner` derives
  TON from the PHRASE (`resolveTonKey`) and refuses to sign if the derived key
  isn't the one whose address is displayed. Covered by a full scenario on the
  real store (`lib/walletStoreTon.test.ts`, 13 steps, real encryption and derivations).

All vectors are in `tonkeeper-vectors.json`, with their provenance in
`tonKeys.test.ts`. None is computed by the code under test.

**REAL send on testnet (09/26) — end to end, with the adapter.**
Throwaway wallet (BIP-39 phrase generated and kept outside the repo), funded
by @testgiver_ton_bot, address `0QAHnB2FOTQY4Y7W7Yp33rvQz6fIEzZ8398pbTweyDrrEu_5`:

| Step | Result |
|---|---|
| Send 1 — undeployed account | deployment + transfer **confirmed in 3 s**; the account becomes `wallet v5 r1`, seqno 1 |
| Send 2 — active account | **confirmed in 6 s**, seqno 2, fees estimated by the node |
| History | both sends with their comments, and the receipts |

Tracking found each transaction by its normalized hash, and read its phases.
The whole path — BIP-39 derivation → TON key → W5 address → preparation
→ signing → BOC → broadcast → tracking → history — works on-chain.

**Checked in the real Tonkeeper (09/26).** The public 24-word BIP-39 test phrase
(`abandon` × 23 then `art`), imported into Tonkeeper, shows in W5
`UQC020bHeiUqqyw8BB4EttblmRidKkT_hnINJ-8rZCP0L1Dw` — exactly the address in the
vectors file. That's the confirmation this document required before going
further. (A phrase everyone knows: never send funds to it.)

**Still to do, in order.**

1. ~~**Reading the chain** (adapter)~~ — done, on TON Center (09/26):
   `TonAdapterV2` reads the account state (active / undeployed / contract), the balance,
   the seqno and the contract version; prepares (bounce according to Tonkeeper's
   rule, re-read in its code: `UQ…` never bounces, otherwise bounce iff the
   recipient is active), signs (version found by comparing the sending address
   with the key's addresses: a signer that doesn't own it signs nothing; deadline
   set AT SIGNING), broadcasts, and tracks the transaction by its
   NORMALIZED hash (TEP-467) — computation checked against the `hash_norm` that TON
   Center indexes for a real transaction. Tracking reads the phases: with
   `IGNORE_ERRORS`, a send without funds is SKIPPED silently and the phase claims
   success; `skipped_actions` gives it away. Still NOT registered.
   Response shapes observed live, not assumed (`tonCenter.ts`).
   **Fees:** the node's `estimateFee` + a CAUTIOUS 0.001 TON margin per
   recipient; first send: a fixed 0.01 TON (estimation would require the public
   key, which preparation doesn't have). Measured on our real sends (testnet):
   the node's estimate was accurate to within 0.1 % (526,870 nanotons actual);
   deployment cost 0.001 TON. The margin covers what can't be measured without
   sending on mainnet, where forwarding costs about eight times more. A first
   version of this text claimed the node "omits forwarding": that wasn't
   established. **Warning, checked:** `estimateFee` also accepts a body with a
   WRONG seqno — a successful estimate does NOT prove a message is correct.
   Message correctness rests on byte-for-byte identity with `@ton/ton`
   (the adapter reproduces the reference transfer end to end), and on a real
   send on testnet.
   Along the way, `isValidTonAddress` rejected `UQ…`/`EQ…` spellings and raw
   addresses on testnet: on TON, an address's bytes are the same on both
   networks; only the "testnet address on mainnet" rejection protects anything.
   It's the only one left.
   > **DECIDED (09/26):** keyless TON Center for development and testing (each
   > device has its own limit). In production, a Cloudflare Worker proxy —
   > the key stays server-side, never in an `EXPO_PUBLIC_` shared by all
   > users — in front of **TonAPI** (tonapi.io), which simplifies history
   > and jettons.
2. ~~Importing TON phrases~~ and ~~signer from the phrase~~ — done (above).
3. **Open question — accounts with index > 0 on TON.** Today, only account 0
   of a BIP-39 phrase has TON: it's the only key Tonkeeper derives for it, so the
   only one we guarantee identical. For the following accounts, two paths: W5
   subwallets of the SAME key (number = account index), which Tonkeeper can
   display; or `m/44'/607'/i'`, which no other wallet would show. The first is
   the most promising, to check in Tonkeeper before choosing.
   > **Checked in the code (09/26):** an outside answer claimed Tonkeeper
   > increments `m/44'/607'/i'` for a BIP-39 phrase's secondary accounts.
   > That's false: in all of `tonkeeper-web`, the ONLY TON path is the constant
   > `TON_DERIVATION_PATH = "m/44'/607'/0'"`, with no index. Tonkeeper's
   > multiple accounts go through another mechanism ("MAM", `TonKeychainRoot`).
   > Following that answer would have given accounts 2 and 3 addresses that
   > Tonkeeper never shows. Decision unchanged: TON on account 0 only.
4. ~~Registering the adapter and its configuration~~ — **done on testnet
   (09/26).** `TON_TESTNET` (`ton-testnet`, keyless TON Center, Tonscan
   explorer) is in `ALL_CHAINS`; TON is registered in both registries —
   in v1 through `TonChainAdapter`, READ ONLY (balance, history: the portfolio
   and history still read through `getAdapter`), sending going through v2.
   Mainnet: **enabled on 09/27** (`TON`, Tonscan explorer, CoinGecko price
   `the-open-network`), once TonAPI was in place and the path validated on a phone.

   What had to be fixed so that TON never falls back to EVM anywhere:
   - **A single address function, `lib/accountAddress.ts`.** The
     `solana ? … : bitcoin ? … : evm` ternary was copied into a dozen screens;
     with TON, each one silently took the EVM address — the send would have
     gone from the EVM address, the portfolio would have queried TON Center with
     it, Receive would have shown it as a TON address. Exhaustive `switch`, no
     default case: a forgotten family doesn't compile.
   - **Types that hid TON.** The send screen FORCED the family
     (`as RecipientFamily`, frozen at three): its branches fell back to
     Bitcoin without error — validating a TON address followed the Bitcoin
     rule. `AddressFamily` ignored TON: every TON address in the contact book
     was "invalid". Widened, and the compiler found the rest.
   - The send simulation divided everything that is neither EVM nor Solana by 10^8
     (Bitcoin): a TON amount would have looked ten times too large.
   - The fee reserve was 0 for TON: "Max" would have tried to send the whole
     balance, leaving nothing for fees.
   - A **comment** field when sending, as soon as the chain declares `memo` (TON, and
     Solana, which already handled it); post-send tracking through the v2 adapter.
   - Receive: TON texts (no longer Bitcoin's, which were the default).
   - Networks: the old "TON not available yet" panel had become wrong;
     replaced by "TON — testnet", with a button to show testnets.

   Checked: Android and web bundles built with TON active (the `@ton/crypto`
   substitute module finally used by Metro), no error when starting the web
   export — the registry instantiates the TON adapter there.
   **TRAP:** the v1 registry (`chains/registry.ts`) instantiates an adapter for
   EVERY configuration in `ALL_CHAINS` when the module loads, and throws on an
   unknown family. Adding a TON configuration without handling `'ton'` in
   `createAdapter` crashes the app AT STARTUP. (`toAccount` and
   `setActiveWallet` already read the configuration without an adapter.)

---

## 13. TonAPI, through the Kalyx proxy (09/27)

`ton-proxy/` (Cloudflare Worker, deployed) keeps the TonAPI key and only opens ten
routes. The app uses it as its PRIMARY provider (`tonApi.ts`, `tonProxy.ts`),
and each read falls back to TON Center if TonAPI fails.

What it brings, checked live through the Worker:
- **Exact fees** through emulation (`event.extra`, zero signature accepted):
  0.000372 TON measured on a real wallet, instead of the cautious estimate.
  The first send from an undeployed account stays estimated (emulation would
  require the initial state, hence the public key).
- **`memo_required`**: the `MEMO_REQUIRED` warning (blocking) when an exchange
  requires a comment and it is empty.
- **History as actions.** Two traps found on a real account: a bounceable deposit
  received before deployment is SENT BACK automatically — it's not a send, it's
  shown as a net receipt marked `BOUNCE`; and `ext_msg_hash` is exactly the
  normalized hash a send returns, so tracking finds the transaction directly.
- **Balance**: a JSON NUMBER at TonAPI — read from the raw text, otherwise rounded
  beyond 2^53 nanotons.

Mainnet enabled on 09/27.

## 14. Jettons (09/27)

Reading, sending and history of TEP-74 jettons (`tonJettons.ts`, `TonAdapterV2`).

- **Reading**: `/v2/accounts/{a}/jettons?currencies=…` gives, for each token,
  OUR jetton wallet (no more need for `get_wallet_address`), the price in the
  user's currency and a verification status.
- **The symbol proves nothing.** Seen on the USD₮ master account: a fake
  blacklisted "USD₮" next to the real one, and an unverified "Tethe USD / USDT-GARN"
  received unrequested. Rule: `blacklist` excluded everywhere; `none` hidden,
  valueless, never shown as received in history; only `whitelist` counts in the total.
- **Transfer**: `transfer#0f8a7ea5` sent to our jetton wallet, with 0.05 TON for
  gas (Tonkeeper's value; the excess comes back via `response_destination`) and
  `forward_ton_amount = 1` nanoton so the recipient receives the notification — and
  the comment, essential for exchange deposits. The body is compared BIT FOR BIT
  with 9 real USD₮ transfers (`ton-jetton-transfer-vectors.json`).
- **Proof on mainnet**: TonAPI emulation of a transfer of 1 unit of USD₮
  prepared by the adapter from a real W5 wallet — `JettonTransfer ok`, 0.0022 TON
  net fees.
- **Required comment**: `MEMO_REQUIRED` was computed but never shown.
  `sendDraft` now blocks the send (translated error `errMemoRequired`),
  for TON as for jettons.
- **Images**: TonAPI serves signed WebP; converted to PNG via `wsrv.nl`.
- Web app: no jetton sending (signing by phone doesn't cover TON).

Jetton fees: the screen shows the emulated cost (send to self) and separately
requires the 0.05 TON attached.

## 15. NFTs and `.ton` names (09/27)

- **NFTs**: `/v2/accounts/{a}/nfts` (route added to the proxy, 60 s cache). On the
  account checked, HALF the NFTs are scams ("1,000,000 NOT Voucher",
  "6,515 USDT Bonus"…): excluded by `trust: blacklist` or by having no
  collection. A `.ton` domain is always kept (TON DNS collection). Explorer
  link: `tonscan.org/nft/{address}`.
- **Names**: `/v2/dns/{name}/resolve` (route added, 60 s cache, lowercase names
  only). Send accepts "kalyx.ton" like ENS on EVM; the address is returned in
  friendly NON-bounceable form.
- **The proxy must be redeployed** for these two routes (`npx wrangler deploy`
  in `ton-proxy/`): without them, TON NFTs stay empty and a `.ton` name is
  "not found", without breaking anything else.

## 16. TON Connect v2 (09/27)

Connecting to TON dApps (STON.fi, DeDust, Telegram mini-apps), in three layers.

- **Protocol** (`src/domain/tonconnect/`), each piece checked against its
  reference:
  - `sessionCrypto`: crypto_box rebuilt with @noble — identical byte
    for byte to tweetnacl (`nacl-box-vectors.json`);
  - `connectLink`: universal links, `tc://`, Telegram (the SDK's re-encoding
    reversed); the response bridge is that of the wallet whose QR the dApp showed
    (official list, `wallets-bridges.json`); a manifest is refused if it isn't
    hosted on the domain it declares;
  - `tonProof`: the same signed bytes as Tonkeeper; a `walletStateInit` that
    gives back the address;
  - `requests`: `sendTransaction` checked (deadline, network, sender,
    friendly addresses, ≤ 4 messages, readable content);
  - `sse`: stream reader, matched to TonAPI's real bridge.
- **App** (`lib/tonconnect/`): SSE bridge over XMLHttpRequest (no EventSource
  in React Native), one connection per bridge; sessions in encrypted storage;
  a request queue. End-to-end test against a fake dApp (`store.test.ts`).
- **Screens** (`ui/TonConnectHost.tsx`): the transaction is shown by what it
  DOES — TonAPI emulation: TON, jettons and NFTs going out, balance being emptied,
  predictable failure (button disabled). The PIN is required for everything.
- **Entry points**: scan a dApp's TON Connect QR, or paste the link into the
  WalletConnect screen, which also lists connected TON apps.

Not yet: `signData`, structured items (`items`), the `tc://` deep link opened
from another app (native scheme: new APK), and listing Kalyx in the official
wallet list (to appear in dApps' wallet picker).

Remaining: staking, encrypted comments, changing the wallet version, NFT sending.

## 17. NFT sending and Tonstakers staking (09/27)

- **NFTs**: `transfer#5fcc3d14` (TEP-62) to the NFT item, 0.05 TON of gas;
  body identical bit for bit to 13 real transfers. Recipient: address
  or .ton name. Emulated on mainnet (real domain, success).
- **Tonstakers liquid staking** (official `tonstakers-sdk`):
  - deposit to the pool `EQCkWxfy…-vqR`: `stake#47d54391 query_id partner`, amount
    + 1 TON reserve (returned); partner code 0;
  - withdrawal: `burn#595f07bc` to our tsTON wallet, 1.05 TON attached;
    standard / instant (fill_or_kill) / best rate (wait_till_round_end) modes;
  - 12 real deposits and 9 real withdrawals reproduced bit for bit
    (`tonstakers-vectors.json`); a 1 TON deposit and a tsTON withdrawal emulated
    successfully on mainnet (0.0136 and 0.0018 TON net fees);
  - APY, minimum and tsTON contract: `/v2/staking/pool/{pool}`; tsTON value:
    `/v2/rates?tokens=<master>&currencies=ton` (1 tsTON ≈ 1.16 TON on
    09/27). **Two routes added to the proxy: redeploy it**, otherwise the
    Staking card stays hidden.


## 18. TON Connect JS bridge in the built-in browser (09/28)

Like Tonkeeper or MyTonWallet, Kalyx's browser injects `window.kalyx.tonconnect`
into every page (TON Connect "JS bridge" specification). The site's SDK
discovers it by scanning `window` (it requires a complete `walletInfo`: `name`,
`app_name`, `image`, `about_url`, `platforms`) and, seeing `isWalletBrowser`,
asks the wallet to connect directly: no QR, no wallet picker.

- `src/domain/tonconnect/jsBridge.ts`: injected script, message reading,
  validation, page ↔ manifest rule;
- `lib/tonconnect/store.ts`: a `js` transport next to the HTTP bridge. Same
  approval windows, same `ton_proof`, same simulation; `js:<host>` sessions
  persisted, so `restoreConnection` reconnects the page without asking again;
- `app/(tabs)/browser.tsx`: injection and message routing; a response is only
  executed if the open page is still the one that asked.

A rule added compared with the HTTP bridge: the page must belong to the domain
the manifest declares (same host or a subdomain). The HTTP bridge only sees the
manifest; here we see the real page, and without this rule a booby-trapped site
would obtain a `ton_proof` valid at STON.fi.

Test: `lib/tonconnect/jsBridge.test.ts` (discovery by the SDK, connection with
verified proof, resumption, transaction, rejection of an impersonating page,
disconnection).
