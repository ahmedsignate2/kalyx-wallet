/**
 * Suivi GLOBAL des transactions envoyées depuis l'app (envois, échanges, or).
 *
 * Avant : le suivi d'un envoi vivait dans l'écran d'envoi et s'arrêtait dès
 * qu'on le quittait — plus de « confirmé », plus d'« échec », seulement
 * l'Historique, plus tard. Bitcoin n'était suivi nulle part.
 *
 * Ici le suivi survit à la navigation : il est persisté (identifiants et
 * montants, tous publics, aucune clé) et repris au redémarrage. À l'issue, une
 * notification ; pendant l'attente, la petite pastille de l'accueil.
 *
 * Limite : le système suspend l'app en arrière-plan. Le suivi reprend au retour
 * (ou au redémarrage) ; une notification app fermée demanderait un push serveur.
 */
import { create } from 'zustand';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { findAdapterV2, type TxWaitHint } from '../src';
import { notifyAndLog } from './notificationCenter';
import { fill, translate, type Key } from './i18n';
import { useSettings } from './settingsStore';
import { isDecoySession, onDecoyChange } from './sessionMode';

const KEY = 'kalyx.pendingTx';
/** Au-delà, on arrête de suivre en silence : l'Historique a pris le relais. */
export const TRACK_MAX_MS = 6 * 60 * 60 * 1000;
/** Une issue reste visible ce temps sur l'accueil, puis s'efface d'elle-même. */
export const DONE_VISIBLE_MS = 5000;
/** Un échec reste plus longtemps (il faut le voir), mais jamais pour toujours. */
export const FAILED_VISIBLE_MS = 30 * 60 * 1000;

export type TxOutcome = 'confirmed' | 'failed' | 'expired' | 'pending' | 'unknown';
export type TrackedStatus = 'pending' | 'confirmed' | 'failed' | 'expired';

export interface TrackedTx {
  hash: string;
  chainId: string;
  kind: 'send' | 'swap';
  /** Ce qui s'affiche dans la pastille, ex. « 0,01 ETH ». */
  short: string;
  /** Corps de la notification, ex. « 0,01 ETH · Paul ». */
  label: string;
  /** Réseaux touchés (un pont en touche deux) : leurs hausses de solde ne sont pas des réceptions. */
  chains: string[];
  at: number;
  status: TrackedStatus;
  doneAt?: number;
}

interface PendingTxState {
  items: TrackedTx[];
  load: () => Promise<void>;
  dismiss: (hash: string) => void;
}

const tr = (key: Key, label?: string) => fill(translate(useSettings.getState().language, key), { label: label ?? '' });

function persist(items: TrackedTx[]) {
  if (isDecoySession()) return;
  void AsyncStorage.setItem(KEY, JSON.stringify(items)).catch(() => {});
}

/** Ce qui mérite encore d'être gardé : en attente récente, ou issue récente (30 min). */
export function keep(items: TrackedTx[], now = Date.now()): TrackedTx[] {
  return items.filter((i) => (i.status === 'pending' ? now - i.at < TRACK_MAX_MS : now - (i.doneAt ?? i.at) < FAILED_VISIBLE_MS));
}

/** Ce que la pastille montre : la plus récente encore « à dire » (en cours, ou issue toute fraîche). */
export function visibleTx(items: TrackedTx[], now = Date.now()): TrackedTx | null {
  for (const i of items) {
    if (i.status === 'pending' && now - i.at < TRACK_MAX_MS) return i;
    const shown = i.status === 'confirmed' ? DONE_VISIBLE_MS : FAILED_VISIBLE_MS;
    if (i.status !== 'pending' && now - (i.doneAt ?? i.at) < shown) return i;
  }
  return null;
}

export const usePendingTx = create<PendingTxState>((set, get) => ({
  items: [],
  load: async () => {
    if (isDecoySession()) return set({ items: [] });
    try {
      const raw = await AsyncStorage.getItem(KEY);
      const items = keep(raw ? (JSON.parse(raw) as TrackedTx[]) : []);
      set({ items });
      for (const i of items) if (i.status === 'pending') void watch(i);
    } catch {
      /* silencieux */
    }
  },
  dismiss: (hash) => {
    const items = get().items.filter((i) => i.hash !== hash);
    set({ items });
    persist(items);
  },
}));

// Session leurre : rien de la vraie activité n'y apparaît ; à la sortie, elle revient.
onDecoyChange((on) => {
  if (on) usePendingTx.setState({ items: [] });
  else void usePendingTx.getState().load();
});

function update(hash: string, patch: Partial<TrackedTx>) {
  const items = usePendingTx.getState().items.map((i) => (i.hash === hash ? { ...i, ...patch } : i));
  usePendingTx.setState({ items });
  persist(items);
}

const running = new Set<string>();
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Attend l'issue en réessayant (réseau lent, Bitcoin) jusqu'au plafond. */
async function watch(tx: TrackedTx, hint?: TxWaitHint): Promise<TxOutcome> {
  if (running.has(tx.hash)) return 'pending';
  running.add(tx.hash);
  try {
    const adapter = findAdapterV2(tx.chainId);
    if (!adapter) return 'unknown';
    // Bitcoin : un bloc toutes les ~10 min, l'adaptateur ne fait qu'une lecture.
    const pause = tx.chainId.startsWith('bitcoin') ? 60_000 : 15_000;
    let errors = 0;
    while (Date.now() - tx.at < TRACK_MAX_MS) {
      if (!usePendingTx.getState().items.some((i) => i.hash === tx.hash)) return 'unknown'; // effacée
      let state: { status: string } | null = null;
      try {
        state = await adapter.waitForTx(tx.hash, hint);
        errors = 0;
      } catch {
        errors += 1;
      }
      if (state && (state.status === 'confirmed' || state.status === 'failed' || state.status === 'expired')) {
        const status = state.status as TrackedStatus;
        update(tx.hash, { status, doneAt: Date.now() });
        if (status === 'confirmed') notifyAndLog('tx', tx.kind === 'send' ? tr('sendConfirmTitle') : tr('notifTxConfirmedTitle'), tx.label);
        else if (status === 'failed') notifyAndLog('tx', tr('notifTxFailedTitle'), tr('notifTxFailedBody', tx.label));
        else notifyAndLog('tx', tr('notifTxExpiredTitle'), tr('notifTxExpiredBody', tx.label));
        return status;
      }
      await sleep(errors > 3 ? pause * 4 : pause);
    }
    // Plafond atteint : on s'efface sans bruit, l'Historique dira la suite.
    usePendingTx.getState().dismiss(tx.hash);
    return 'pending';
  } finally {
    running.delete(tx.hash);
  }
}

/**
 * Enregistre une transaction tout juste diffusée et la suit jusqu'à son issue.
 * Rend l'issue (pour libérer, par ex., le verrou des soldes d'un échange).
 */
export function trackTx(input: Omit<TrackedTx, 'at' | 'status' | 'doneAt' | 'chains'> & { chains?: string[]; hint?: TxWaitHint }): Promise<TxOutcome> {
  const { hint, ...rest } = input;
  const tx: TrackedTx = { ...rest, chains: input.chains ?? [input.chainId], at: Date.now(), status: 'pending' };
  const items = [tx, ...usePendingTx.getState().items.filter((i) => i.hash !== tx.hash)].slice(0, 20);
  usePendingTx.setState({ items });
  persist(items);
  return watch(tx, hint);
}

/** Un envoi, un échange ou un pont de l'app a-t-il touché ce réseau récemment ? */
export function ownActivityOn(chainId: string, withinMs = 20 * 60 * 1000, now = Date.now()): boolean {
  return usePendingTx.getState().items.some((i) => i.chains.includes(chainId) && (i.status === 'pending' || now - i.at < withinMs));
}
