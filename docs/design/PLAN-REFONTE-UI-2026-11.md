# Kalyx interface redesign plan

Version of November 30, 2026. No code was changed for this plan.

## 1. How this plan was made

1. The app's real code (commit `1920ca3`, branch `main`) was run in a browser at Pixel 7 size. An empty test wallet was created.
2. 60 captures were taken: 45 pages in dark theme and 6 main pages in light theme, with a list of every clickable element on each page (label, width, height).
3. 10 independent experts received the same captures, the same brief and read access to the code. None saw the others' opinions.

| # | Role | Model | Score |
|---|---|---|---|
| 1 | Product / UX director | Opus | 6/10 |
| 2 | Wallet security expert | Opus | 7/10 |
| 3 | Senior React Native engineer | Opus | 6/10 |
| 4 | Art director | Sonnet | 7/10 |
| 5 | Accessibility expert (WCAG 2.2) | Sonnet | 6.5/10 |
| 6 | Competitive analyst | Sonnet | 7/10 |
| 7 | Beginner user | Haiku | 5/10 |
| 8 | Experienced trader | Haiku | 6/10 |
| 9 | French UX writer | Sonnet | 6.5/10 |
| 10 | Growth and conversion | Sonnet | 6/10 |

**Average: 6.3/10.**

These are not 10 different AI companies: they are 10 Claude agents, on 3 models, with 10 distinct roles. Experts 9 and 10 were supposed to run on a 4th model (Fable), which had run out of credits.

### Limits
- The captures come from the web rendering of the code, not from a phone. Three findings are **specific to the preview** and are not counted as phone bugs:
  - the WalletConnect developer text (`EXPO_PUBLIC_WALLETCONNECT_ID… expo start -c`) only shows if the key is missing from the build;
  - the Scanner ("will be enabled after the next rebuild") shows because there is no camera in the browser;
  - some "faded" icons and dunes come from duplicate SVG IDs, which are mostly a problem on the web.
  These texts still need rewriting: the day a build is misconfigured, users would see them.
- The test wallet was empty. Quote, signing and simulation screens were not assessed.
- Experts 6, 9 and 10 did not review every capture (they say so themselves).

## 2. Scores page by page

Average of the scores given by the experts who scored the page.

| Page | Average | Lowest | Highest |
|---|---|---|---|
| Receive | **7.4** | 6 | 8 |
| Welcome | **7.2** | 6 | 9 |
| Security (center) | 6.7 | 6 | 8 |
| Unlock | 6.6 | 5 | 8 |
| Allow list | 6.5 | 5 | 8 |
| Activity | 6.4 | 5 | 7 |
| FAQ | 6.2 | 5.5 | 7 |
| Accounts | 6.1 | 4 | 7 |
| Networks | 6.1 | 4 | 7 |
| Send | 6.0 | 4 | 8 |
| Phrase backup | 6.0 | 4 | 7 |
| PIN setup | 5.9 | 4 | 7 |
| Wallets | 5.9 | 5 | 7 |
| Duress code | 5.9 | 4 | 8 |
| Home | 5.8 | 5 | 7 |
| Approvals | 5.8 | 4 | 7 |
| Explore | 5.7 | 4 | 6 |
| Swap | **5.6** | 3 | 7 |
| Settings (menu) | **5.4** | 4 | 6 |
| Earn / Yield | **5.3** | 3 | 6 |

The weakest pages are those where the user does something important: Swap, Earn, Settings, Home.

## 3. What the 10 experts like

- **The identity.** Dunes that follow the time of day, the 16-ray sun, the night / cream pairing and General Sans. On Welcome and Unlock, it is the best of the app (experts 1, 4, 6, 10).
- **The tone.** Direct, honest informal French: "These 12 words are your wallet. Whoever has them can take everything" (1, 7, 9).
- **Protections nobody else has.** Allow list with a 24 h delay, duress code, "hold to send", blocking of look-alike addresses, phrase revealed by long press (2, 6, 8).
- **Receive.** Tabs per network family, address in full, network warning (6 experts mention it).
- **The "3/6" security center.** A list with one action per row. No competitor does this (1, 6, 10).
- **Empty states.** Almost all have a title, an explanation and a button (1, 3, 7, 9, 10).
- **The technical base.** Complete color tokens, haptic feedback, animations on the UI thread, loading skeletons rather than spinners (3).
- **The dark theme.** Primary text at 17.4:1 contrast, secondary text at 7.3:1 (5).

## 4. What they don't like

| Problem | Experts citing it |
|---|---|
| Empty wallet home without hierarchy: a "—" dash instead of the balance, an empty chart, "Buy" in blue at the top even though buying is unavailable | 8 out of 10 |
| Possible developer texts (WalletConnect, Scanner) | 6 |
| PIN indicator that looks like a loading spinner | 6 |
| Swap: "POOF" token by default | 5 |
| Swap: jargon and opaque fees ("Slippage", "Network fee reserve ≈ 0.0003793 ETH", invisible 0.3 %) | 5 |
| Two alert banners at the top of the home screen | 4 |
| Settings: about forty rows and duplicates (Wallets, Accounts, Networks, WalletConnect twice) | 4 |
| Central button duplicating the action row | 4 |
| Grey-beige disabled buttons that look broken | 4 |
| Several words for the same concept (portefeuille / wallet, Earn / Yield, Approvals / Authorizations…) | 3 or more |
| Dunes passing behind text and making it unreadable | 3 |
| Touch targets too small ("Max" 18 px tall, "Forgot code?" 17 px) | 3 |
| Approvals: shows only one network and wrongly reassures | 3 |

## 5. The 12 cross-cutting workstreams, by priority

Each workstream affects several pages. Effort: **S** = small (less than a day), **M** = medium (1 to 3 days), **L** = large.

1. **Never show developer text again (S).** Rewrite the WalletConnect and Scanner fallback messages (`lib/i18n.ts`, 15 languages), and hide the WalletConnect entry if the key is missing. Proposal: "WalletConnect isn't available in this version." and "The camera isn't available. Paste the address or the QR content."
2. **Stop wrongly reassuring about approvals (S for the texts, L for coverage).** Remove the green check and "Nothing can be taken without your signature" as long as the screen only checks ERC-20s on the active network. Then also list `setApprovalForAll` (NFTs) and Permit2, on all networks.
3. **Empty wallet home (M).** Show "€0.00" instead of "—", hide the chart and the 1D to All filters while there is no history, and add a 3-step "First steps" card (Receive, first swap, secure). "Receive" becomes the main action. "Buy" is no longer dominant blue while buying isn't reliable.
4. **A single security card on home (S).** Merge "phrase not verified" and "Encrypted backup" into one "Secure your wallet · 3/6" card that leads to the security center and disappears at 6/6.
5. **Readable PIN indicator (S).** Six dots to fill, or a waiting state of the ring with "6 digits", and biometrics in the empty keypad slot. Files: `ui/KalyxRing.tsx`, `ui/PinPad.tsx`, `app/set-pin.tsx`, `app/unlock.tsx`, `app/change-pin.tsx`.
6. **An honest, understandable Swap (S to M).** USDC or USDT by default, never an unknown token (fix already ready locally, not pushed). Before the quote: network fees in euros, Kalyx fee of 0.3 %, minimum amount received. "Slippage" becomes "Price tolerance", with one sentence of explanation.
7. **A single glossary (M).** One word per concept in the 15 languages: wallet, recovery phrase, spending approvals, Earn (same button and title), Lending and Bridges translated, Settings.
8. **Settings in 6 sections, without duplicates (M).** Remove either the shortcut row or the list, but not both. Security first, Activity and Browser removed (they are already tabs), Price alerts moved out of Security, Currency and Appearance leading to real settings.
9. **Dunes behind text (S).** The landscape stops cleanly with a fade, or disappears from sub-pages (`ui/kit/Screen.tsx`, `scene="none"` by default). Home and onboarding keep it.
10. **Readable, explained disabled buttons (S).** Replace `opacity: 0.4` (`ui/kit/Button.tsx`) with a real style, and say what is missing ("Enter an amount", "Reveal your phrase first").
11. **Basic accessibility (S to M).** 44 px targets (automatic `hitSlop` in `ui/kit/Pressable.tsx`), accessible names on the 9 switches, a Show/Hide button in addition to the long press on the phrase, light-theme status colors darkened to pass 4.5:1.
12. **A single header model and two selectors (M).** `ScreenHeader` everywhere (5 variants today), `SegmentedControl` for exclusive choices and `FilterChips` for filters (5 components today).

## 6. Page-by-page, button-by-button plan

### Welcome (7.2)
- **3-benefit card:** replace the generic "Swap and dApps" and "Tokens and NFTs" with the real benefit: "Kalyx explains what you sign and shows you what leaves your wallet." (10)
- **"I have read and accept…" checkbox:** checkbox and links on a single line. The Terms and Privacy links are 18 px tall: make them 44 px (5).
- **"Create a wallet" button:** keep.
- **"I already have a phrase" button:** rename to "I already have a wallet" (MetaMask and Phantom convention) (6).
- **"Restore from Google" link:** keep, as a secondary link.

### Phrase backup (6.0)
- **Header:** add "Step 1 of 3", kept until the PIN (1, 10).
- **Warning:** a single paragraph in 3 bullets. Add at the top, in orange: "Kalyx and its support will NEVER ask you for these words. If someone does, it's a scam." (2)
- **"It's the ONLY way to restore your wallet":** false since the encrypted backup. Rewrite (2).
- **12-word grid (hold to reveal):** keep the long press and add a 48 px "Show / Hide" button, otherwise a TalkBack user is stuck (5).
- **"I've written down my phrase" button:** while disabled, show "Reveal your phrase to continue" (9).
- **"Later" button:** as a discreet link, with a confirmation of the risk and a real reminder the next day (1, 10).

### PIN setup, Unlock, Change PIN (5.9 / 6.6)
- **Empty sun ring:** six dots or counted rays, with "6 digits" (workstream 5).
- **Keypad:** biometrics in the empty bottom-left slot.
- **"Forgot code?":** 81×17 px today, to make 44 px (5).
- **Screen-reader announcements:** "3 digits of 6", "Wrong code" (5).
- **Verb:** a single verb everywhere ("Enter" or "Type") (9).

### Home (5.8)
- **"Hello, Main account":** just "Hello", or the profile's first name (9).
- **"—" balance:** "€0.00" or a loading skeleton. On error, a message with "Retry" (3, 6, 9).
- **Network pill (Ethereum):** state whether the total is "All networks" or the active network (8).
- **1D to All filters and chart:** hidden without history (1, 3, 4).
- **Action row:** order Send, Receive, Swap, Buy, Earn, with equal weight. Buy is no longer dominant blue (6, 4). At €0, Receive is highlighted (7).
- **"Phrase not verified" banner and "Encrypted backup" card:** merged into a single progress card (workstream 4).
- **Tokens / NFT / Activity tabs:** keep, with 44 px targets.
- **Compact balance pill on scroll:** it cut through the banner. A gradient fade is already ready locally, not pushed.
- **Central button (Swap):** see the trade-offs, section 7.

### Receive (7.4)
- **Ethereum / Bitcoin / Solana / TON tabs:** keep.
- **"Ethereum & EVM · Base, Arbitrum…" subtitle:** cut off on screen. Use two lines (4, 9).
- **Address:** split into blocks of 4, start and end in bold, 14 px minimum. After copying, a reminder "Check the end after pasting" (2, 5).
- **Orange warning:** "Only send assets from the Ethereum network or compatible ones (Base, Arbitrum…) here. An asset from another network would be lost." (9)
- **New "No crypto yet?" block:** "Send from an exchange" with the right network, a ready-to-copy sentence for a friend, and "Notify me when it arrives" (7, 10).
- **Copy and Share buttons:** keep.
- **Logo in the center of the QR:** faded in light theme (4). To check on a phone, probably linked to SVG IDs.

### Send (6.0)
- **Empty state:** the icon is invisible in light theme (probably a web rendering effect, to check on a phone). Hide search when there is nothing to search (10).
- **Flow order:** offer the recipient first (Paste, Scan, Contacts), like MetaMask and Phantom (6).
- **Reminder before the first send:** "You need a little ETH to pay the fees", with a link to Receive (7).
- **Critical danger level:** a 10-second wait before "I confirm despite the danger" can be ticked, with "If someone is guiding you right now, stop." (2)
- **"Hold to send":** keep, it already has a fallback action for screen readers (5, 6).

### Swap (5.6)
- **Default received token:** USDC or USDT (fix ready locally). If neither exists on the network, no preselection (2).
- **"Slippage 0.5 %":** "Price tolerance 0.5 %", with an explanation (9).
- **"Network fee reserve ≈ 0.0003793 ETH":** "We keep ≈ 0.0004 ETH (≈ €X) for fees" (8, 9).
- **Before the quote:** network fees in €, Kalyx fee of 0.3 %, route, price impact, minimum amount received (8).
- **"Max":** 115×18 px, to make 44 px tall (5).
- **"Get a quote" button:** "See the price". Disabled: "Enter an amount" (9).
- **Empty wallet:** "Deposit funds first", with a link to Receive (10).
- **Numeric keypad:** the same as the PIN one (4).

### Earn / Yield (5.3)
- **Title:** the button says "Earn" and the screen says "Yield". Pick one word (1, 8, 9).
- **Total card:** unreadable over the dunes (fix ready locally).
- **"Verified protocols":** "selected", since Kalyx doesn't audit them (2).
- **Before the first "Deposit":** a screen about the risks (7).
- **Each opportunity:** lock-up period, fees and a link to the contract (8).
- **Faded tabs:** make them readable (8).

### Explore (5.7)
- **"Lending", "Bridges" tabs:** translated, not truncated, with a fade at the end of the scroll (4, 9).
- **"Verified dApps":** "selected" (2).
- **New section:** recent sites and favorites (6).
- **Address bar:** hidden by the central button (1).

### Activity (6.4)
- **Empty state:** hide search and filters (10).
- **Additions:** filter by network, link to the block explorer on each transaction, export button with a label (8).

### Settings / menu (5.4)
New organization in 6 sections (1, 6, 8, 9):
1. **Profile and referrals:** Your profile, Invite friends (moved up).
2. **Security:** a single entry to the security center, which groups PIN, phrase, private key, backup, biometrics, lock, allow list, duress and approvals.
3. **Wallets and accounts:** My wallets (with Create and Import inside), Accounts, Networks.
4. **Connections:** WalletConnect (full label, no more "WalletConn…"), Connected sites.
5. **Preferences:** Language, Currency, Appearance (real settings), Notifications, Price alerts, Simple / Advanced mode.
6. **Help and about:** FAQ, Tickets, Suggest, Support Kalyx, Legal.
- **Row of round shortcuts:** removed (duplicate).
- **"Beginner mode / Expert mode":** today it only changes two rows. Either it really hides jargon, or it gets renamed (see the trade-offs).
- **"Support us" (formal):** "Support Kalyx" (informal) (9).
- **"Reset the wallet":** keep at the bottom, in red, with a typed confirmation.

### Security center (6.7)
- **3/6 score:** explain the "/6", and add the allow list and duress code to the score (6).
- **"Approved contracts · Ethereum":** network selector or "All networks", without a reassuring green check (workstream 2).
- **"Verify", "Create backup", "Enable" buttons:** 34 px tall, to make 44 px (5).
- **Button and screen names:** "Verify" opens "Show phrase". Align the two (1).

### Spending approvals, formerly Approvals (5.8)
- **Name:** "Spending approvals" everywhere (9).
- **List:** all networks with a chain badge, sorted by risk (unlimited in red first), "Revoke all" per network (6, 8).
- **Coverage:** add `setApprovalForAll` and Permit2 (2).
- **Pink-purple gradient pill in the header:** a palette color (4).

### Show phrase, Show private key
- **Before revealing:** 3 checkboxes ("Nobody asked me for these words", "I'm not sharing my screen"…) and a 2-second hold (2).
- **Anti-scam warning at the top** (2).

### Allow list (6.5)
- **Introduction:** the main consequence first, "An added address can only be used after 24 h" (7, 9).
- **Bulk add:** paste several addresses (8).
- **24 h countdown per address** (8).
- **Disabled "Add an address" button:** say what is missing (9).

### Duress code (5.9)
- **Introduction:** one idea per sentence, with disabled biometrics announced first (9).
- **Disabled "Enable" button:** say what is missing.

### Wallets (5.9)
- **"Delete" button (34×34 px, right next to "Rename"):** separate them, 44 px, and require typing the name to delete (2, 8).
- **"Name (optional)":** "Rename the wallet" (5).

### Accounts (6.1)
- **One sentence to tell an account from a wallet** (9).
- **"Find my accounts":** keep, it's appreciated (8).

### Networks (6.1)
- **"Chain 1":** moved into an advanced detail (9).
- **"+" button (custom network):** a warning before adding an RPC (2).
- **Sparkle icon per network:** merged into one action per row, i.e. 130 fewer stops for a screen reader (5).

### Buy
- **"Buying unavailable":** offer "Receive from an exchange" and "Copy my address" instead of a dead end (10).

### WalletConnect, Scanner
- See workstream 1.

### FAQ (6.2)
- **New "First steps" category:** depositing, first swap, fees (10).

## 7. Trade-offs to decide (the owner's call)

The experts disagree on these points. The recommendation comes first.

1. **The central tab-bar button.**
   - Recommendation: keep it, with a label, and make it the "Send / Receive" action, the most frequent one. The Swap button stays in the action row.
   - Other options: remove it, or make it a real Swap tab like Phantom.
2. **The accent color.**
   - Recommendation: peach for actions, gold reserved for the logo and success moments (expert 4).
3. **Beginner / expert mode.**
   - Recommendation: turn it into "Simple / Advanced". Simple really hides jargon (NFTs, custom networks, private key, Lending and Bridges, price tolerance).
   - Other option: move it to the bottom of preferences.
4. **Dunes on sub-pages.**
   - Recommendation: remove them from sub-pages and keep them on home, welcome and unlock. The 3-5 % watermark proposed by expert 4 can come later.

## 8. Proposed order of execution

**Batch 1: trust and fixes (about 3 days, small efforts)**
Workstreams 1, 2 (texts), 4, 5 and 10, the 3 fixes already ready locally (balance pill, USDC by default, Yield card), the anti-scam warning on the phrase, the Wallets Delete button and the smallest touch targets.

**Batch 2: first use (about 1 week)**
Workstreams 3 and 6, the "No crypto yet?" blocks on Receive and Buy, the backup step and reminder, and the light-theme colors.

**Batch 3: structure (2 to 3 weeks)**
Workstreams 7, 8, 9, 11 and 12, full approval coverage, Simple / Advanced mode and transaction notifications.

Each batch: code checks (types and tests), before/after captures, then the owner's go-ahead before any push. No changes to OTA or dependencies.

## 9. Files

The working files (the 10 full reviews of about 43,000 words with "before → after" text rewrites and the files involved, the 60 `dark-*.png` / `light-*.png` captures, `inventory-dark.json` / `inventory-light.json` listing every button with its size, and `BRIEF.md`, the brief given to the experts) were kept outside the repository.
