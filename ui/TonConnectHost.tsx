/**
 * Fenêtres globales TON Connect : demande de connexion, puis chaque demande de
 * transaction d'une dApp connectée. Monté à la racine, comme WalletConnect.
 *
 * Une transaction est montrée par ce qu'elle FAIT, pas par ce que la dApp en
 * dit : le bilan vient de l'émulation TonAPI (TON, jettons et NFT qui quittent
 * le portefeuille, vidage du solde, échec prévisible). Sans émulation, on le
 * dit, et on montre les montants bruts.
 */
import { useEffect, useState } from 'react';
import { ScrollView, View } from 'react-native';
import { Sheet, Text, Button, Card, RemoteIcon } from './kit';
import { ConfirmUnlock } from './ConfirmUnlock';
import { Icon } from './icon';
import { useTheme } from './theme';
import { space, radius, monoFont } from './tokens';
import { useTonConnect, pendingKey, type TcPending } from '../lib/tonconnect/store';
import { dappHost } from '../src/domain/web/dappHost';
import { useWallet } from '../lib/walletStore';
import { usePortfolioStore } from '../lib/portfolio';
import { useT } from '../lib/settingsStore';
import { toast } from '../lib/toast';
import { UserFacingError } from '../lib/txError';
import { technicalLogger } from '../lib/technicalLogger';
import { friendlyTxError } from '../lib/txError';
import { haptic } from '../lib/haptics';
import { formatTokenAmount, shortAddress, isWalletError } from '../src';
import { totalOut } from '../src/domain/tonconnect/requests';
import { blindSafe, describeTonPayload } from '../src/domain/tonconnect/payload';
import { tonNetworkId } from '../src/domain/tonconnect/signData';
import { Address } from '@ton/core';

/**
 * Erreur lisible pour l'écran de code. Un code « tc… » est traduit ; un PIN
 * faux reste tel quel (l'écran le reconnaît) ; toute autre erreur garde son
 * VRAI message — l'écran l'aurait sinon remplacée par « Transaction failed »,
 * ce qui a caché la cause du premier échec sur STON.fi.
 */
function readable(e: unknown, t: (k: never) => string, context: 'connect' | 'sign' = 'connect'): unknown {
  const msg = e instanceof Error ? e.message : String(e);
  technicalLogger.logDapp(`tonconnect: ${msg}`);
  if (isWalletError(e)) return e;
  if (msg === 'tcExpired') return new UserFacingError(t('wcErrRequestExpired' as never));
  if (msg.startsWith('tc')) return new UserFacingError(t(msg as never));
  /*
   * Connexion : « connexion impossible ». Transaction ou signature : la phrase
   * de l'entonnoir commun (frais, solde, réseau…) — « connexion impossible »
   * trompait sur un échec de diffusion. Le détail technique reste entre
   * parenthèses : c'est lui qui a permis de trouver la cause sur STON.fi.
   */
  const head = context === 'connect' ? t('connectionFailed' as never) : friendlyTxError(e, t as never);
  return new UserFacingError(`${head} (${msg.slice(0, 120)})`);
}

/** Nature des données d'un message, lue localement (jamais « data » sans plus). */
function payloadLabel(payload: Parameters<typeof describeTonPayload>[0], t: (k: never) => string): string {
  const d = describeTonPayload(payload);
  if (d.kind === 'none') return '';
  if (d.kind === 'comment') return d.text ? ` · « ${d.text.slice(0, 40)} »` : '';
  if (d.kind === 'jetton') return ` · ${t('tcMsgJetton' as never)} → ${shortAddress(d.destination)}`;
  if (d.kind === 'nft') return ` · ${t('tcMsgNft' as never)} → ${shortAddress(d.newOwner)}`;
  return ` · ${t('tcMsgCall' as never)}`;
}

function DappHeader({ name, domain, icon }: { name: string; domain: string; icon: string }) {
  const { colors } = useTheme();
  return (
    <View style={{ alignItems: 'center', gap: space[2] }}>
      {icon ? (
        <RemoteIcon uri={icon} label={name} size={56} radius={radius.input} />
      ) : (
        <View style={{ width: 56, height: 56, borderRadius: radius.input, backgroundColor: colors.surface3, alignItems: 'center', justifyContent: 'center' }}>
          <Icon name="dapps" size={26} tone="muted" />
        </View>
      )}
      <Text variant="title2" style={{ textAlign: 'center' }}>{name}</Text>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
        <Icon name="lock" size={12} tone="muted" />
        <Text variant="caption" tone="secondary">{domain}</Text>
      </View>
    </View>
  );
}

/**
 * TON n'existe que sur le compte PRINCIPAL d'une phrase (une clé TON par
 * phrase, règle de Tonkeeper). Sur un sous-compte, on l'explique avant toute
 * demande de code, et on propose d'y passer — au lieu d'une erreur après coup.
 */
function useTonAccess(): { ok: boolean; mainIndex: number } {
  const accounts = useWallet((s) => s.accounts);
  const active = useWallet((s) => s.activeAccountIndex);
  // INDEX HD (et non position dans la liste) : c'est ce que tient `activeAccountIndex` et ce qu'attend `setActiveAccount`.
  const main = accounts.find((a) => !!a.tonPublicKey);
  return { ok: !!accounts.find((a) => a.index === active)?.tonPublicKey, mainIndex: main ? main.index : -1 };
}

function TonAccessNotice({ mainIndex, message }: { mainIndex: number; message: string }) {
  const t = useT();
  const { colors } = useTheme();
  return (
    <Card style={{ borderColor: colors.warning, gap: space[3] }}>
      <View style={{ flexDirection: 'row', gap: space[2], alignItems: 'flex-start' }}>
        <Icon name="alert" size={18} color={colors.warning} />
        <Text variant="bodySecondary" style={{ flex: 1 }}>{mainIndex >= 0 ? message : t('tcNoTonForWallet')}</Text>
      </View>
      {mainIndex >= 0 ? (
        <Button label={t('tcUseMainAccount')} variant="secondary" onPress={() => { haptic.selection(); useWallet.getState().setActiveAccount(mainIndex); }} />
      ) : null}
    </Card>
  );
}

function ConnectSheet({ p }: { p: Extract<TcPending, { kind: 'connect' }> }) {
  const t = useT();
  const { approveConnect, rejectConnect } = useTonConnect.getState();
  const [confirming, setConfirming] = useState(false);
  const access = useTonAccess();
  return (
    <Sheet visible onClose={() => void rejectConnect()}>
      <DappHeader name={p.manifest.name} domain={p.domain} icon={p.manifest.iconUrl} />
      <Text variant="title2" style={{ textAlign: 'center' }}>{t('tcConnectTitle').replace('{name}', p.manifest.name)}</Text>
      {access.ok ? (
        <>
          <Text variant="bodySecondary" tone="secondary">{t('tcShares')}</Text>
          {p.proofPayload !== undefined ? <Text variant="caption" tone="secondary">{t('tcProofNote')}</Text> : null}
        </>
      ) : (
        <TonAccessNotice mainIndex={access.mainIndex} message={t('tcSubAccount')} />
      )}
      <Button label={t('connect')} onPress={() => setConfirming(true)} disabled={!access.ok} />
      <Button label={t('actionCancel')} variant="secondary" onPress={() => void rejectConnect()} />
      <ConfirmUnlock
        visible={confirming}
        title={t('confirmConnection')}
        subtitle={p.domain}
        perform={async (unlock) => {
          try {
            await approveConnect(unlock);
          } catch (e) {
            throw readable(e, t);
          }
          haptic.success();
        }}
        onDone={() => setConfirming(false)}
        onCancel={() => setConfirming(false)}
      />
    </Sheet>
  );
}

function TxSheet({ p }: { p: Extract<TcPending, { kind: 'tx' }> }) {
  const t = useT();
  const { colors } = useTheme();
  const { approveTx, rejectTx } = useTonConnect.getState();
  const activeWalletId = useWallet((s) => s.activeWalletId);
  const [confirming, setConfirming] = useState(false);
  const e = p.draft?.emulation ?? null;
  const loading = !p.draft && !p.error;
  const wrongWallet = activeWalletId !== p.session.walletId;
  // Même portefeuille mais un autre compte : le compte connecté est le principal (le seul avec TON).
  const accounts = useWallet((s) => s.accounts);
  const activeIndex = useWallet((s) => s.activeAccountIndex);
  const sessionAccount = accounts.find((a) => !!a.tonPublicKey);
  const wrongAccount = !wrongWallet && !!sessionAccount && activeIndex !== sessionAccount.index;
  const tonOut = e ? e.risk.ton : totalOut(p.tx);
  // Sans émulation, on ne signe que ce qu'on voit en entier (envois simples de TON) — voir src/domain/tonconnect/payload.ts.
  const blind = !loading && !e && !blindSafe(p.tx.messages);

  return (
    <Sheet visible onClose={() => void rejectTx(pendingKey(p))}>
      <DappHeader name={p.session.manifest.name} domain={dappHost(p.session.manifest.url)} icon={p.session.manifest.iconUrl} />
      <Text variant="title2" style={{ textAlign: 'center' }}>{t('tcTxTitle').replace('{name}', p.session.manifest.name)}</Text>

      {e?.risk.allBalance ? (
        <Card style={{ borderColor: colors.danger, flexDirection: 'row', gap: space[2], alignItems: 'center' }}>
          <Icon name="alert" size={18} color={colors.danger} />
          <Text variant="body" tone="danger" style={{ flex: 1 }}>{t('tcAllBalance')}</Text>
        </Card>
      ) : null}
      {e?.failed ? (
        <Card style={{ borderColor: colors.danger, flexDirection: 'row', gap: space[2], alignItems: 'center' }}>
          <Icon name="alert" size={18} color={colors.danger} />
          <Text variant="body" tone="danger" style={{ flex: 1 }}>{t('tcWillFail')}</Text>
        </Card>
      ) : null}

      <Card style={{ gap: space[2] }}>
        <Text variant="caption" tone="secondary">{t('tcLeaves')}</Text>
        <Text variant="body" tabular>{formatTokenAmount(tonOut, 9)} TON</Text>
        {e?.risk.jettons.map((j, i) => (
          <Text key={i} variant="body" tabular tone={j.verified ? undefined : 'danger'}>
            {formatTokenAmount(j.amount, j.decimals)} {j.symbol}{j.verified ? '' : ` · ${t('tcUnverifiedToken')}`}
          </Text>
        ))}
        {e && e.risk.nfts > 0 ? <Text variant="body" tone="danger">{t('tcNfts').replace('{count}', String(e.risk.nfts))}</Text> : null}
        {e ? <Text variant="caption" tone="secondary">{t('labelNetworkFee')} · {formatTokenAmount(e.fee, 9)} TON</Text> : null}
        <Text variant="caption" tone="tertiary">
          {loading ? t('tcSimulating') : e ? t('tcSimulated') : t('tcNoSimulation')}
        </Text>
      </Card>

      <Card style={{ gap: space[1] }}>
        {p.tx.messages.map((m, i) => (
          <View key={i} style={{ flexDirection: 'row', alignItems: 'center', gap: space[1] }}>
            <Icon name="forward" size={12} tone="muted" />
            <Text variant="caption" tone="secondary" numberOfLines={1} style={{ flex: 1 }}>
              {shortAddress(m.to)} · {formatTokenAmount(m.amount, 9)} TON{payloadLabel(m.payload, t)}{m.init ? ' · deploy' : ''}
            </Text>
          </View>
        ))}
      </Card>

      {blind ? <Text variant="caption" tone="danger">{t('tcCannotVerify')}</Text> : null}
      {wrongWallet ? <Text variant="caption" tone="danger">{t('tcWrongWallet')}</Text> : null}
      {wrongAccount ? <TonAccessNotice mainIndex={sessionAccount ? sessionAccount.index : -1} message={t('tcWrongAccount')} /> : null}
      <Button label={t('tcApprove')} onPress={() => setConfirming(true)} disabled={wrongWallet || wrongAccount || loading || !!e?.failed || blind} />
      <Button label={t('tcReject')} variant="secondary" onPress={() => void rejectTx(pendingKey(p))} />
      <ConfirmUnlock
        visible={confirming}
        title={t('tcTxTitle').replace('{name}', p.session.manifest.name)}
        subtitle={`${formatTokenAmount(tonOut, 9)} TON`}
        perform={async (unlock) => {
          try {
            await approveTx(unlock, pendingKey(p));
          } catch (err) {
            throw readable(err, t, 'sign');
          }
          usePortfolioStore.getState().invalidate();
          haptic.success();
          toast.success(t('txSent'));
        }}
        onDone={() => setConfirming(false)}
        onCancel={() => setConfirming(false)}
      />
    </Sheet>
  );
}

/**
 * Signature de DONNÉES (TON Connect `signData`). Règles d'affichage de la
 * spécification : le texte est montré TEL QUEL (police à chasse fixe, défilable) ;
 * des octets ou une cellule qu'on ne sait pas lire le sont avec un avertissement.
 * Réseau ou adresse différents de ceux connectés : refus, sans possibilité de signer.
 */
function SignDataSheet({ p }: { p: Extract<TcPending, { kind: 'signData' }> }) {
  const t = useT();
  const { colors } = useTheme();
  const { approveSignData, rejectSignData } = useTonConnect.getState();
  const activeWalletId = useWallet((s) => s.activeWalletId);
  const [confirming, setConfirming] = useState(false);
  const wrongWallet = activeWalletId !== p.session.walletId;
  const testnet = p.session.chainId !== 'ton';
  const wrongNetwork = p.payload.network !== undefined && p.payload.network !== tonNetworkId(testnet);
  let wrongFrom = false;
  if (p.payload.from !== undefined) {
    try {
      wrongFrom = !Address.parse(p.payload.from).equals(Address.parse(p.session.address));
    } catch {
      wrongFrom = true;
    }
  }
  const blocked = wrongWallet || wrongNetwork || wrongFrom;
  return (
    <Sheet visible onClose={() => void rejectSignData(pendingKey(p))}>
      <DappHeader name={p.session.manifest.name} domain={dappHost(p.session.manifest.url)} icon={p.session.manifest.iconUrl} />
      <Text variant="title2" style={{ textAlign: 'center' }}>{t('tcSignDataTitle').replace('{name}', p.session.manifest.name)}</Text>
      {p.payload.type === 'text' ? (
        <Card style={{ maxHeight: 220 }}>
          <ScrollView nestedScrollEnabled>
            <Text variant="body" selectable style={{ fontFamily: monoFont }}>{p.payload.text}</Text>
          </ScrollView>
        </Card>
      ) : (
        <Card style={{ borderColor: colors.warning, flexDirection: 'row', gap: space[2], alignItems: 'center' }}>
          <Icon name="alert" size={18} color={colors.warning} />
          <Text variant="body" tone="warning" style={{ flex: 1 }}>{t('tcSignDataUnknown')}</Text>
        </Card>
      )}
      <Text variant="caption" tone="secondary">{t('tcSignDataNote')}</Text>
      {wrongNetwork ? <Text variant="caption" tone="danger">{t('tcSignDataWrongNetwork')}</Text> : null}
      {wrongFrom ? <Text variant="caption" tone="danger">{t('tcSignDataWrongAccount')}</Text> : null}
      {wrongWallet ? <Text variant="caption" tone="danger">{t('tcWrongWallet')}</Text> : null}
      <Button label={t('sign')} onPress={() => setConfirming(true)} disabled={blocked} />
      <Button label={t('tcReject')} variant="secondary" onPress={() => void rejectSignData(pendingKey(p))} />
      <ConfirmUnlock
        visible={confirming}
        title={t('tcSignDataTitle').replace('{name}', p.session.manifest.name)}
        perform={async (unlock) => {
          try {
            await approveSignData(unlock, pendingKey(p));
          } catch (err) {
            throw readable(err, t, 'sign');
          }
          haptic.success();
        }}
        onDone={() => setConfirming(false)}
        onCancel={() => setConfirming(false)}
      />
    </Sheet>
  );
}

export function TonConnectHost() {
  const head = useTonConnect((s) => s.queue[0]);
  const hydrate = useTonConnect((s) => s.hydrate);
  // `isUnlocked` et non `!!account` : le compte reste en mémoire après verrouillage.
  const unlocked = useWallet((s) => s.isUnlocked && !!s.account);
  // Les sessions ne s'écoutent qu'une fois le portefeuille ouvert.
  useEffect(() => {
    if (unlocked) void hydrate();
  }, [unlocked, hydrate]);
  if (!head || !unlocked) return null;
  // Clé = identité de la demande : une autre demande en tête remonte la feuille (code et état repartent de zéro).
  if (head.kind === 'connect') return <ConnectSheet key={pendingKey(head)} p={head} />;
  if (head.kind === 'signData') return <SignDataSheet key={pendingKey(head)} p={head} />;
  return <TxSheet key={pendingKey(head)} p={head} />;
}
