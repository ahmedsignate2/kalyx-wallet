/** EmptyState — un écran vide invite à une action (§6). Icône, phrase, bouton. */
import { View } from 'react-native';
import { useTheme } from '../theme';
import { Text } from './Text';
import { Button } from './Button';
import { Icon, type IconName } from '../icon';
import { space, radius } from '../tokens';

export function EmptyState({ icon, title, body, actionLabel, onAction }: { icon: IconName; title: string; body?: string; actionLabel?: string; onAction?: () => void }) {
  const { tints } = useTheme();
  return (
    <View style={{ alignItems: 'center', paddingVertical: space[8], paddingHorizontal: space[6], gap: space[3] }}>
      {/* Refonte 2026-11 : pastille or unie (plus de dégradé pêche → mauve). */}
      <View style={{ width: 56, height: 56, borderRadius: radius.round, alignItems: 'center', justifyContent: 'center', backgroundColor: tints.earn.bg }}>
        <Icon name={icon} size={24} color={tints.earn.ink} />
      </View>
      <Text variant="title2" style={{ textAlign: 'center' }}>{title}</Text>
      {body ? <Text variant="bodySecondary" tone="secondary" style={{ textAlign: 'center' }}>{body}</Text> : null}
      {actionLabel && onAction ? <Button label={actionLabel} onPress={onAction} variant="secondary" size="md" style={{ marginTop: space[2] }} /> : null}
    </View>
  );
}
