import type { Config } from 'tailwindcss';

/**
 * Identité de l'APP (thème Crème) : fond crème, encre brune, or du logo, et les
 * teintes des gestes. Les noms historiques sont gardés pour que TOUTES les pages
 * (légal, relais, accueil) suivent : `ink` = le fond, `paper` = l'encre.
 * Valeurs reprises de ui/tokens.ts (light, tints, BRAND_GOLD).
 */
const config: Config = {
  content: ['./components/**/*.{ts,tsx}', './app/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        // Thème Coinwise : fond #FAFAFA, texte #0F172A, secondaire #64748B, accent or #D4AF37.
        ink: { DEFAULT: '#FAFAFA', 2: '#FFFFFF', 3: '#F1F5F9' },
        paper: '#0F172A',
        sage: '#D4AF37',
        mist: '#64748B',
        bone: '#0F172A',
        cream: { DEFAULT: '#FAFAFA', card: '#FFFFFF', deep: '#F1F5F9', line: 'rgba(15,23,42,0.08)' },
        gold: { light: '#E6C766', DEFAULT: '#D4AF37', deep: '#c58528' },
        night: '#0F172A',
        tint: {
          send: '#FBE2D2', sendInk: '#C4552A',
          receive: '#D9EEE3', receiveInk: '#257F5A',
          swap: '#E6E0F6', swapInk: '#6450BE',
          earn: '#F5E7C8', earnInk: '#9A6C12',
          buy: '#DCE7F6', buyInk: '#2F64B0',
        },
      },
      fontFamily: {
        // General Sans, la police de l'app — une seule famille, titres compris.
        sans: ['Inter', 'ui-sans-serif', 'system-ui', 'sans-serif'],
        display: ['Inter', 'Outfit', 'ui-sans-serif', 'system-ui', 'sans-serif'],
      },
      maxWidth: {
        page: '76rem',
      },
      boxShadow: {
        phone: '0 30px 80px -30px rgba(15, 23, 42, 0.30)',
        card: '0 8px 18px -6px rgba(15, 23, 42, 0.08)',
      },
      transitionTimingFunction: {
        editorial: 'cubic-bezier(0.22, 1, 0.36, 1)',
      },
    },
  },
  plugins: [],
};

export default config;
