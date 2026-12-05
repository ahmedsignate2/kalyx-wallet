/**
 * Envoie des CAPTURES d'écran à l'IA de l'utilisateur (BYOK) pour un audit
 * visuel. Il faut un modèle qui lit les images (Claude, GPT-4o, Gemini) ;
 * sinon le fournisseur répond une erreur, affichée telle quelle.
 */
import { useAiStore } from '../aiStore';
import { anthropicBodyExtras, anthropicMaxTokens, anthropicText, buildAiRequestParams } from '../aiConfig';

export interface Shot { name: string; b64: string }

export async function askVision(prompt: string, shots: Shot[]): Promise<string> {
  const { provider, apiKey, customUrl, customModel, isEnabled } = useAiStore.getState();
  if (!isEnabled || !apiKey) return 'Copilote IA non activé.';
  const { url, headers, model } = buildAiRequestParams(provider, apiKey, customUrl, customModel);
  const labels = shots.map((s, i) => `Image ${i + 1} : écran ${s.name}`).join('\n');
  const body =
    provider === 'anthropic'
      ? {
          model,
          max_tokens: anthropicMaxTokens(model, 2500),
          ...anthropicBodyExtras(model),
          messages: [{ role: 'user', content: [{ type: 'text', text: `${prompt}\n\n${labels}` }, ...shots.map((s) => ({ type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: s.b64 } }))] }],
        }
      : {
          model,
          messages: [{ role: 'user', content: [{ type: 'text', text: `${prompt}\n\n${labels}` }, ...shots.map((s) => ({ type: 'image_url', image_url: { url: `data:image/jpeg;base64,${s.b64}` } }))] }],
        };
  try {
    const res = await fetch(url, { method: 'POST', headers, body: JSON.stringify(body) });
    const data = (await res.json().catch(() => ({}))) as { error?: { message?: string }; choices?: { message?: { content?: string } }[] };
    if (!res.ok) return `Erreur ${res.status} : ${data?.error?.message ?? 'le modèle ne lit peut-être pas les images'}`;
    return (provider === 'anthropic' ? anthropicText(data) : data.choices?.[0]?.message?.content) ?? 'Réponse vide.';
  } catch (e) {
    return `Réseau : ${e instanceof Error ? e.message : 'erreur'}`;
  }
}
