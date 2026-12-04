/**
 * « Tu as reçu… » : notification quand des fonds arrivent sans qu'on les ait
 * provoqués. Appelé par le portefeuille après chaque relecture des soldes.
 *
 * Silencieux en session leurre, et sur un réseau où l'app vient d'agir (un
 * échange ou un pont fait monter un solde : ce n'est pas une réception).
 */
import { receivedTokens } from './portfolio/receive';
import type { Holding } from './portfolio/holdings';
import { ownActivityOn } from './pendingTx';
import { notifyAndLog } from './notificationCenter';
import { translate } from './i18n';
import { useSettings } from './settingsStore';
import { isDecoySession } from './sessionMode';
import { formatTokenAmount } from '../src/domain/validation/format';

export function notifyReceipts(before: Holding[], after: Holding[]): void {
  if (isDecoySession()) return;
  const got = receivedTokens(before, after, (c) => ownActivityOn(c));
  if (got.length === 0) return;
  const parts = got.slice(0, 3).map((r) => `+${formatTokenAmount(r.delta, r.holding.decimals)} ${r.holding.symbol}`);
  notifyAndLog('tx', translate(useSettings.getState().language, 'notifRecvTitle'), parts.join(' · ') + (got.length > 3 ? ' …' : ''));
}
