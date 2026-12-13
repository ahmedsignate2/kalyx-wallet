# Kalyx extension 0.10.0 (beta)

Unlisted beta: for invited testers only.

New since 0.9.0:
- Bitcoin: addresses, balances, activity, sending, Bitcoin sites (Wallet Standard) and companion mode.
- TON: addresses, balances, activity, sending TON and jettons.
- ERC-20 tokens on every network, through the Kalyx relay (no API key in the extension).
- Signing window: risk score, transaction simulation, token approvals explained and capped.
- Security: passkeys as a second factor (several devices), duress code (decoy profile), "phone only" mode.
- Companion mode: all the phone's wallets and accounts in one link; a heartbeat so the app shows the real state of the connection.
- New pickers (networks, tokens, languages, currencies) with logos and search; redesigned windows.
- Faster on slow devices: vault encryption calibrated to the device, empty networks queried less often.

Still there:
- Non-custodial wallet for Ethereum, EVM networks, Solana, Bitcoin and TON.
- Create a wallet, or import a 12- to 24-word phrase, a private key or a mobile app backup.
- dApp connection (EIP-1193, EIP-6963, Wallet Standard): every request in a Kalyx window, explaining what you sign.
- Buy: USDC, ETH or SOL delivered to your account, paid on Stripe's secure page (test mode during the beta).
- 15 languages.

Known beta limitations:
- TON: no companion mode or TON Connect sites yet.
- Chromium only (Chrome, Brave, Edge).

Verify the package: `sha256sum -c SHA256SUMS.txt`. `BUILD-HASH.txt` is the content fingerprint, identical for every build of the same commit.
