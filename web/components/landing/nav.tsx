'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { ArrowRight, Globe, Menu, X } from 'lucide-react';
import { AnimatePresence, motion } from 'framer-motion';
import { EASE } from './motion';
import { Mark } from './mark';
import { LOCALES, LOCALE_NAMES, STORAGE_KEY, type Dict, type Locale } from '../../i18n';
import { APK_URL } from '../../lib/apk';
import { WEB_APP_URL } from '../../lib/links';
import { useReducedMotionSafe } from './reduced-motion';

/** Sélecteur de langue : mémorise le choix, puis ouvre la même page dans l'autre langue. */
function LanguageSwitcher({ lang, label, className = '' }: { lang: Locale; label: string; className?: string }) {
  const pathname = usePathname() ?? '/';
  const rest = pathname.replace(new RegExp(`^/${lang}(?=/|$)`), '') || '/';

  function onChange(e: React.ChangeEvent<HTMLSelectElement>) {
    const next = e.target.value as Locale;
    try {
      localStorage.setItem(STORAGE_KEY, next);
    } catch {}
    window.location.assign(`/${next}${rest}`);
  }

  return (
    <label className={`relative inline-flex h-8 items-center gap-1.5 rounded-full pl-2 pr-1 text-xs font-medium text-paper/70 transition-colors hover:text-gold ${className}`}>
      <Globe className="h-3.5 w-3.5" aria-hidden />
      <span className="sr-only">{label}</span>
      <select value={lang} onChange={onChange} aria-label={label} className="cursor-pointer appearance-none bg-transparent pr-4 text-xs text-inherit outline-none">
        {LOCALES.map((l) => (
          <option key={l} value={l} className="bg-white text-paper">
            {LOCALE_NAMES[l]}
          </option>
        ))}
      </select>
      <span aria-hidden className="pointer-events-none absolute right-3 text-[10px]">▾</span>
    </label>
  );
}

/** En-tête, thème Coinwise : marque or, liens avec point actif, bouton en dégradé, menu mobile vitré. */
export function Nav({ t, lang }: { t: Dict; lang: Locale }) {
  const [open, setOpen] = useState(false);
  const [scrolled, setScrolled] = useState(false);
  const [active, setActive] = useState('');
  const reduce = useReducedMotionSafe();
  const links = [
    { id: 'fonctionnement', label: t.nav.how },
    { id: 'voler', label: t.nav.security },
    { id: 'copilote', label: t.nav.ai },
    { id: 'frais', label: t.nav.fees },
    { id: 'vision', label: t.nav.vision },
  ];

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 24);
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    const els = links.map((l) => document.getElementById(l.id)).filter(Boolean) as HTMLElement[];
    const io = new IntersectionObserver(
      (entries) => {
        for (const e of entries) if (e.isIntersecting) setActive(e.target.id);
      },
      { rootMargin: '-45% 0px -50% 0px' },
    );
    els.forEach((el) => io.observe(el));
    return () => {
      window.removeEventListener('scroll', onScroll);
      io.disconnect();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <motion.header
      initial={reduce ? false : { y: -40, opacity: 0 }}
      animate={{ y: 0, opacity: 1 }}
      transition={{ duration: 1, ease: EASE, delay: 0.2 }}
      className={`fixed inset-x-0 top-0 z-50 transition-[background-color,box-shadow,border-color] duration-300 ${scrolled || open ? 'border-b border-gray-100 bg-white/80 shadow-sm backdrop-blur-xl' : 'border-b border-transparent bg-transparent'}`}
    >
      <div className="relative mx-auto flex h-16 max-w-7xl items-center justify-between px-6 lg:h-20">
        <Link href={`/${lang}/`} className="flex items-center gap-2.5 text-paper">
          <Mark size={30} className="text-gold" />
          <span className="text-2xl font-bold tracking-wide">KALYX</span>
        </Link>

        <nav className="hidden items-center space-x-10 lg:flex" aria-label={t.nav.chapters}>
          {links.map((l) => (
            <Link
              key={l.id}
              href={`/${lang}/#${l.id}`}
              aria-current={active === l.id ? 'true' : undefined}
              className={`relative whitespace-nowrap text-sm font-medium transition-colors hover:text-gold ${active === l.id ? "text-paper after:absolute after:-bottom-2 after:left-1/2 after:h-[2px] after:w-[4px] after:-translate-x-1/2 after:bg-gold after:content-['']" : 'text-paper/80'}`}
            >
              {l.label}
            </Link>
          ))}
        </nav>

        <div className="hidden items-center gap-4 lg:flex">
          <LanguageSwitcher lang={lang} label={t.nav.language} />
          <a href={WEB_APP_URL} target="_blank" rel="noopener noreferrer" className="whitespace-nowrap text-sm font-medium text-paper/80 transition-colors hover:text-gold">
            {t.nav.webApp}
          </a>
          <a
            href={APK_URL}
            download
            className="inline-flex items-center space-x-2 whitespace-nowrap rounded-full bg-gradient-to-r from-[#D4AF37] to-[#c58528] px-6 py-2.5 text-sm font-semibold text-white transition-all hover:shadow-lg hover:shadow-gold/30"
          >
            <span>{t.nav.downloadApk}</span>
            <ArrowRight size={16} aria-hidden />
          </a>
        </div>

        <div className="flex items-center gap-1 lg:hidden">
          <LanguageSwitcher lang={lang} label={t.nav.language} />
          <button
            onClick={() => setOpen(!open)}
            className="flex h-11 w-11 items-center justify-center rounded-full text-paper transition-colors hover:text-gold"
            aria-label={open ? t.nav.closeMenu : t.nav.openMenu}
            aria-expanded={open}
            aria-controls="mobile-menu"
          >
            {open ? <X className="h-6 w-6" /> : <Menu className="h-6 w-6" />}
          </button>
        </div>

        <AnimatePresence>
          {open && (
            <motion.div
              id="mobile-menu"
              initial={{ opacity: 0, y: -20 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -20 }}
              transition={{ duration: 0.2 }}
              className="absolute right-0 top-full w-full border-b border-gray-100 bg-white/95 px-6 pb-6 pt-2 shadow-xl backdrop-blur-xl lg:hidden"
            >
              {links.map((l) => (
                <Link key={l.id} href={`/${lang}/#${l.id}`} onClick={() => setOpen(false)} className={`block rounded-xl px-3 py-3 text-base font-medium transition-colors hover:text-gold ${active === l.id ? 'text-gold' : 'text-paper'}`}>
                  {l.label}
                </Link>
              ))}
              <a href={WEB_APP_URL} target="_blank" rel="noopener noreferrer" onClick={() => setOpen(false)} className="mt-4 flex h-12 items-center justify-center rounded-full border border-gray-200 bg-white/80 text-base font-semibold text-paper">
                {t.nav.webApp}
              </a>
              <a
                href={APK_URL}
                download
                onClick={() => setOpen(false)}
                className="mt-3 flex h-12 items-center justify-center space-x-2 rounded-full bg-gradient-to-r from-[#D4AF37] to-[#c58528] text-base font-semibold text-white transition-all hover:shadow-lg hover:shadow-gold/30"
              >
                <span>{t.nav.downloadApk}</span>
                <ArrowRight size={16} aria-hidden />
              </a>
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </motion.header>
  );
}
