/**
 * ICÔNES EN RELIEF des quatre gestes de l'accueil (Acheter, Recevoir, Envoyer,
 * Rendement) : pièce, bac, flèche sur socle, barres et pièces. Dessin vectoriel
 * (net à toute taille, léger) avec une matière argentée en Nuit, graphite en
 * Crème : un dégradé pour la face, un plus sombre pour la tranche, ce qui donne
 * le volume sans image.
 */
import { useId } from 'react';
import Svg, { Defs, Ellipse, G, LinearGradient, Path, Rect, Stop } from 'react-native-svg';
import { useTheme } from './theme';

export type ReliefName = 'buy' | 'receive' | 'send' | 'yield';

export function ReliefIcon({ name, size = 34 }: { name: ReliefName; size?: number }) {
  const { mode } = useTheme();
  const dark = mode === 'dark';
  const id = useId().replace(/:/g, '');
  const face = `f${id}`;
  const edge = `e${id}`;
  // Nuit : argent (clair en haut). Crème : graphite. `ink` = gravure (le « + », les anneaux).
  const [f0, f1] = dark ? ['#FFFFFF', '#B4B5BC'] : ['#55565C', '#1D1D21'];
  const [e0, e1] = dark ? ['#8F9097', '#5C5D64'] : ['#2B2B30', '#0E0E10'];
  const ink = dark ? '#4B4C53' : '#E9E9EE';
  const F = `url(#${face})`;
  const E = `url(#${edge})`;
  return (
    <Svg width={size} height={size} viewBox="0 0 32 32">
      <Defs>
        <LinearGradient id={face} x1="0" y1="0" x2="0" y2="1">
          <Stop offset="0" stopColor={f0} />
          <Stop offset="1" stopColor={f1} />
        </LinearGradient>
        <LinearGradient id={edge} x1="0" y1="0" x2="0" y2="1">
          <Stop offset="0" stopColor={e0} />
          <Stop offset="1" stopColor={e1} />
        </LinearGradient>
      </Defs>
      {name === 'buy' ? (
        <G>
          {/* Pièce couchée : tranche, face, anneau gravé, « + ». */}
          <Ellipse cx={16} cy={18.4} rx={12} ry={9.2} fill={E} />
          <Ellipse cx={16} cy={15.8} rx={12} ry={9.2} fill={F} />
          <Ellipse cx={16} cy={15.8} rx={8.6} ry={6.4} fill="none" stroke={ink} strokeOpacity={0.35} strokeWidth={1} />
          <Path d="M16 12.2v7.2M12.4 15.8h7.2" stroke={ink} strokeWidth={2.2} strokeLinecap="round" />
        </G>
      ) : name === 'receive' ? (
        <G>
          {/* Bac : bords qui montent, fond en relief ; flèche qui y descend. */}
          <Path d="M4.5 18.5 8 11.5h3.2M20.8 11.5H24l3.5 7" fill="none" stroke={F} strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round" />
          <Path d="M4.5 20.2h6.3l2 2.8h6.4l2-2.8h6.3v5.3a2.5 2.5 0 0 1-2.5 2.5H7a2.5 2.5 0 0 1-2.5-2.5v-5.3Z" fill={E} />
          <Path d="M4.5 18.5h6.3l2 2.8h6.4l2-2.8h6.3v5.3a2.5 2.5 0 0 1-2.5 2.5H7a2.5 2.5 0 0 1-2.5-2.5v-5.3Z" fill={F} />
          <Path d="M16 3.5v13M11 11.8l5 5 5-5" fill="none" stroke={F} strokeWidth={2.6} strokeLinecap="round" strokeLinejoin="round" />
        </G>
      ) : name === 'send' ? (
        <G>
          {/* Flèche qui monte d'un socle. */}
          <Ellipse cx={16} cy={25.6} rx={10.5} ry={3.8} fill={E} />
          <Ellipse cx={16} cy={24.4} rx={10.5} ry={3.8} fill={F} />
          <Path d="M16 23.2V4.5M10.2 10.3 16 4.5l5.8 5.8" fill="none" stroke={F} strokeWidth={2.7} strokeLinecap="round" strokeLinejoin="round" />
        </G>
      ) : (
        <G>
          {/* Rendement : barres qui montent, pile de pièces, étincelle. */}
          <Rect x={3} y={18.5} width={4.4} height={9.5} rx={1.2} fill={F} />
          <Rect x={8.8} y={14} width={4.4} height={14} rx={1.2} fill={F} />
          <Rect x={14.6} y={9.5} width={4.4} height={18.5} rx={1.2} fill={F} />
          {[25.6, 22.6, 19.6].map((y) => (
            <G key={y}>
              <Ellipse cx={24.4} cy={y + 1.1} rx={5.4} ry={2.2} fill={E} />
              <Ellipse cx={24.4} cy={y} rx={5.4} ry={2.2} fill={F} />
            </G>
          ))}
          <Path d="M26 3.2c.3 1.7 1 2.4 2.7 2.7-1.7.3-2.4 1-2.7 2.7-.3-1.7-1-2.4-2.7-2.7 1.7-.3 2.4-1 2.7-2.7Z" fill={F} />
        </G>
      )}
    </Svg>
  );
}
