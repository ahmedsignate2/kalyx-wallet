'use client';

import { useEffect, useState } from 'react';
import { STORES, DIRECT_APK_URL, type StoreEntry } from '../lib/stores';
import { RELEASE_LATEST_URL, SOURCE_URL, TESTERS_GROUP_URL } from '../lib/links';
import { useRelayText } from './relay-i18n';

type Status = 'detecting' | 'redirecting' | 'manual';

/** Relais Kalyx : dit si un code de parrainage existe (oui/non, jamais à qui il appartient). */
const RELAY_URL = 'https://kalyx-ton-proxy.ahamedsignate2.workers.dev';

/**
 * Aiguillage /download : détecte l'appareil et redirige vers le store adapté,
 * sans jamais coder ce lien en dur dans l'app (le bouton « Partager » de
 * l'app pointe toujours ici, cf. lib/appLinks.ts). Ajouter un store plus
 * tard = une entrée dans web/lib/stores.ts, rien à changer ici ni dans l'app
 * déjà installée chez les utilisateurs.
 */
export function DownloadRelay() {
  const [status, setStatus] = useState<Status>('detecting');
  const [store, setStore] = useState<StoreEntry | null>(null);
  const [isIOS, setIsIOS] = useState(false);
  const [isDirectApk, setIsDirectApk] = useState(false);
  const tx = useRelayText();
  /** Code de parrainage du lien (?ref=…) : même alphabet que l'app (lib/referral.ts). */
  const [ref, setRef] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    const ua = navigator.userAgent.toLowerCase();
    const code = (new URLSearchParams(window.location.search).get('ref') ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '');
    const validRef = /^[23456789ABCDEFGHJKMNPQRSTUVWXYZ]{7}$/.test(code) ? code : null;

    if (/iphone|ipad|ipod/.test(ua)) {
      setIsIOS(true);
      setStatus('manual');
      return;
    }

    const matched = STORES.find((s) => s.match(ua)) ?? null;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const redirect = () => {
      setStatus('redirecting');
      if (matched) {
        setStore(matched);
        window.location.href = matched.deepLink;
      } else {
        setIsDirectApk(true);
        window.location.href = DIRECT_APK_URL;
      }
      timer = setTimeout(() => setStatus('manual'), 1500);
    };
    if (!validRef) {
      redirect();
      return () => clearTimeout(timer);
    }
    // Code d'ami : on vérifie qu'il existe AVANT d'annoncer une invitation. Code inconnu :
    // page normale. Relais injoignable : on affiche quand même (l'app revérifie le code).
    let alive = true;
    fetch(`${RELAY_URL}/referral/code?code=${validRef}`)
      .then((r) => r.json() as Promise<{ valid?: boolean }>)
      .then((j) => j.valid === true)
      .catch(() => true)
      .then((ok) => {
        if (!alive) return;
        if (!ok) return redirect();
        // Copier dans le presse-papier demande un geste : on attend l'appui sur le bouton.
        setRef(validRef);
        setStore(matched);
        setIsDirectApk(!matched);
        setStatus('manual');
      });
    return () => { alive = false; clearTimeout(timer); };
  }, []);

  const downloadWithCode = async () => {
    if (!ref) return;
    try {
      await navigator.clipboard.writeText(`Kalyx ${ref}`);
      setCopied(true);
    } catch {
      // Presse-papier refusé : le code reste affiché, la personne peut le taper.
    }
    setTimeout(() => { window.location.href = store ? store.deepLink : DIRECT_APK_URL; }, 400);
  };

  if (ref && !isIOS) {
    return (
      <div className="mt-8 flex w-full max-w-sm flex-col items-center gap-5">
        <div className="w-full rounded-3xl border border-white/10 bg-white/5 p-6">
          <p className="text-lg font-medium text-paper">{tx.invitedTitle}</p>
          <p className="mt-4 font-mono text-4xl tracking-[0.2em] text-paper">{ref}</p>
          <p className="mt-4 text-sm leading-relaxed text-mist">{tx.invitedBody}</p>
        </div>
        <button onClick={downloadWithCode} className="inline-flex h-12 w-full items-center justify-center rounded-full bg-paper px-6 text-sm font-medium text-ink">
          {copied ? tx.codeCopied : tx.downloadWithCode}
        </button>
        <a href={TESTERS_GROUP_URL} target="_blank" rel="noopener noreferrer" className="text-sm text-mist underline underline-offset-4 hover:text-paper">{tx.testers}</a>
      </div>
    );
  }

  return (
    <div className="mt-8 flex flex-col items-center gap-5">
      <p className="text-mist">
        {isIOS
          ? tx.iosSoon
          : status === 'manual'
            ? tx.manual
            : tx.redirecting}
      </p>

      {store && status === 'manual' && (
        <a href={store.deepLink} className="inline-flex h-12 items-center rounded-full bg-paper px-6 text-sm font-medium text-ink">
          {tx.openStore(store.label)}
        </a>
      )}

      <div className="flex flex-col items-center gap-3">
        {STORES.map((s) => (
          <a key={s.id} href={s.webUrl} className="text-sm text-mist underline underline-offset-4 hover:text-paper">
            {s.label}
          </a>
        ))}
        <a href={DIRECT_APK_URL} download className="text-sm text-mist underline underline-offset-4 hover:text-paper">
          {tx.directApk}
        </a>
      </div>

      <a href={TESTERS_GROUP_URL} target="_blank" rel="noopener noreferrer" className="text-sm font-medium text-paper underline underline-offset-4">
        {tx.testers}
      </a>

      {isDirectApk && status === 'manual' && (
        <p className="max-w-xs text-xs text-mist/70">{tx.noStore}</p>
      )}

      <p className="max-w-sm text-xs leading-relaxed text-mist/60">
        {tx.verify}{' '}
        <a href={RELEASE_LATEST_URL} target="_blank" rel="noopener noreferrer" className="underline underline-offset-4 hover:text-paper">{tx.releases}</a>
        {' · '}
        <a href={SOURCE_URL} target="_blank" rel="noopener noreferrer" className="underline underline-offset-4 hover:text-paper">{tx.source}</a>.
      </p>
    </div>
  );
}
