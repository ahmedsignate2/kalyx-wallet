/**
 * ListRow / TokenRow — ligne de liste (64 dp, §2.6). Posée sur la Surface du
 * groupe ; l'état pressé change le FOND (Crépuscule), pas l'échelle.
 * TokenRow : icône, nom + solde, valeur + variation (signe + flèche + couleur :
 * la couleur n'est jamais la seule info, §2.4).
 */
import React from 'react';
import { decimalSeparator } from '../../src';
import { View, type StyleProp, type ViewStyle } from 'react-native';
import { Pressable as RNPressable } from 'react-native';
import { Text } from './Text';
import { useFallbackLogo } from './useFallbackLogo';
import { TokenIcon } from './TokenIcon';
import { Sparkline } from './MarketRow';
import { Icon } from '../icon';
import { useTheme } from '../theme';
import { space, TOKEN_ROW_HEIGHT, radii } from '../tokens';

/** Fond Crépuscule pendant l'appui (pas de scale sur une ligne de liste). */
function PressedBackground({ onPress, pressedColor, children }: { onPress: () => void; pressedColor: string; children: React.ReactNode }) {
  return (
    <RNPressable onPress={onPress} accessibilityRole="button" style={({ pressed }) => ({ backgroundColor: pressed ? pressedColor : 'transparent' })}>
      {children}
    </RNPressable>
  );
}

export function ListRow({ left, title, subtitle, right, onPress, chevron, divider, wrap, style }: {
  left?: React.ReactNode; title: string; subtitle?: string; right?: React.ReactNode; onPress?: () => void; chevron?: boolean;
  /** Trait au-dessus de la ligne (toutes sauf la première d'un groupe). */
  divider?: boolean;
  /** Titre et sous-titre sur plusieurs lignes au lieu d'être tronqués. */
  wrap?: boolean;
  style?: StyleProp<ViewStyle>;
}) {
  const { colors } = useTheme();
  const lines = wrap ? undefined : 1;
  const content = (
    <View style={[{ minHeight: TOKEN_ROW_HEIGHT, flexDirection: 'row', alignItems: 'center', gap: space[3], paddingHorizontal: space[4], paddingVertical: wrap ? space[2] : 0 }, divider ? { borderTopWidth: 1, borderTopColor: colors.border } : null, style]}>
      {React.isValidElement(left) && left.type === Icon ? (
        // Icône nue → disque Orbite, comme les disques d'action (Nova).
        <View style={{ width: 36, height: 36, borderRadius: radii.full, backgroundColor: colors.surface2, alignItems: 'center', justifyContent: 'center' }}>
          <Icon name={(left.props as { name: React.ComponentProps<typeof Icon>['name'] }).name} size={18} color={(left.props as { color?: string }).color ?? colors.text} />
        </View>
      ) : left}
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text variant="bodyStrong" numberOfLines={lines}>{title}</Text>
        {subtitle ? <Text variant="caption" tone="secondary" numberOfLines={lines}>{subtitle}</Text> : null}
      </View>
      {right ? <View style={{ flexShrink: 0, marginLeft: 4 }}>{right}</View> : null}
      {chevron ? <Icon name="chevron" size={16} color={colors.textTertiary} /> : null}
    </View>
  );
  if (!onPress) return content;
  return (
    <PressedBackground onPress={onPress} pressedColor={colors.surface3}>
      {content}
    </PressedBackground>
  );
}

export function TokenRow({
  symbol, name, logo, address, balance, fiat, changePct, onPress, hidden, chainId, chainBadge, spark,
}: {
  symbol: string; name: string; logo?: string | null; address?: string;
  /** Solde formaté (« 1.42 ETH »). */ balance: string;
  /** Valeur formatée (« 4 210,00 € »). */ fiat?: string;
  changePct?: number | null; onPress?: () => void; hidden?: boolean;
  /** Réseau du jeton : sert à retrouver un logo manquant dans la liste du réseau. */ chainId?: string;
  /** Logo du réseau en pastille. */ chainBadge?: string | null;
  /** Cours sur 7 jours : une mini-courbe entre le nom et la valeur (comme la maquette). */ spark?: number[];
}) {
  const { colors } = useTheme();
  const up = (changePct ?? 0) >= 0;
  const resolvedLogo = useFallbackLogo(chainId, address, logo);
  // Une variation qui s'arrondit à 0,0 % n'apprend rien : « −0,0 % » n'est plus affiché.
  const showChange = changePct != null && Math.abs(changePct) >= 0.05;
  return (
    <ListRow
      onPress={onPress}
      left={<TokenIcon symbol={symbol} logo={resolvedLogo} seed={address ?? symbol} badge={chainBadge} />}
      title={name}
      subtitle={hidden ? '••••' : balance}
      right={
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: space[3] }}>
        {spark && spark.length > 1 && !hidden ? <Sparkline data={spark} color={spark[spark.length - 1] >= spark[0] ? colors.up : colors.down} width={56} height={26} /> : null}
        <View style={{ alignItems: 'flex-end' }}>
          <Text variant="bodyStrong" tabular numberOfLines={1}>{hidden ? '••••' : fiat ?? '—'}</Text>
          {showChange && !hidden ? (
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
              <Icon name={up ? 'trendUp' : 'trendDown'} size={14} color={up ? colors.up : colors.down} />
              <Text variant="caption" tone={up ? 'up' : 'down'} tabular>
                {up ? '+' : '−'}{Math.abs(changePct).toFixed(1).replace('.', decimalSeparator())} %
              </Text>
            </View>
          ) : null}
        </View>
        </View>
      }
    />
  );
}
