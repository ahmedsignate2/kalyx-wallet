/** Nom lisible du modèle : « claude-sonnet-5-5 » → « Claude Sonnet 5.5 » ; le fournisseur devant, en court. */
export function prettyModel(model: string, provider: string): string {
  const m = model.trim();
  const claude = /^claude-([a-z]+)-(\d+)(?:-(\d+))?/i.exec(m);
  const name = claude
    ? `Claude ${claude[1][0].toUpperCase()}${claude[1].slice(1)} ${claude[2]}${claude[3] && claude[3].length <= 2 ? `.${claude[3]}` : ''}`
    : m.replace(/^gpt/i, 'GPT').replace(/^deepseek-/i, 'DeepSeek ').replace(/^gemini-/i, 'Gemini ');
  if (!name) return provider;
  return /^(Claude|GPT|DeepSeek|Gemini)/.test(name) ? name : `${provider} · ${name}`;
}
