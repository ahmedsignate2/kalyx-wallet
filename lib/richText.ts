/**
 * Mise en forme LÉGÈRE des réponses de l'IA. Les modèles écrivent en Markdown
 * (**gras**, listes « - », `code`) : affiché tel quel, l'utilisateur voyait
 * des astérisques partout. Pur et testé ; aucun HTML, aucun lien cliquable
 * (une réponse de modèle ne doit pas pouvoir pousser vers une URL).
 */
export type Inline = { text: string; bold?: boolean; italic?: boolean; code?: boolean };
export type Block =
  | { kind: 'p'; inline: Inline[] }
  | { kind: 'h'; inline: Inline[] }
  | { kind: 'li'; marker: string; inline: Inline[] };

/** **gras**, *italique* / _italique_, `code`. Les marqueurs non fermés restent du texte. */
export function parseInline(src: string): Inline[] {
  const out: Inline[] = [];
  const re = /(\*\*[^*\n]+?\*\*|__[^_\n]+?__|`[^`\n]+?`|\*[^*\s][^*\n]*?\*|_[^_\s][^_\n]*?_)/g;
  let last = 0;
  let m: RegExpExecArray | null;
  while ((m = re.exec(src))) {
    if (m.index > last) out.push({ text: src.slice(last, m.index) });
    const tok = m[0];
    if (tok.startsWith('**') || tok.startsWith('__')) out.push({ text: tok.slice(2, -2), bold: true });
    else if (tok.startsWith('`')) out.push({ text: tok.slice(1, -1), code: true });
    else out.push({ text: tok.slice(1, -1), italic: true });
    last = m.index + tok.length;
  }
  if (last < src.length) out.push({ text: src.slice(last) });
  return out.filter((s) => s.text.length > 0);
}

export function parseRich(text: string): Block[] {
  const blocks: Block[] = [];
  let para: string[] = [];
  const flush = () => {
    if (para.length) blocks.push({ kind: 'p', inline: parseInline(para.join(' ')) });
    para = [];
  };
  for (const raw of text.replace(/\r/g, '').split('\n')) {
    const line = raw.trim();
    if (!line) { flush(); continue; }
    const h = line.match(/^#{1,6}\s+(.*)$/);
    const ul = line.match(/^[-*•]\s+(.*)$/);
    const ol = line.match(/^(\d{1,2})[.)]\s+(.*)$/);
    if (h) { flush(); blocks.push({ kind: 'h', inline: parseInline(h[1]) }); }
    else if (ul) { flush(); blocks.push({ kind: 'li', marker: '•', inline: parseInline(ul[1]) }); }
    else if (ol) { flush(); blocks.push({ kind: 'li', marker: `${ol[1]}.`, inline: parseInline(ol[2]) }); }
    else para.push(line);
  }
  flush();
  return blocks;
}

/** Texte brut (copie dans le presse-papier) : sans les marqueurs. */
export function plainText(text: string): string {
  return parseRich(text)
    .map((b) => `${b.kind === 'li' ? `${b.marker} ` : ''}${b.inline.map((i) => i.text).join('')}`)
    .join('\n');
}
