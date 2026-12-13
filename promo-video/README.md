# Kalyx Wallet: vertical film

A 60-second Remotion composition, 1080 × 1920, 60 frames per second.

The film's five screens are existing captures from `web/public/screens`. The logo and colors come from `ui/KalyxLogo.tsx` and `ui/tokens.ts`. The composition only adds the staging, typography and animation around these images.

## Get started

```sh
npm install
npm run score
npm run studio
```

## Build and export

```sh
npm run typecheck
npm run render
```

The export is written to `out/kalyx-wallet-promo.mp4`. The `KalyxWalletPromo` composition ends exactly at frame 3,600; the generated score is also 60 seconds long.
