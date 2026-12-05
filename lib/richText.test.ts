import { parseInline, parseRich, plainText } from './richText';

describe('mise en forme des réponses IA', () => {
  it('gras, italique, code', () => {
    expect(parseInline('Ton **ETH** a *baissé* de `2 %`')).toEqual([
      { text: 'Ton ' }, { text: 'ETH', bold: true }, { text: ' a ' }, { text: 'baissé', italic: true }, { text: ' de ' }, { text: '2 %', code: true },
    ]);
  });
  it('un marqueur non fermé reste du texte', () => {
    expect(parseInline('prix * 2 et **oups')).toEqual([{ text: 'prix * 2 et **oups' }]);
  });
  it('listes à puces et numérotées, titres, paragraphes', () => {
    const b = parseRich('### Bilan\nSur 24 h :\n- **ETH** −17 €\n- SOL −13 €\n\n1. Un\n2) Deux');
    expect(b.map((x) => x.kind)).toEqual(['h', 'p', 'li', 'li', 'li', 'li']);
    expect(b[2]).toEqual({ kind: 'li', marker: '•', inline: [{ text: 'ETH', bold: true }, { text: ' −17 €' }] });
    expect(b[5]).toMatchObject({ marker: '2.' });
  });
  it('texte brut pour la copie, sans astérisques', () => {
    expect(plainText('**Total** : 10 €\n- *ETH*')).toBe('Total : 10 €\n• ETH');
  });
});
