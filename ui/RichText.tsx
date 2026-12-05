/**
 * Réponse de l'IA mise en forme : gras, italique, code, listes, titres
 * (lib/richText.ts, testé). Pas de lien cliquable ni d'HTML.
 */
import { View } from 'react-native';
import { Text } from './kit';
import { fontFamily } from './tokens';
import { parseRich, type Inline } from '../lib/richText';

export function RichText({ text, color, codeBg, size = 15, lineHeight = 21 }: { text: string; color: string; codeBg: string; size?: number; lineHeight?: number }) {
  const blocks = parseRich(text);
  const spans = (inl: Inline[], bold = false) =>
    inl.map((s, i) => (
      <Text
        key={i}
        style={{
          color,
          fontSize: s.code ? size - 1 : size,
          lineHeight,
          fontFamily: s.bold || bold ? fontFamily.bold : fontFamily.regular,
          fontStyle: s.italic ? 'italic' : 'normal',
          ...(s.code ? { fontFamily: 'monospace', backgroundColor: codeBg } : null),
        }}
      >
        {s.text}
      </Text>
    ));
  return (
    <View style={{ gap: 6 }}>
      {blocks.map((b, i) =>
        b.kind === 'li' ? (
          <View key={i} style={{ flexDirection: 'row', gap: 8, paddingLeft: 2 }}>
            <Text style={{ color, fontSize: size, lineHeight, fontFamily: fontFamily.bold, minWidth: 14 }}>{b.marker}</Text>
            <Text selectable style={{ flex: 1, color, fontSize: size, lineHeight }}>{spans(b.inline)}</Text>
          </View>
        ) : (
          <Text key={i} selectable style={{ color, fontSize: size, lineHeight }}>{spans(b.inline, b.kind === 'h')}</Text>
        ),
      )}
    </View>
  );
}
