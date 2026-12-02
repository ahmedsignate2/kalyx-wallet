/**
 * Envoi d'un NFT EVM (ERC-721 / ERC-1155) : destinataire, vérifications
 * (adresse, soi-même, contrat, liste blanche), récapitulatif, puis le code.
 */
import { useState } from 'react';
import * as Clipboard from 'expo-clipboard';
import { Sheet, Text, Button, Input, Card } from './kit';
import { ConfirmUnlock } from './ConfirmUnlock';
import { space } from './tokens';
import { useT } from '../lib/settingsStore';
import { toast } from '../lib/toast';
import { haptic } from '../lib/haptics';
import { friendlyTxError } from '../lib/txError';
import { useWallet } from '../lib/walletStore';
import { assertRecipientAllowed } from '../lib/whitelistStore';
import { nftRecipientError, nftTransferData, type NftStandard } from '../lib/evm/nftTransfer';
import { getAdapter, shortAddress } from '../src';

export function EvmNftSendSheet({ chainId, contract, tokenId, standard, name, onClose, onSent }: { chainId: string; contract: string; tokenId: string; standard: NftStandard; name: string; onClose: () => void; onSent: () => void }) {
  const t = useT();
  const from = useWallet((s) => s.accounts.find((a) => a.index === s.activeAccountIndex)?.evmAddress ?? '');
  const chain = getAdapter(chainId).config;
  const [recipient, setRecipient] = useState('');
  const [to, setTo] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [confirming, setConfirming] = useState(false);

  const review = async () => {
    const r = recipient.trim();
    const bad = nftRecipientError(r, from, contract);
    if (bad) return toast.error(t('nftSendTitle'), t(bad));
    setBusy(true);
    try {
      await assertRecipientAllowed(r); // liste blanche : même règle que les envois de tokens
      setTo(r);
    } catch (err) {
      toast.error(t('nftSendTitle'), friendlyTxError(err, t));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Sheet visible onClose={onClose}>
      <Text variant="title2">{t('nftSendTitle')}</Text>
      <Text variant="bodySecondary" tone="secondary" numberOfLines={2}>{name}</Text>
      {!to ? (
        <>
          <Input value={recipient} onChangeText={setRecipient} placeholder={t('nftSendToEvm')} autoCapitalize="none" autoCorrect={false} />
          <Button label={t('paste')} variant="secondary" onPress={async () => setRecipient((await Clipboard.getStringAsync()).trim())} />
          <Button label={t('next')} loading={busy} disabled={!recipient.trim()} onPress={() => void review()} />
        </>
      ) : (
        <>
          <Card style={{ gap: space[2] }}>
            <Text variant="caption" tone="secondary">{t('nftSendRecipient')}</Text>
            <Text variant="body" tabular>{shortAddress(to)}</Text>
            <Text variant="caption" tone="secondary">{chain.name} · {standard === 'ERC1155' ? 'ERC-1155' : 'ERC-721'}</Text>
          </Card>
          <Text variant="caption" tone="secondary">{t('nftSendIrreversible')}</Text>
          <Button label={t('nftSendTitle')} onPress={() => setConfirming(true)} />
          <Button label={t('back')} variant="secondary" onPress={() => setTo(null)} />
        </>
      )}
      <ConfirmUnlock
        visible={confirming}
        title={t('nftSendTitle')}
        subtitle={name}
        perform={async (unlock) => {
          const data = nftTransferData(standard, from, to!, tokenId);
          await useWallet.getState().sendRawTxOn(unlock, chainId, { to: contract, data, value: 0n, chainId: chain.evmChainId! }, { appFlow: true });
          haptic.success();
          toast.success(t('txSent'));
          onSent();
        }}
        onDone={() => setConfirming(false)}
        onCancel={() => setConfirming(false)}
      />
    </Sheet>
  );
}
