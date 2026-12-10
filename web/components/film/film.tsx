'use client';

import React from 'react';
import { motion } from 'framer-motion';
import { Mark } from '../landing/mark';
import { useReducedMotionSafe } from '../landing/reduced-motion';
import { ApkPill } from '../keynote/scenes';
import type { Dict } from '../../i18n';
import { RELEASES_URL, SOURCE_URL } from '../../lib/links';

/*
 * En-têtes de chapitre et générique de fin, au thème Coinwise (fond clair, or, Inter).
 * Le générique liste les vrais crédits : réseaux, routeurs, protocoles, fournisseurs.
 */

/* ------------------------------------------------------------------ */
/* Les cartons de chapitre                                             */
/* ------------------------------------------------------------------ */

/**
 * En-tête de chapitre, thème Coinwise : une étiquette vitrée (numéro) et un grand titre serré, qui montent
 * à l'entrée dans l'écran. Plus de carton plein écran : le chapitre suit, sans écran vide.
 */
export function TitleCard({ numeral, word, name, id }: { numeral?: string; word: string; name: string; id?: string }) {
  const reduce = useReducedMotionSafe();
  return (
    <section id={id} className="bg-ink px-6 pb-4 pt-24 text-center sm:pt-32">
      <motion.div
        initial={reduce ? false : { opacity: 0, y: 48 }}
        whileInView={{ opacity: 1, y: 0 }}
        viewport={{ once: true, margin: '0px 0px -15% 0px' }}
        transition={{ duration: 1, ease: [0.215, 0.61, 0.355, 1] }}
        className="mx-auto max-w-4xl"
      >
        <span className="inline-flex items-center space-x-2 rounded-full border border-white/50 bg-white/70 px-4 py-1.5 text-xs font-semibold uppercase tracking-wider text-mist shadow-sm backdrop-blur-md">
          <span className="h-1.5 w-1.5 rounded-full bg-gold" aria-hidden />
          <span>{numeral ? `${word} ${numeral}` : word}</span>
        </span>
        <p className="mt-6 text-4xl font-extrabold leading-[1.05] tracking-tight text-paper [text-wrap:balance] sm:text-6xl">{name}</p>
      </motion.div>
    </section>
  );
}

/* ------------------------------------------------------------------ */
/* Le générique de fin                                                 */
/* ------------------------------------------------------------------ */

/** Rôle → noms. Que des noms réels : les réseaux, routeurs, protocoles et fournisseurs que l'app utilise. */
export function Credits({ t }: { t: Dict }) {
  const rows: [string, string][] = [
    [t.networks.label, 'Bitcoin · Ethereum · Solana · TON · Avalanche · Sei'],
    [t.how.steps[2].title, 'Jupiter · LI.FI · Relay · STON.fi'],
    [t.how.steps[3].title, 'Aave v3 · Lido · Rocket Pool · Benqi · Jito · Marinade · Tonstakers'],
    [t.stolen.s2.kicker, 'Alchemy · WalletConnect Verify · GoPlus'],
    [t.ai.kicker, 'OpenAI · Anthropic · Gemini · DeepSeek · Groq · OpenRouter · Together · Hugging Face'],
    [t.footer.transparency, `${t.footer.source} · ${t.footer.releases}`],
  ];

  const body = (
    <div className="mx-auto max-w-2xl px-6 text-center">
      <Mark size={40} className="mx-auto text-[#C79A2B]" />
      <p className="mt-6 font-display text-5xl font-semibold tracking-[-0.04em] text-paper sm:text-6xl">{t.opening.title}</p>
      <p className="mt-3 text-paper/55">{t.opening.sub}</p>
      <dl className="mt-24 space-y-14">
        {rows.map(([role, names]) => (
          <div key={role}>
            <dt className="font-mono text-[11px] uppercase tracking-[0.3em] text-paper/45">{role}</dt>
            <dd className="mt-3 text-xl font-semibold leading-relaxed text-paper sm:text-2xl">{names}</dd>
          </div>
        ))}
      </dl>
      <p className="mx-auto mt-24 max-w-md text-xl italic leading-relaxed text-paper/80">« {t.vision.lines[t.vision.lines.length - 1]} »</p>
      <p className="mt-24 font-mono text-xs text-paper/40">{t.footer.rights}</p>
    </div>
  );

  const final = (
    <div className="flex flex-col items-center gap-6 text-center">
      <Mark size={56} className="text-[#C79A2B]" />
      <ApkPill label={t.download.cta} />
      <p className="flex gap-5 font-mono text-xs text-paper/55">
        <a className="pointer-events-auto underline underline-offset-4 hover:text-paper" href={RELEASES_URL} target="_blank" rel="noopener noreferrer">
          {t.download.verifyLink} ↗
        </a>
        <a className="pointer-events-auto underline underline-offset-4 hover:text-paper" href={SOURCE_URL} target="_blank" rel="noopener noreferrer">
          {t.footer.source} ↗
        </a>
      </p>
    </div>
  );

  return (
    <section id="generique" className="bg-ink py-24 sm:py-32">
      {body}
      <div className="mt-20">{final}</div>
    </section>
  );
}
