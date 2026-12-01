/**
 * Chip / Badge — rayon 8, texte « micro » ou « caption ». Badge de risque (§4.7) :
 * neutre (« Aucun risque détecté », jamais en vert), attention (orange), danger (rouge).
 */
import { View } from 'react-native';
import { Pressable } from './Pressable';
import { Text } from './Text';
import { Icon, type IconName } from '../icon';
import { useTheme } from '../theme';
import { fontFamily, radius, space } from '../tokens';
import { useT } from '../../lib/settingsStore';

export function Chip({ label, selected, onPress, icon }: { label: string; selected?: boolean; onPress?: () => void; icon?: IconName }) {
  const { colors } = useTheme();
  const inner = (
    <View style={{ height: 40, paddingHorizontal: space[4], borderRadius: radius.round, backgroundColor: selected ? colors.primary : colors.surface2, borderWidth: 1, borderColor: selected ? colors.primary : colors.border, flexDirection: 'row', alignItems: 'center', gap: space[1] }}>
      {icon ? <Icon name={icon} size={16} color={selected ? colors.onPrimary : colors.text} /> : null}
      <Text style={{ fontSize: 14.5, fontFamily: fontFamily.semibold, color: selected ? colors.onPrimary : colors.text }}>{label}</Text>
    </View>
  );
  return onPress ? <Pressable onPress={onPress} accessibilityState={{ selected: !!selected }}>{inner}</Pressable> : inner;
}

export type RiskLevel = 'none' | 'warning' | 'danger';

export function RiskBadge({ level, label }: { level: RiskLevel; label?: string }) {
  const { colors } = useTheme();
  const t = useT();
  const color = level === 'danger' ? colors.danger : level === 'warning' ? colors.warning : colors.textSecondary;
  // Libellés traduits : « Aucun risque détecté » était en dur, sur un badge de
  // SÉCURITÉ — celui qu'il faut comprendre avant de signer.
  const text = label ?? (level === 'danger' ? t('riskDetected') : level === 'warning' ? t('securityRisk') : t('noKnownRisk'));
  const icon: IconName = level === 'danger' ? 'errorCircle' : level === 'warning' ? 'alert' : 'checkmark';
  return (
    <View style={{ alignSelf: 'flex-start', flexDirection: 'row', alignItems: 'center', gap: space[1], paddingHorizontal: space[2], height: 24, borderRadius: radius.chip, backgroundColor: colors.surface2, borderWidth: 1, borderColor: level === 'none' ? colors.border : color }}>
      <Icon name={icon} size={13} color={color} />
      <Text variant="micro" style={{ color }}>{text}</Text>
    </View>
  );
}
