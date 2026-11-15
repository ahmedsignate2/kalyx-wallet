import type { Metadata } from 'next';
import '../globals.css';
import { HTML_LANG, LOCALES } from '../../i18n';

const SITE = 'https://kalyxwallet.com';

/** Image des aperçus de lien (X, Telegram, WhatsApp…) : 1200×630. */
const OG_IMAGE = { url: `${SITE}/og.png`, width: 1200, height: 630, alt: 'Kalyx Wallet' };

/** Racine `/` : page d'aiguillage vers la langue du navigateur (export statique → pas de serveur). */
export const metadata: Metadata = {
  metadataBase: new URL(SITE),
  title: 'Kalyx Wallet',
  description: 'Non-custodial, multi-chain crypto wallet. Your keys stay on your phone.',
  robots: { index: false, follow: true },
  alternates: {
    canonical: `${SITE}/`,
    languages: { ...Object.fromEntries(LOCALES.map((l) => [HTML_LANG[l], `${SITE}/${l}/`])), 'x-default': `${SITE}/` },
  },
  openGraph: {
    title: 'Kalyx Wallet',
    description: 'Non-custodial, multi-chain crypto wallet. Your keys stay on your phone.',
    url: `${SITE}/`,
    siteName: 'Kalyx Wallet',
    type: 'website',
    images: [OG_IMAGE],
  },
  twitter: { card: 'summary_large_image', title: 'Kalyx Wallet', description: 'Non-custodial, multi-chain crypto wallet. Your keys stay on your phone.', creator: '@kalyxntw', images: [OG_IMAGE.url] },
  icons: { icon: '/icon.png' },
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body className="min-h-screen bg-ink text-paper">{children}</body>
    </html>
  );
}
