/**
 * Les onglets principaux (Accueil, Explorer, Activité, Réglages, et Gagner
 * hors barre) dans un VRAI navigateur d'onglets.
 *
 * Avant, passer d'un onglet à l'autre faisait un `router.replace` dans la pile :
 * l'écran quitté était détruit, l'arrivant remonté de zéro (listes, graphiques,
 * lectures du cache) pendant l'animation — d'où les saccades et les instants de
 * fond nu. Ici chaque onglet est monté une fois puis GARDÉ : y revenir est
 * immédiat, avec son défilement et son état ; le navigateur y garde sa page
 * ouverte sans rechargement.
 *
 * Sans `freezeOnBlur` : avec le glissement entre onglets, un onglet restait
 * parfois gelé à son retour sur iOS — page blanche jusqu'à repartir et revenir.
 */
import { Tabs } from 'expo-router/tabs';
import { Easing } from 'react-native';
import { AppTabBar } from '../../ui/tabs';
import { ProfileDrawerHost } from '../../ui/ProfileDrawer';
import { useTheme } from '../../ui/theme';
import { useReduceMotion } from '../../lib/reduceMotion';

export default function TabsLayout() {
  const { colors } = useTheme();
  const reduce = useReduceMotion();
  return (
    <>
    <Tabs
      backBehavior="history"
      tabBar={(props) => <AppTabBar {...props} />}
      screenOptions={{
        headerShown: false,
        lazy: true,
        sceneStyle: { backgroundColor: colors.bg },
        // Glissement court + fondu : l'onglet d'arrivée vient du côté où il est dans la barre.
        animation: reduce ? 'none' : 'shift',
        transitionSpec: { animation: 'timing', config: { duration: 220, easing: Easing.out(Easing.cubic) } },
      }}
    >
      <Tabs.Screen name="home" />
      <Tabs.Screen name="markets" />
      <Tabs.Screen name="browser" />
      <Tabs.Screen name="activity" />
      {/* Réglages : hors de la barre (2026-12), ouverts depuis le tiroir de l'avatar. */}
      <Tabs.Screen name="menu" options={{ href: null }} />
      {/* Gagner : onglet du navigateur (gardé monté, les tuiles de l'accueil y mènent), hors de la barre. */}
      <Tabs.Screen name="earn" options={{ href: null }} />
    </Tabs>
    <ProfileDrawerHost />
    </>
  );
}
