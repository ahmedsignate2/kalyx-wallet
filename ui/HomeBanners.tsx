/**
 * Bannières de l'accueil : ce que Kalyx propose et que l'on ne voit pas forcément
 * (or, parrainage, NFT, rendement). Défilantes, chacune refermable pour de bon.
 * Aucun chiffre de gain promis : on décrit, on ne vend pas.
 */
import { useEffect, useState } from 'react';
import { View, Text, ScrollView, useWindowDimensions } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { router } from 'expo-router';
import { Pressable as KPressable } from './kit';
import { Icon, type IconName } from './icon';
import { GoldNugget } from './GoldPanel';
import { fonts, useTheme } from './theme';
import { useT } from '../lib/settingsStore';
import { haptic } from '../lib/haptics';

const HIDDEN_KEY = 'kalyx.bannersHidden';
const GAP = 10;

type BannerId = 'gold' | 'invite' | 'nft' | 'earn';

export function HomeBanners({ margin, onGold }: { margin: number; onGold: () => void }) {
  const { colors } = useTheme();
  const t = useT();
  const { width } = useWindowDimensions();
  const [hidden, setHidden] = useState<BannerId[] | null>(null);
  const [page, setPage] = useState(0);

  useEffect(() => {
    AsyncStorage.getItem(HIDDEN_KEY)
      .then((v) => setHidden(Array.isArray(JSON.parse(v ?? '[]')) ? JSON.parse(v ?? '[]') : []))
      .catch(() => setHidden([]));
  }, []);

  const all: { id: BannerId; title: string; body: string; cta: string; art: IconName | 'gold'; go: () => void }[] = [
    { id: 'gold', title: t('bnGoldTitle'), body: t('bnGoldBody'), cta: t('bnGoldCta'), art: 'gold', go: onGold },
    { id: 'invite', title: t('bnInviteTitle'), body: t('bnInviteBody'), cta: t('bnInviteCta'), art: 'gift', go: () => router.push('/invite') },
    { id: 'nft', title: t('bnNftTitle'), body: t('bnNftBody'), cta: t('bnNftCta'), art: 'nft', go: () => router.push('/kalyx-nfts') },
    { id: 'earn', title: t('bnEarnTitle'), body: t('bnEarnBody'), cta: t('bnEarnCta'), art: 'yield', go: () => router.navigate('/earn') },
  ];
  if (hidden === null) return null;
  const shown = all.filter((b) => !hidden.includes(b.id));
  if (shown.length === 0) return null;

  const cardW = width - margin * 2;
  const close = (id: BannerId) => {
    haptic.selection();
    const next = [...hidden, id];
    setHidden(next);
    setPage((p) => Math.max(0, Math.min(p, shown.length - 2)));
    void AsyncStorage.setItem(HIDDEN_KEY, JSON.stringify(next)).catch(() => {});
  };

  return (
    <View style={{ gap: 8 }}>
      <ScrollView
        horizontal
        snapToInterval={cardW + GAP}
        decelerationRate="fast"
        showsHorizontalScrollIndicator={false}
        style={{ marginHorizontal: -margin }}
        contentContainerStyle={{ paddingHorizontal: margin, gap: GAP }}
        onScroll={(e) => setPage(Math.round(e.nativeEvent.contentOffset.x / (cardW + GAP)))}
        scrollEventThrottle={32}
      >
        {shown.map((b) => (
          <KPressable key={b.id} onPress={() => { haptic.light(); b.go(); }} accessibilityRole="button" accessibilityLabel={b.title}
            style={{ width: cardW, minHeight: 104, borderRadius: 18, padding: 16, flexDirection: 'row', alignItems: 'center', gap: 14, backgroundColor: colors.surface1, borderWidth: 1, borderColor: colors.border }}>
            {b.art === 'gold' ? (
              <GoldNugget size={56} />
            ) : (
              <View style={{ width: 56, height: 56, borderRadius: 28, backgroundColor: colors.surface2, alignItems: 'center', justifyContent: 'center' }}>
                <Icon name={b.art} size={26} color={colors.text} />
              </View>
            )}
            <View style={{ flex: 1, gap: 3, paddingRight: 18 }}>
              <Text numberOfLines={1} style={{ fontSize: 15.5, fontFamily: fonts.bold, color: colors.text }}>{b.title}</Text>
              <Text numberOfLines={2} style={{ fontSize: 13, lineHeight: 18, color: colors.textSecondary }}>{b.body}</Text>
              <Text style={{ fontSize: 13.5, fontFamily: fonts.semibold, color: colors.text, marginTop: 2 }}>{`${b.cta} →`}</Text>
            </View>
            <KPressable onPress={() => close(b.id)} hitSlop={10} accessibilityRole="button" accessibilityLabel={t('bnHide')}
              style={{ position: 'absolute', top: 10, right: 10, width: 24, height: 24, borderRadius: 12, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.surface2 }}>
              <Icon name="close" size={12} color={colors.textSecondary} />
            </KPressable>
          </KPressable>
        ))}
      </ScrollView>
      {shown.length > 1 ? (
        <View style={{ flexDirection: 'row', justifyContent: 'center', gap: 6 }}>
          {shown.map((b, i) => (
            <View key={b.id} style={{ width: i === page ? 16 : 6, height: 6, borderRadius: 3, backgroundColor: i === page ? colors.text : colors.border }} />
          ))}
        </View>
      ) : null}
    </View>
  );
}
