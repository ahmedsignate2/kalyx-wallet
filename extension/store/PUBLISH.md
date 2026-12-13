# Publishing the (unlisted) beta on the Chrome Web Store

An **unlisted** extension doesn't appear in the store's searches or lists:
only people who have the link can install it. It still goes through Google's
review.

## 1. The package

In GitHub: **Actions** tab → **Extension — paquet du store** →
**Run workflow** (`main` branch). After a few minutes, the
`kalyx-extension` artifact contains:

- `kalyx-extension-0.10.0-chrome.zip`: the file to upload;
- `SHA256SUMS.txt` and `BUILD-HASH.txt`: the checksums.

With an `extension-v0.10.0` tag (pushed on `main`), the same action also
creates a "beta" GitHub release with these files.

On a computer, without GitHub: `npm ci` (root), `npm ci --prefix extension`,
then in `extension/`: `npm run build && npm run zip` → `.output/*.zip`.

## 2. The developer account

1. https://chrome.google.com/webstore/devconsole, with Kalyx's Google account.
2. One-time registration fee ($5), contact email verification.

## 3. The submission

1. **New item** → upload the `.zip`.
2. **Listing**: texts from `listing-fr.md` (default language) and
   `listing-en.md` (add English). Images from `images/`:
   - 1280×800 screenshots: `fr-1-keys.png`, `fr-2-phrase.png` (and `en-…` for English);
   - small 440×280 tile: `fr-tile-440x280.png`;
   - 128×128 icon: already in the package.
3. **Privacy practices**: copy `permissions.md` (single purpose,
   justification for each permission, no remote code, no data
   collected). Policy: `https://kalyxwallet.com/privacy` (§ 7).
4. **Distribution** → Visibility: **Unlisted**. Regions: all.
5. **Submit for review.** Crypto wallets are often reviewed for longer
   (a few days); Google may ask about access to all sites: the answer is
   in `permissions.md`.

## 4. Invite testers

Once accepted, the extension's page has an address like
`https://chromewebstore.google.com/detail/…`: that's the link to send,
together with `BETA.md`.

## 5. Screenshots with real balances and a real dApp

During the beta, on a computer with a real test wallet: capture the screen
(popup or side panel, signing window of a real dApp), then lay it out in
the same format:

```
FRAME=capture.png TITLE="Every signature explained." SUB="…" OUT=store/images/en-3-sign.png node scripts/store-images.mjs
```

Never an invented balance, site or address.

## 6. Updating

Bump `version` in `extension/package.json` (0.9.1…), run the action again,
upload the new `.zip` in the console (**Package** → **Upload new
package**). Chrome updates testers automatically.

## 7. Public release

After the beta: remove "beta" from `version_name` (wxt.config.ts), move to
1.0.0, and Visibility → **Public**.
