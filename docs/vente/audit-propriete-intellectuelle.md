# Kalyx Wallet — Intellectual property audit

October 9, 2026 · KALYX (Ahamed Signate)

## Verdict

The code is transferable: it is under a proprietary license in the name of KALYX (Ahamed Signate) and all its dependencies are under permissive licenses. Two points still block a clean sale: the WalletConnect license and the origin of the sounds.

Actions before signing:

- [x] Done on October 11, 2026: the notice "Portions © 2025 Reown, Inc. All Rights Reserved" appears at the bottom of the About screen, and a "Third-party licenses" screen contains the full copy of the WalletConnect license (15 languages).
- [ ] Get Reown's written agreement to transfer the WalletConnect license to the buyer, or have the buyer sign their own.
- [ ] Explain Reown's pricing to the buyer: a self-custodial wallet (without SIWX/SIWE login or an embedded wallet, which is the case for Kalyx) has no numeric user cap ("within acceptable limits"); the real free limit is 2.5 million RPC calls per month, beyond which the WalletConnect service is cut off (dApp connections and web dashboard) until upgrading to Pro ($890/year). The license text still mentions 500 active users: have Reown confirm in writing.
- [ ] Prove the origin of the sounds send.mp3 and success.mp3 (created by you, or a purchase license).
- [ ] Attach or have assigned the gadget00522/nova-mise-a-jour repository if it contains code reused in kalyx-wallet.
- [ ] Register the "Kalyx" trademark (INPI or EUIPO) if not done: an unregistered trademark is worth less.

## What belongs to the seller

The code, design and documentation belong to KALYX (Ahamed Signate), under a proprietary "source-available" license: reading and evaluation only, no reuse without written agreement.

| Asset | Proof | To check |
| --- | --- | --- |
| kalyx-wallet source code (910 files) | LICENSE and COPYRIGHT files in the name of KALYX | That all commits come from you (no external contributor) |
| kalyx-wallet-release repository | Published by the build pipeline | — |
| gadget00522/nova-mise-a-jour repository | Contains the same code | Owner of the gadget00522 account; assign or close |
| Logo (16-ray sun), "Nova" design | Created within the project | If an external designer contributed: written assignment |
| Send and receive sounds | Added by Ahmed Signate on August 25, 2026 | Origin and rights |
| Website and app texts (15 languages) | Written within the project | — |

## Third-party licenses

Of the app's 60 direct dependencies, 54 are under MIT or Apache-2.0 and 2 under MIT with OFL fonts; only the 4 WalletConnect dependencies have a proprietary license.

| Item | License | Consequence for the sale |
| --- | --- | --- |
| 53 MIT dependencies, 1 Apache-2.0 | Permissive | None; keep the copyright notices |
| WalletConnect (core, sign-client, pay, react-native-compat) | WalletConnect Community License (Reown, August 20, 2025) | "Portions © 2025 Reown, Inc." notice and license copy: present in the app since October 11, 2026; license not transferable without Reown's written agreement; free for a self-custodial wallet up to 2.5 million RPC calls per month (Pro $890/year beyond), 500-user threshold to be confirmed by Reown |
| Inter, Outfit, IBM Plex Sans, Space Grotesk fonts | SIL OFL 1.1 | Free, including for commercial use |
| General Sans font (the app's font) | ITF Free Font License (Fontshare) | Free commercial use; check the terms for embedding in an app on fontshare.com |
| Avatars (Fluent Emoji, Microsoft) | MIT | LICENSE file present in assets/avatars |
| Network and token logos (Bitcoin, Ethereum, Solana, TON…) | Trademarks of their projects | Common descriptive use; don't suggest a partnership |
| send.mp3 and success.mp3 sounds | Unknown | Origin to prove before the sale |

The npm security alerts concern build tools not shipped in the APK; they don't affect ownership.

## Accounts and assets to transfer

The Android signing key is the most critical asset: without it, the buyer can't publish an update installable over the existing app.

| Asset | What to do |
| --- | --- |
| Android signing key (EAS keystore) | Encrypted handover at closing, SHA-256 fingerprint checked by the buyer |
| Expo / EAS project | Transfer the project to the buyer's account |
| GitHub repositories (kalyx-wallet, kalyx-wallet-release) | Ownership transfer; revoke the GH\_RELEASE\_TOKEN token |
| kalyxwallet.com domain | Rented domain: check with the registrar that it is registered in your name and transferable (authorization code); otherwise renew it in your name before the sale or sell it separately |
| Telegram bot and @kalyxntw channel | Transfer via BotFather and change of channel owner |
| Cloudflare accounts (bot, TON relay) | Account transfer or redeployment at the buyer's |
| API keys (Alchemy, Etherscan, Helius, WalletConnect, LI.FI, CoinGecko) | Never transferred: the buyer creates their own, yours are revoked |
| Swap fee recipient | Build variables (EXPO\_PUBLIC\_FEE\_RECIPIENT\_SOLANA…) and LI.FI integrator ID in the buyer's name |
| Play Store listing (if published) | App transfer between Google developer accounts |
