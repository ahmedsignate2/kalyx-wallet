'use client';

import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import gsap from 'gsap';
import { ArrowRight, Shield } from 'lucide-react';
import type { Dict, Locale } from '../../i18n';
import { APK_URL } from '../../lib/apk';

const useIso = typeof window === 'undefined' ? useEffect : useLayoutEffect;

/** Vidéo de fond du hero (thème Coinwise). Muette, en boucle, jamais bloquante. */
const VIDEO_SRC = 'https://strvid.nyc3.digitaloceanspaces.com/motionitems/source/1782066233149-motion_105.mp4';

/** Fond vidéo : signale « prête » à la première image lisible, ou après 2,5 s quoi qu'il arrive. */
function VideoBackground({ onReady }: { onReady: () => void }) {
  const ref = useRef<HTMLVideoElement>(null);
  const done = useRef(false);
  useEffect(() => {
    const ready = () => {
      if (done.current) return;
      done.current = true;
      onReady();
    };
    const v = ref.current;
    if (!v) return ready();
    if (v.readyState >= 3) ready();
    v.addEventListener('canplay', ready);
    v.addEventListener('error', ready);
    const t = window.setTimeout(ready, 2500);
    return () => {
      v.removeEventListener('canplay', ready);
      v.removeEventListener('error', ready);
      window.clearTimeout(t);
    };
  }, [onReady]);
  return (
    <div className="absolute inset-0 z-0" aria-hidden>
      <video ref={ref} className="absolute inset-0 h-full w-full object-cover opacity-90" src={VIDEO_SRC} autoPlay loop muted playsInline preload="auto" />
      <div className="absolute inset-x-0 top-0 h-1/2 bg-gradient-to-b from-ink to-transparent" />
    </div>
  );
}

/**
 * Ouverture du site, thème Coinwise : vidéo en fond, étiquette vitrée, titre avec un mot en dégradé or,
 * sous-titre, deux boutons. L'entrée est une timeline GSAP lancée quand la vidéo est prête.
 */
export function Hero({ t }: { t: Dict; lang: Locale }) {
  const root = useRef<HTMLElement>(null);
  const [ready, setReady] = useState(false);
  const onReady = useCallback(() => setReady(true), []);

  useIso(() => {
    if (!ready) return;
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const ctx = gsap.context(() => {
      const tl = gsap.timeline({ defaults: { ease: 'power3.out', duration: reduce ? 0.01 : 1 } });
      tl.to('.gsap-hero-tag', { y: 0, opacity: 1 }, 0.3)
        .to('.gsap-hero-heading', { y: 0, opacity: 1 }, 0.4)
        .to('.gsap-hero-text', { y: 0, opacity: 1 }, 0.5)
        .to('.gsap-hero-buttons', { y: 0, opacity: 1 }, 0.6);
    }, root);
    return () => ctx.revert();
  }, [ready]);

  return (
    <section id="ouverture" ref={root} className="relative h-[100dvh] min-h-[600px] overflow-hidden bg-ink">
      <VideoBackground onReady={onReady} />
      <div className="relative z-10 mx-auto flex h-full max-w-7xl flex-col items-center justify-center px-6 pt-16 text-center">
        <div className="gsap-hero-tag mb-6 inline-flex translate-y-12 items-center space-x-3 rounded-full border border-white/50 bg-white/70 px-4 py-1.5 text-xs font-semibold uppercase tracking-wider text-mist opacity-0 shadow-sm backdrop-blur-md">
          <Shield size={14} className="text-gold" aria-hidden />
          <span>{t.hero.chips.slice(0, 3).join(' • ')}</span>
        </div>

        <h1 className="gsap-hero-heading mb-6 max-w-5xl translate-y-12 text-5xl font-extrabold leading-[1.05] tracking-tight text-paper opacity-0 sm:text-6xl lg:text-[80px]">
          {t.hero.line1}{' '}
          <span className="bg-gradient-to-r from-[#D4AF37] to-[#c58528] bg-clip-text text-transparent">{t.hero.line2}</span>{' '}
          {t.hero.line3}
        </h1>

        <p className="gsap-hero-text mb-8 max-w-xl translate-y-12 text-lg font-medium leading-relaxed text-mist opacity-0 lg:text-xl">{t.hero.sub}</p>

        <div className="gsap-hero-buttons flex translate-y-12 flex-col space-y-4 opacity-0 sm:flex-row sm:space-x-4 sm:space-y-0">
          <a
            href={APK_URL}
            download
            className="inline-flex items-center justify-center space-x-2 rounded-full bg-gradient-to-r from-[#D4AF37] to-[#c58528] px-8 py-4 font-semibold text-white transition-all hover:shadow-lg hover:shadow-gold/30"
          >
            <span>{t.hero.cta}</span>
            <ArrowRight size={18} aria-hidden />
          </a>
          <a
            href="#voler"
            className="inline-flex items-center justify-center rounded-full border border-gray-200 bg-white/80 px-8 py-4 font-semibold text-paper backdrop-blur-md transition-all hover:bg-white"
          >
            {t.hero.ctaSecondary}
          </a>
        </div>
      </div>
      {/* Sans JavaScript : le contenu reste visible. */}
      <noscript>
        <style>{'.gsap-hero-tag,.gsap-hero-heading,.gsap-hero-text,.gsap-hero-buttons{opacity:1!important;transform:none!important}'}</style>
      </noscript>
    </section>
  );
}
