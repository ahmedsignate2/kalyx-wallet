# Kalyx — Design & product bible

> Source of truth for everything visual and product-related. The VALUES (colors, type,
> grid, radii, springs, haptics) live in `ui/tokens.ts`; this document explains the
> WHY and the rules. If a decision isn't here, make it, then add it.
> Updated: 2026-09-11 (Phase 0 rename + Phase 1 tokens delivered).

## 0. What we aim for
Total consistency · one unforgettable moment (the nova's light) · visible trust
(every signature explained and simulated) · perceived speed (cache, < 100 ms).
Golden rule: if an element serves neither understanding nor trust, remove it.

## 1. Name
**Kalyx Wallet** (Nova Wallet already exists, in the Polkadot ecosystem). Identifier
`com.kalyx.wallet`, scheme `kalyx://`, EAS slug `kalyx-wallet`. The "nova" concept
(starlight) stays; only the word changes.

## 2. Identity — see `ui/tokens.ts`
- Bluish space ink + warm/cool white light. Only one thing glows: the halo.
- No purple, royal blue, orange or acid green. No decorative gradients (only the halo).
- Zero shadows: depth comes from surfaces (Night → Orbit → Twilight).
- General Sans, a single family. Tabular figures on every amount.
- 4-pt grid, screen margin 20, token row 64, touch target ≥ 48.
- Hierarchical radii: chip 8 · input 12 · primary button 18 (h 56) · container 22 · sheet 28.
- Balance LEFT-aligned (editorial; frees the right side for the halo).
- Icons: Phosphor regular (fill = active tab) + 4 custom icons (Send, Receive, Swap, Sign). Zero emoji.
- Address glyph: a unique star derived from the hash (Skia) — visual check against address poisoning.

## 3. Motion
- Every animation answers an action. Only one ambient animation per screen (the halo).
- Springs: Snappy (20/400) presses · Standard (22/220) sheets, nav · Soft (26/120) halo.
- Press = scale 0.96, never opacity. Fades 150 ms. "Reduce motion" respected.
- Three signature moments: living halo (home, 6 s cycle, follows the time of day) · rolling
  balance digits · the burst (hold 1.2 s to send → biometrics → 40 particles, 700 ms).
- Haptics: see `hapticFor` in the tokens.

## 4. Screens (5 states each: loading, normal, empty, error, offline)
Aggregated multi-chain home · Token detail (shared element) · Send in 4 steps (poisoning
detection, custom keypad, simulated summary, hold to send, tracking) · Receive ·
Swap/Bridge · Humanized activity · **Signing modal** (who is asking / what will happen /
simulation / risk level / collapsed details) · Security center · Onboarding · Lock · Settings.

## 5. Visible security
Simulation (`alchemy_simulateAssetChanges`, Tenderly as fallback) · GoPlus (contracts, tokens) ·
WalletConnect Verify (domain) · Keystore + biometrics · FLAG_SECURE · no secrets in logs ·
app blurred in recents. Every decoding (SIWE, Permit, approvals, setApprovalForAll) is tested.

## 6. Writing
Informal "you", short sentences, the same word from button to result ("Send" → "Sent").
No "Success!", "Oops" or exclamation marks. An error says what happened and what to do.

## 7. Performance
Cold start < 2 s · home < 300 ms (cache) · 60 fps · touch < 100 ms. Hermes, FlashList, MMKV,
persisted TanStack Query, cached images, fine-grained selectors, on-demand screens. Measured with Flashlight.

## 8. Accessibility
AA contrast · screen-reader labels · system text size respected · `Intl.NumberFormat` per language ·
FR/EN/DE tests on every screen · RTL (`I18nManager`).

## 9. Components (to build, each in all its states, two themes)
Button (4 variants), IconButton, HoldButton, ListRow, TokenRow, TokenIcon, AddressGlyph,
AmountDisplay (rolling digits), AmountKeypad, Input, SegmentedControl, Chip, Risk badge,
Sheet (@gorhom/bottom-sheet), Toast, Skeleton, Chart, EmptyState, Halo.

## 10. Visual stack
reanimated 3 · gesture-handler · @shopify/react-native-skia · @gorhom/bottom-sheet ·
@shopify/flash-list · expo-haptics · phosphor-react-native · rive-react-native · react-native-mmkv ·
react-native-keychain.

## 11. Method
One screen at a time: spec → build → capture → critique → green checklist
(dark/light · FR/EN/DE · 360 dp · 5 states · haptics · reduce motion · 60 fps ·
screen reader · tests).

## 12. Roadmap
- [x] **0 — Direction**: name (Kalyx), colors/type (tokens). [ ] glyph prototype.
- [x] **1 — Foundations**: `ui/tokens.ts`, rebased `ui/theme.ts`, embedded General Sans,
      Phosphor (`ui/icon.tsx`), `ui/kit/` kit (Pressable, Text, Button ×4, IconButton, HoldButton,
      Surface/Divider, ListRow/TokenRow, monogram TokenIcon, AddressGlyph, rolling
      AmountDisplay, Chip/RiskBadge, SegmentedControl, Input, Skeleton, EmptyState, static Halo).
      [ ] 4 custom icons · [ ] Skia (breathing halo, particles, chart) → native rebuild.
- [x] **2 — Home** (2026-09-11): `app/home.tsx` on `lib/portfolio/` (aggregated multi-chain
      natives + Alchemy ERC-20 + SPL, AsyncStorage cache → instant display then silent
      refresh), balance on the left + halo on the right, rolling digits, daily P&L, value chart
      (Σ amounts × CoinGecko history, 5 periods, scrub + haptics), Receive/Send/Swap,
      Tokens (small balances collapsed, spam filtered) · NFT · Activity, hold = hide.
      [ ] breathing halo + morphing chart (Skia, rebuild) · [ ] "star" pull-to-refresh.
- [x] **3 — Send / Receive** (2026-09-11): `app/send.tsx` in 4 steps (StepBar) —
      recipient (paste/scan/ENS/recents/contacts, glyph, **blocking poisoning check**
      `detectPoisoning` tested, soft "never sent to" with the end in bold, contract detected),
      amount (custom keypad, currency/token toggle, Max − dynamic fees, missing gas in
      currency), summary in a Sheet (groups of 4, fees in currency + tiers, "your balance will go from
      A to B", **hold to send**), tracking (Sent → Included → Confirmed, notification).
      `app/receive.tsx`: QR ECL H + glyph in the center, groups of 4, hints, copy/share.
      [ ] the burst (40 Skia particles) · [ ] speed up/cancel.
- [x] **4 — Signing modal** (2026-09-11): `src/domain/tx/simulate.ts` (Alchemy
      `simulateAssetChanges` → "You lose / You receive", static calldata fallback, 3 tests),
      `src/domain/wc/explain.ts` (human sentence + risk + reasons for SIWE / message / Permit
      / approve / setApprovalForAll / simulated swap / unknown; 9 tests), `ui/SignSheet.tsx`
      (who is asking + Verify → red banner, what will happen, simulation, RiskBadge,
      collapsed details, Danger = Reject by default + hold 2 s, "Reduce to exact amount").
      Wired into WalletConnect AND the dApp browser (no more raw PIN field).
      [ ] Blockaid (pro option) · [ ] Solana simulation.
- [x] **5 — Swap / Bridge** (2026-09-11): `app/swap.tsx` on the kit — "You give / You receive",
      180° flip with Snappy spring, validity ring (30 s, paused during confirmation),
      route in one sentence ("Via Jupiter on Solana, about 5 seconds"), price impact
      > 3 % orange / > 10 % red + hold to confirm, slippage in a collapsed advanced
      setting, custom keypad, summary in a Sheet, `ui/BridgeProgress.tsx` (Departure → Bridge → Arrival
      via LI.FI status).
- [x] **6 — Activity + Security center** (2026-09-11): `src/domain/tx/humanize.ts`
      ("Sent 50 USDC to vitalik.eth", approvals, swaps, NFTs, explained failures, zero-value spam
      hidden, Today/Yesterday/date groups; 6 tests), `app/history.tsx` on the kit,
      `app/security.tsx` (score /5: verified phrase (`settings.backupVerified`, set by
      verify.tsx), biometrics, auto-lock, approvals with Revoke, WC sessions with
      Disconnect). Menu → Security opens the center.
- [x] **7 — Onboarding + lock** (2026-09-11): `welcome.tsx` (birth of the halo,
      Soft spring, 1.5 s, skippable with a tap, reduce motion respected), `backup.tsx`
      (2 numbered columns, words HIDDEN until the finger is held down, FLAG_SECURE,
      no copy, "Later" allowed), `verify.tsx` (3 words, sets `backupVerified`),
      `import.tsx` (live word-by-word BIP-39 validation, `unknownWords` tested), permanent
      banner on home + deferred verification from "Reveal phrase"
      (`/verify?then=security`). Lock: already compliant (auto bio, custom PIN, shake).
      AuroraBackground/ShineLogo removed (decorative).
- [ ] 8 — Polish.

## 13. "Made by an AI" checklist
No decorative gradients · no grey shadows · no uppercase labels · no emoji ·
no forgotten untranslated text · no "Success!" · no card per row · nothing sliding
for no reason · no icon outside Phosphor (+ 4 custom) · numbers formatted per language ·
no radius/spacing outside the tokens.

## 14. Inspirations
Phantom (flows) · Rainbow (personality) · Rabby (security) · Family (polish) · Revolut (amounts) · Linear (discipline).
