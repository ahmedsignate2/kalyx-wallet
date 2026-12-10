import type { LegalSection } from './types';

/** English translation. The French text (privacy.ts) prevails. */
export const sections: LegalSection[] = [
  {
    id: 'principe',
    title: '1. The principle: 100% non-custodial',
    body: `Kalyx Wallet is a non-custodial wallet. Your private keys and recovery phrase are generated and stored ONLY on your phone, encrypted end to end. They are NEVER sent to KALYX (sole proprietorship of Ahamed Signate), nor to any remote server or intermediary. We have strictly no technical access to your funds or your secret phrase.`,
  },
  {
    id: 'collecte',
    title: '2. What we do not collect',
    body: `We collect none of the following:
• Your recovery phrase (12 or 24 words)
• Your private keys and signatures
• Your PIN or biometric identifier
• No personal identification data (name, address, phone number, e-mail)
There is no user account to create. No advertising network or analytics tracker is present in the application's code.`,
  },
  {
    id: 'local',
    title: '3. Data processed only on your device',
    body: `All of the following data stays on your personal device:
• The encrypted vault containing your private keys
• The address book and local contacts
• The list of custom networks you added
• dApp browsing history and favourites
• Display preferences and reference currency
• The local log of transactions
You can erase all of this data at any time by uninstalling or resetting the application.
• Security settings: address whitelist, duress code (decoy wallet), lock delays
• Watch-only addresses, price alerts and WalletConnect / TON Connect sessions
• Conversations with the AI Copilot and support ticket history`,
  },
  {
    id: 'tiers',
    title: '4. Third-party services used by the application',
    body: `To display your balances and history or to carry out an operation, the application queries third-party services. They receive your IP address and PUBLIC blockchain data (addresses, contracts, transactions) — never your keys:
• Alchemy & public RPC nodes (PublicNode, dRPC…) — balances, tokens, NFTs, history and transaction broadcast (EVM)
• Ankr, Etherscan — transaction history (EVM), as a fallback
• Helius & public Solana RPC — balances, NFTs and history (Solana)
• mempool.space — balances, fees and history (Bitcoin)
• TonAPI & TON Center — balances, jettons, NFTs, .ton names, simulation and broadcast (TON)
• Many of these requests (TonAPI, Alchemy, Helius, Etherscan, CoinGecko, LI.FI, Relay) go through the Kalyx relay, run by the publisher on Cloudflare Workers, so that API keys stay server-side: it sees your IP address and the PUBLIC addresses requested, keeps no log of these requests and only caches public responses, from a few seconds to a few hours (see section 9 for the data it keeps)
• DefiLlama, CoinGecko, Frankfurter — crypto prices and exchange rates
• LI.FI, Relay — swap and bridge quotes; Jupiter — swaps on Solana; STON.fi — swaps on TON (receives your TON address to build the quote); Tonstakers — TON staking
• WalletConnect (Reown) — encrypted relay with dApps, domain verification (Verify) and merchant payments (WalletConnect Pay)
• TON Connect bridges (TON Foundation, Tonkeeper) — end-to-end encrypted messages with TON dApps
• GoPlus Security — preventive analysis of contracts, tokens and websites
• wsrv.nl — converting NFT images into a displayable format
• DuckDuckGo / Google Favicons — dApp icons in the browser
• Google Drive — only if you turn on Google Drive backup: a file encrypted on your device (scrypt + AES-256-GCM) is placed in the application's private folder; access is revoked right after the operation and no token is kept
• The AI provider of your choice (Copilot, personal key) — only if you turn it on: your question, balances and their breakdown, the active network, masked recent activity, your app settings and, only when the question needs it, a diagnostic (notification permission, state of the relay and servers). Never your addresses, keys or recovery phrase
• Copilot tools (can be turned off in AI settings): market prices are read from CoinGecko through the Kalyx relay; web search sends a few keywords (never an address or amount) to the Kalyx relay, which queries Tavily, then, if needed, your AI provider's own search, DuckDuckGo or Wikipedia
Each of these third parties applies its own privacy policy. The built-in Web3 browser gives access to independent dApps that apply their own terms of use.`,
  },
  {
    id: 'web',
    title: '5. Web dashboard & Telegram mini app',
    body: `The app.kalyxwallet.com dashboard (in a browser or inside Telegram) holds no key: it links to the app on your phone through WalletConnect, and every signature is approved on the phone.
• It receives the PUBLIC addresses your phone shares during the session, and queries the same public services as the app (previous section) to show balances and activity.
• Your preferences and, if you enable it, your Copilot API key are stored in your browser, encrypted (AES-256-GCM, non-exportable key).
• Inside Telegram, the official mini-app SDK is loaded; Telegram may then know about your use of the mini app under its own policy. In a regular browser no third-party script is loaded, and the session closes after 30 minutes of inactivity.
• The site is hosted by Cloudflare, which processes your IP address to deliver pages.`,
  },
  {
    id: 'bot',
    title: '6. Kalyx Telegram bot',
    body: `The Kalyx Telegram bot never asks for nor receives any key or phrase. To work, it keeps in a Cloudflare database (D1):
• your Telegram ID and chosen language;
• the price alerts you create (asset, threshold, direction, status).
Price, gas and token-scan commands query public services (CoinGecko, DefiLlama, Binance, GoPlus, public nodes) without passing on your identity. Rate limiting uses a temporary counter (a few minutes). You can delete your alerts at any time (/alerts) and request full erasure of your data at support@kalyxwallet.com.`,
  },
  {
    id: 'extension',
    title: '7. Kalyx browser extension',
    body: `The Kalyx Wallet extension (Chrome and Chromium browsers) is a non-custodial wallet independent of the app: your keys and recovery phrase are encrypted on your computer with your password (scrypt, then AES-256-GCM) and never leave it. Your password is never stored; while the extension is unlocked, the vault key stays in the browser's memory and is erased when it locks or the browser closes.
• Stays on your computer: the encrypted vault, the address book (encrypted with the vault key), your settings and language, your whitelist, connected sites, added tokens and the balance cache. Uninstalling the extension, or “Forgot password?” on the lock screen, erases everything.
• Optional second factor (passkey): it stays managed by your authenticator (Touch ID, Windows Hello, password manager or security key); the extension only receives a derived value, used on the spot to open the vault and never stored. An optional duress code opens a decoy wallet, also stored only on your computer.
• No usage statistics, no telemetry, no trackers.
• To show balances and activity and send your transactions, the extension directly queries the networks' public nodes and block explorers (PUBLIC addresses and signed transactions), DefiLlama and CoinGecko (token identifiers, not your addresses), GoPlus (a contract or recipient address, a site's domain, before a signature) and the hosts of token logos. For ERC-20 tokens, NFTs, missing prices, history and simulation, it goes through the Kalyx relay (Cloudflare), which forwards the PUBLIC address to Alchemy (tokens, NFTs, prices), Etherscan (EVM history) and Helius (Solana history and simulation) with no API key inside the extension; the relay keeps no logs.
• Swap and bridge: only when you request a quote, the PUBLIC address, the tokens and the amount are sent to LI.FI and Relay.link (through the Kalyx relay) and to Jupiter (Solana). The transaction is signed in the extension, after the quote is checked.
• Buy: the PUBLIC address of the active account, the chosen network and crypto are sent to Stripe through the Kalyx relay to open the payment page; payment and identity verification happen at Stripe, under its own policy.
• Companion mode: the link with the app on your phone goes through the WalletConnect (Reown) relay network; requests are end-to-end encrypted, the relay only sees your IP address.
• Notifications (outcome of a transaction) are shown by your browser; no notification server is used.
• A website only sees your address if you agree to connect it, in a Kalyx window; it can't sign anything without your approval, asked every time. You can disconnect it at any time.
• Permissions requested: local storage, alarms and idle state (automatic lock), side panel, notifications (outcome of a transaction), and site access with a registered page script, so websites can propose a connection or a signature.`,
  },
  {
    id: 'droits',
    title: '8. Your rights (GDPR)',
    body: `The only personal data the publisher may hold is the Telegram bot data (section 6), the Kalyx relay data if you use notifications, referrals or web search (section 9), and the messages you voluntarily send to support. You have the right of access, rectification, erasure, restriction and objection, and the right to lodge a complaint with the CNIL (cnil.fr) or your local authority. To exercise them: support@kalyxwallet.com. App data never leaves your device: you keep full control of it.

Messages sent to support (support@ and security@kalyxwallet.com):
• They are received by the publisher's mailbox, hosted by OVHcloud (France), where they remain.
• To reply quickly, an automated triage reads them: an AI model run by Cloudflare (Workers AI) classifies them and, for a common question, drafts an answer based only on the official documentation, reviewed automatically before sending. A security report, a loss of funds or a commercial or legal request is always handled by a person.
• A recovery phrase or private key spotted in a message is masked before any processing.
• Replies are sent through Resend (an email delivery service); the maintainer receives the message (secrets masked) and a summary by email and on Telegram.
• Tracking your case keeps your address, the subject, a summary and its status, never the message body. These are deleted 12 months after the case is closed.
• Legal basis: your request, which we have a legitimate interest in answering. No advertising use, no resale. The providers listed may process data outside the European Union, with the safeguards provided by the GDPR (standard contractual clauses).`,
  },
  {
    id: 'notifications',
    title: '9. Kalyx relay: notifications, referrals, search',
    body: `The Kalyx relay (Cloudflare Workers and a Cloudflare D1 database) only keeps the following, with no name, e-mail or phone number:
• Incoming-payment notifications (if you turn them on): the device's notification token (Expo, delivered through Google or Apple), the language and the PUBLIC addresses to watch. These addresses are also sent to Alchemy, which tells the relay when a payment arrives. The notification text contains no amount or address. Everything is deleted when you turn notifications off, and automatically after 90 days without opening the app.
• Referral and partner program (if you use them): the PUBLIC addresses involved, the referral code, referrer-referee links, the dollar amount and identifier of reported swaps, and a pseudonymous device identifier (a hash of the Android ID, never the ID itself) used to prevent self-referral. This data is used to compute discounts and amounts owed, and is kept while the program is active or until you ask for erasure.
• Copilot web search: the searched keywords and the results, cached for 2 to 24 hours so the same question is not searched twice; a daily counter tied to a hash of your IP address and device, deleted after 2 days. Tavily receives the keywords from the relay, not from your phone.
The relay keeps no log of other requests. Legal basis: performing the service you ask for (notifications, referrals, search).`,
  },
  {
    id: 'securite',
    title: '10. Cryptographic security measures',
    body: `The recovery phrase is encrypted with AES-256-GCM using a key derived from your PIN (scrypt), then stored in the system's secure storage (iOS Keychain / Android Keystore).
The application locks automatically when your phone goes to sleep, has an anti-screenshot guard screen and slows down PIN brute-force attempts.
Although these defences are state of the art, no computer system is unbreakable: you must keep your recovery phrase written on paper, offline.
Additional protections, all local: recipient whitelist (24 h before an added address or a deactivation takes effect), a duress code that opens a decoy wallet, a biometric copy of the phrase guarded by the operating system (fingerprint or face required), explanation and simulation of signatures before approval, and confirmation before a site switches network. The encrypted backup uses a password separate from the PIN (scrypt + AES-256-GCM).`,
  },
  {
    id: 'mineurs',
    title: '11. Protection of minors',
    body: `The Kalyx Wallet application is not intended for people under 16. We do not knowingly request or keep any information about minors.`,
  },
  {
    id: 'hosting',
    title: '12. Legal notice & hosting (LCEN)',
    body: `In accordance with article 6 of French law no. 2004-575 of 21 June 2004 on confidence in the digital economy (LCEN):
• Publisher: KALYX (Ahamed Signate)
• Status: sole proprietorship (entrepreneur individuel)
• SIREN: 130 046 865 — APE code: 62.01Z
• Contact e-mail: support@kalyxwallet.com
• Hosting of kalyxwallet.com: Cloudflare, Inc. — 101 Townsend St, San Francisco, CA 94107, USA
• Hosting of the application: a non-custodial mobile application running locally on the user's device, with no central key storage server and no user database. Only the Kalyx relay (section 9) runs on Cloudflare Workers.
The full notice is on the dedicated "Legal notice" page.`,
  },
  {
    id: 'contact',
    title: '13. Changes to this policy & contact',
    body: `This privacy policy may be revised to reflect new features or regulatory changes. The update date is authoritative. For any data protection request or to report a security issue: support@kalyxwallet.com or on Telegram @kalyxntw.`,
  },
];
