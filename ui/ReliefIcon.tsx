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

export type TabGlyph = 'home' | 'bars' | 'swap' | 'compass' | 'activity';

/**
 * Icônes de la BARRE DU BAS, traits épais et arrondis : maison, barres,
 * flèches en cercle, boussole, liste. Onglet actif : matière argentée (Nuit) ou
 * graphite (Crème) ; inactif : la couleur passée, à plat.
 */
export function TabIcon({ name, size = 24, color, on }: { name: TabGlyph; size?: number; color: string; on: boolean }) {
  const { mode } = useTheme();
  const id = useId().replace(/:/g, '');
  const g = `t${id}`;
  const [a, b] = mode === 'dark' ? ['#FFFFFF', '#B9BAC1'] : ['#4A4B51', '#16161A'];
  const ink = on ? `url(#${g})` : color;
  const sw = 2.3;
  const line = { fill: 'none', stroke: ink, strokeWidth: sw, strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const };
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      <Defs>
        {/* En coordonnées de l'icône : un trait horizontal (hauteur nulle) prend aussi le dégradé. */}
        <LinearGradient id={g} x1="0" y1="3" x2="0" y2="21" gradientUnits="userSpaceOnUse">
          <Stop offset="0" stopColor={a} />
          <Stop offset="1" stopColor={b} />
        </LinearGradient>
      </Defs>
      {name === 'home' ? (
        <Path d="M3.8 10.6 12 3.9l8.2 6.7v8.6a1.9 1.9 0 0 1-1.9 1.9h-3.4v-5.6a1 1 0 0 0-1-1h-3.8a1 1 0 0 0-1 1v5.6H5.7a1.9 1.9 0 0 1-1.9-1.9v-8.6Z" {...line} />
      ) : name === 'bars' ? (
        <G>
          <Rect x={4} y={12.5} width={3.6} height={6.5} rx={1} fill={ink} />
          <Rect x={10.2} y={8.5} width={3.6} height={10.5} rx={1} fill={ink} />
          <Rect x={16.4} y={4.5} width={3.6} height={14.5} rx={1} fill={ink} />
          <Path d="M3.5 21.2h17" {...line} />
        </G>
      ) : name === 'swap' ? (
        <G>
          <Path d="M19.2 9.5A7.6 7.6 0 0 0 6 6.4L4.6 7.8M4.8 14.5A7.6 7.6 0 0 0 18 17.6l1.4-1.4" {...line} />
          <Path d="M4.4 3.8v4.3h4.3M19.6 20.2v-4.3h-4.3" {...line} />
        </G>
      ) : name === 'compass' ? (
        <G>
          <Ellipse cx={12} cy={12} rx={8.7} ry={8.7} {...line} />
          <Path d="M15.6 8.4 13.4 13.4 8.4 15.6l2.2-5 5-2.2Z" fill={ink} stroke={ink} strokeWidth={1} strokeLinejoin="round" />
        </G>
      ) : (
        <G>
          <Path d="M9 7h11M9 12h11M9 17h11" {...line} />
          <Rect x={3.6} y={5.6} width={2.8} height={2.8} rx={0.9} fill={ink} />
          <Rect x={3.6} y={10.6} width={2.8} height={2.8} rx={0.9} fill={ink} />
          <Rect x={3.6} y={15.6} width={2.8} height={2.8} rx={0.9} fill={ink} />
        </G>
      )}
    </Svg>
  );
}

export type GlowName = 'bell' | 'scan' | 'security';

/**
 * Icônes des boutons ronds de l'en-tête (cloche, QR, bouclier) : trait arrondi
 * avec un HALO doux. Le halo est le même tracé, plus large et presque
 * transparent, sous le trait : il reste net à 24 px, sans flou. En Crème, pas
 * de halo (une lueur claire sur fond clair ne se voit pas, elle salit).
 */
export function GlowIcon({ name, size = 24, color }: { name: GlowName; size?: number; color: string }) {
  const { mode } = useTheme();
  const glow = mode === 'dark';
  const shapes = (stroke: string, width: number, opacity: number, fills: boolean) => {
    const s = { fill: 'none', stroke, strokeWidth: width, strokeOpacity: opacity, strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const };
    const dot = fills ? { fill: stroke, fillOpacity: opacity } : { fill: 'none' };
    if (name === 'bell') {
      return (
        <G>
          <Path d="M6.4 16.4V11a5.6 5.6 0 0 1 11.2 0v5.4l1.7 1.9H4.7l1.7-1.9Z" {...s} />
          <Path d="M12 4.2v1.2M10 20.3a2 2 0 0 0 4 0M17.9 3.4a4.4 4.4 0 0 1 2 3.6" {...s} />
          <Ellipse cx={20.1} cy={9.7} rx={0.7} ry={0.7} {...dot} />
        </G>
      );
    }
    if (name === 'scan') {
      // Vrai motif de QR sur une grille : trois repères (carré + point) et des modules espacés.
      const M = 1.25;
      const mods: [number, number][] = [
        [11.4, 6.3], [11.4, 8.7], // entre les deux repères du haut
        [6.3, 11.4], [8.7, 11.4], [11.4, 11.4], [14.1, 11.4], [16.6, 11.4], // rangée du milieu
        [11.4, 14.1], [11.4, 16.6], // sous le centre
        [14.1, 14.1], [16.6, 14.1], [15.35, 15.35], [14.1, 16.6], [16.6, 16.6], // coin bas droit en damier
      ];
      const thin = { ...s, strokeWidth: width * 0.75 };
      return (
        <G>
          <Path d="M3.5 7.2V5.6a2.1 2.1 0 0 1 2.1-2.1h1.6M16.8 3.5h1.6a2.1 2.1 0 0 1 2.1 2.1v1.6M20.5 16.8v1.6a2.1 2.1 0 0 1-2.1 2.1h-1.6M7.2 20.5H5.6a2.1 2.1 0 0 1-2.1-2.1v-1.6" {...s} />
          {[[6.1, 6.1], [13.7, 6.1], [6.1, 13.7]].map(([x, y]) => (
            <G key={`f${x}-${y}`}>
              <Rect x={x} y={y} width={4.2} height={4.2} rx={1} {...thin} />
              {fills ? <Rect x={x + 1.5} y={y + 1.5} width={1.2} height={1.2} rx={0.3} {...dot} /> : null}
            </G>
          ))}
          {fills ? mods.map(([x, y]) => <Rect key={`${x}-${y}`} x={x} y={y} width={M} height={M} rx={0.3} {...dot} />) : null}
        </G>
      );
    }
    return (
      <G>
        <Path d="M12 3.4 19 6v5.3c0 4.4-3 7.7-7 9.3-4-1.6-7-4.9-7-9.3V6l7-2.6Z" {...s} />
        <Path d="M8.9 12.1 11.1 14.3 15.3 10" {...s} />
      </G>
    );
  };
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      {/* Halo : deux passes larges et très transparentes, puis le trait. */}
      {glow ? shapes(color, name === 'scan' ? 4 : 5.2, name === 'scan' ? 0.06 : 0.08, false) : null}
      {glow ? shapes(color, name === 'scan' ? 2.8 : 3.4, name === 'scan' ? 0.12 : 0.16, false) : null}
      {shapes(color, name === 'scan' ? 1.7 : 1.9, 1, true)}
    </Svg>
  );
}
