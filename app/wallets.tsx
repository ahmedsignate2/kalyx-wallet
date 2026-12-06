import { IconDisc, NovaHero, Pulse, Rise } from '../ui/nova';
import { ScreenHeader, Pressable as KPressable, Button, Card, Screen } from '../ui/kit';
import { ConfirmUnlock } from '../ui/ConfirmUnlock';
import { Icon } from '../ui/icon';
import { useState } from 'react';
import { View, Text, TextInput, Alert, ScrollView } from 'react-native';
import { router } from 'expo-router';
import { fonts, spacing, useTheme, fontSize, radii } from '../ui/theme';
import { useWallet } from '../lib/walletStore';
import { walletDisplayName, walletPosition } from '../lib/walletNames';
import { useT } from '../lib/settingsStore';
import { toast } from '../lib/toast';
import { WalletAvatar, AvatarPicker } from '../ui/avatarArt';

export default function Wallets() {
  const { colors, typography } = useTheme();
  const t = useT();
  const wallets = useWallet((s) => s.wallets);
  const activeWalletId = useWallet((s) => s.activeWalletId);
  const setActiveWallet = useWallet((s) => s.setActiveWallet);
  const renameWallet = useWallet((s) => s.renameWallet);
  const removeWallet = useWallet((s) => s.removeWallet);

  const [editing, setEditing] = useState<string | null>(null);
  const [editLabel, setEditLabel] = useState('');
  const [avatarFor, setAvatarFor] = useState<string | null>(null);
  const [removing, setRemoving] = useState<string | null>(null);

  const onRemove = (id: string, label: string) => {
    if (wallets.length <= 1) {
      toast.warning(t('cannotTitle'), t('cannotDeleteLast'));
      return;
    }
    // Le code de l'app vit dans les coffres : le dernier portefeuille à clé reste.
    if (!wallets.some((w) => w.id !== id && w.type !== 'watch')) {
      toast.warning(t('cannotTitle'), t('errLastKeyWallet'));
      return;
    }
    Alert.alert(
      t('deleteWalletQ'),
      t('deleteWalletBody').replace('{label}', label),
      [
        { text: t('cancel'), style: 'cancel' },
        // Confirmé ici, EXÉCUTÉ seulement après le code (ou la biométrie) : irréversible.
        { text: t('deleteAction'), style: 'destructive', onPress: () => setRemoving(id) },
      ],
    );
  };

  return (
    <Screen layout="form">
      <ScreenHeader />
      <NovaHero icon="wallets" title={t('myWallets')} subtitle={t('eachWalletOwnPhrase')} />

      <ScrollView
        style={{ flex: 1, marginTop: spacing(1) }}
        contentContainerStyle={{ gap: spacing(1.5), paddingBottom: spacing(2) }}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
      >
        {wallets.map((w, i) => {
          const active = w.id === activeWalletId;
          if (editing === w.id) {
            return (
              <Card padding="xl" gap="md" key={w.id} style={{ gap: spacing(1) }}>
                <TextInput value={editLabel} onChangeText={setEditLabel} autoFocus placeholder={t('walletNamePlaceholder')} placeholderTextColor={colors.textSecondary} style={{ color: colors.text, fontSize: fontSize.lg }} />
                <Button label={t('saveAction')} onPress={() => { renameWallet(w.id, editLabel); setEditing(null); }} />
              </Card>
            );
          }
          return (
            <Rise key={w.id} delay={Math.min(i, 8) * 50}>
            <KPressable
              onPress={() => setActiveWallet(w.id)}
              accessibilityRole="radio"
              accessibilityState={{ selected: active }}
              accessibilityLabel={walletDisplayName(w, walletPosition(wallets, w.id), t)}
            >
              <Card padding="xl" gap="md" style={{ borderColor: active ? 'rgba(221,181,101,0.45)' : colors.border, borderRadius: radii.xl, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
                <KPressable onPress={() => setAvatarFor(w.id)} hitSlop={6} accessibilityLabel={t('a11yChangeAvatar')} style={{ marginRight: spacing(1.5) }}>
                  <WalletAvatar walletId={w.id} size={44} />
                </KPressable>
                <View style={{ flex: 1 }}>
                  <Text style={typography.body}>{walletDisplayName(w, walletPosition(wallets, w.id), t)}</Text>
                  {w.type === 'watch' ? (
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4, marginTop: 2 }}>
                      <Icon name="eye" size={12} color={colors.textSecondary} />
                      <Text style={{ color: colors.textSecondary, fontSize: fontSize.xs, fontFamily: fonts.semibold }}>{t('watchBadge')}</Text>
                    </View>
                  ) : null}
                  {active ? (
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 2 }}>
                      <Pulse size={7} />
                      <Text style={{ color: colors.warm, fontSize: fontSize.sm, fontFamily: fonts.semibold }}>{t('activeLabel')}</Text>
                    </View>
                  ) : null}
                </View>
                {/*
                  Ces deux actions étaient un EMOJI (✏️) et un « ✕ » texte, sans
                  libellé pour le lecteur d'écran. L'emoji est interdit (§19), et
                  son rendu change selon la plateforme et la police.
                */}
                <KPressable
                  onPress={() => { setEditing(w.id); setEditLabel(walletDisplayName(w, walletPosition(wallets, w.id), t)); }}
                  hitSlop={10}
                  accessibilityLabel={t('name')}
                  // Écart > 2 × hitSlop : les zones tactiles de « renommer » et « supprimer » ne se chevauchent plus.
                  style={{ marginRight: spacing(3) }}
                >
                  <IconDisc name="sign" size={34} />
                </KPressable>
                <KPressable onPress={() => onRemove(w.id, walletDisplayName(w, walletPosition(wallets, w.id), t))} hitSlop={10} accessibilityLabel={t('deleteAction')}>
                  <IconDisc name="close" tone="danger" size={34} />
                </KPressable>
              </Card>
            </KPressable>
            </Rise>
          );
        })}
      </ScrollView>

      <View style={{ flexDirection: 'row', gap: spacing(1.5) }}>
        <View style={{ flex: 1 }}>
          <Button label={t('importAction')} variant="outline" onPress={() => router.push('/import-wallet')} />
        </View>
        <View style={{ flex: 1 }}>
          <Button label={t('createAction')} onPress={() => router.push('/create-wallet')} />
        </View>
      </View>
      <Button label={t('watchAction')} variant="outline" onPress={() => router.push('/watch-wallet')} />
      {avatarFor ? <AvatarPicker walletId={avatarFor} visible onClose={() => setAvatarFor(null)} /> : null}
      <ConfirmUnlock
        visible={removing !== null}
        title={t('deleteWalletQ')}
        perform={async (unlock) => {
          if (removing) await removeWallet(removing, unlock);
        }}
        onDone={() => setRemoving(null)}
        onCancel={() => setRemoving(null)}
      />
    </Screen>
  );
}
