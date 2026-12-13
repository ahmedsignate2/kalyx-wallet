# Publishing the VDP on a platform: a ready-to-paste kit

**Published** on Intake Security: https://intakesecurity.io/programs/kalyx-wallet · listed in the disclose.io directory (diodb).

This repository is the program's **reference**: policy [`VDP.md`](VDP.md),
scope [`SCOPE.md`](SCOPE.md) (importable copy [`scope.csv`](scope.csv)),
acknowledgments [`ACKNOWLEDGMENTS.md`](ACKNOWLEDGMENTS.md). A platform only
repeats them. This file is for filling in its form without rewriting anything.

## 1. Channels that work right now (free)

| Channel | Status | Action |
| --- | --- | --- |
| security@kalyxwallet.com | active: immediate acknowledgment with a KLX number, triage, Telegram alert | — |
| GitHub private reporting | active ("Report a vulnerability" button in the *Security* tab) | To be notified: *Watch → All activity* on the repository, or *Custom → Security alerts*. |
| `security.txt` (RFC 9116) | up to date in the code | Redeploy the website (`web/`) and the dashboard (`extension/web/`) to publish the new version. |
| disclose.io directory (diodb) | free, on request | Lists the program in the public directory of disclosure policies (https://github.com/disclose/diodb). |

## 2. Platforms

| Platform | For Kalyx | Cost |
| --- | --- | --- |
| HackerOne (VDP) | possible, maximum visibility | paid for a company; the free "Community" edition is reserved for open-source projects (this repository is under a proprietary license) |
| YesWeHack, Intigriti, Bugcrowd | possible (YesWeHack and Intigriti are European) | on quote |
| Immunefi | crypto-focused, but bounty-oriented | bounties to fund |
| GitHub (private reporting) | built into the repository, enough to start | free |

Once a platform is chosen: add its link in `SECURITY.md`
(*Reporting a vulnerability* section), in both `security.txt` files
(`web/public/.well-known/security.txt` and `extension/web/vite.config.ts`) and at
the top of `VDP.md`.

## 3. Form fields

**Program name**: Kalyx Wallet

**Website**: https://kalyxwallet.com

**Program type**: Vulnerability Disclosure Program (no monetary rewards; public credit with consent)

**Short description** (≈ 150 characters):
> Non-custodial crypto wallet (Android app, browser extension, web dashboard). Keys never leave the user's device. Help us keep it that way.

**Policy**: the content of [`VDP.md`](VDP.md), starting from "Kalyx Wallet is a non-custodial crypto wallet".

**Scope**: import [`scope.csv`](scope.csv) (HackerOne-format columns:
`identifier, asset_type, instruction, eligible_for_bounty, eligible_for_submission, max_severity`).
On another platform, copy the table from [`SCOPE.md`](SCOPE.md).

**Response targets**: first response 3 business days · triage 10 business days ·
critical/high fix usually within 30 days · coordinated disclosure 90 days.

**Safe harbor**: the *Safe harbor* section of [`VDP.md`](VDP.md) (aligned with disclose.io).

**Disclosure**: coordinated; public disclosure after the fix or 90 days, whichever comes first.

**Submission form, required fields**: affected asset and version (app version and
build, extension version or commit hash) · steps to reproduce · impact · proof of
concept. Remind: never include a recovery phrase, private key, PIN, password or API key.

## 4. Before opening the program to the public

- [x] GitHub private reporting enabled (§ 1).
- [ ] Website and dashboard redeployed (new `security.txt`).
- [ ] Versions in `SCOPE.md` / `scope.csv` = latest published release.
- [ ] An end-to-end test: a test email to security@ gets its acknowledgment and reaches the support dashboard.
- [x] Platform link added everywhere (§ 2): Intake Security.
