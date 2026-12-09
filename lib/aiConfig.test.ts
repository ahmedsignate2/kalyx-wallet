import { AI_ERROR_KEYS, aiErrorCodeFromStatus, aiErrorFromHttp, aiLanguageDirective, aiLanguageName, formatAiError, withAiLanguage, type AiErrorCode } from './aiConfig';

// Traducteur factice : renvoie la clé, avec un gabarit {status} pour la clé qui en a un.
const tr = (k: string) => ((k as string) === 'aiErrorUnknownStatus' ? 'unknown {status}' : `[${k as string}]`);

describe('aiErrorCodeFromStatus', () => {
  it.each<[number, AiErrorCode]>([
    [401, 'invalid_key'],
    [403, 'invalid_key'],
    [402, 'quota'],
    [429, 'quota'],
    [400, 'model_or_url'],
    [404, 'model_or_url'],
    [500, 'provider_down'],
    [503, 'provider_down'],
    [418, 'unknown_status'],
  ])('HTTP %i → %s', (status, code) => {
    expect(aiErrorCodeFromStatus(status)).toBe(code);
  });
});

describe('formatAiError', () => {
  it('traduit par la clé du code, sans texte en dur', () => {
    expect(formatAiError(tr, { code: 'invalid_key' })).toBe('[aiErrorInvalidKey]');
    expect(formatAiError(tr, { code: 'no_key' })).toBe('[copilotNotEnabled]');
  });
  it('ajoute le détail du fournisseur entre parenthèses', () => {
    expect(formatAiError(tr, aiErrorFromHttp(503, 'high demand'))).toBe('[aiErrorProviderDown] (high demand)');
  });
  it('insère le statut HTTP pour un code inconnu', () => {
    expect(formatAiError(tr, aiErrorFromHttp(418))).toBe('unknown 418');
  });
  it('chaque code a une clé i18n non vide', () => {
    for (const key of Object.values(AI_ERROR_KEYS)) expect(key).toMatch(/^[a-zA-Z]+$/);
  });
});

describe('aiLanguageName', () => {
  it('donne un nom de langue, jamais le code seul', () => {
    expect(aiLanguageName('ja')).toContain('Japanese');
    expect(aiLanguageName('en')).toBe('English');
    expect(aiLanguageName('fr')).toContain('French');
  });
  it("retombe sur l'anglais pour une langue inconnue ou absente", () => {
    expect(aiLanguageName('sv')).toBe('English');
    expect(aiLanguageName(undefined)).toBe('English');
  });
});

describe('aiLanguageDirective : réglages qui changent en cours de conversation', () => {
  it('suit une demande explicite de langue et ne traite pas un ancien réglage comme une erreur', () => {
    const d = aiLanguageDirective('en');
    expect(d).toMatch(/explicitly asks you to answer in another language/);
    expect(d).toMatch(/do not tell them to change the app settings/);
    expect(d).toMatch(/settings can change DURING a conversation/);
    expect(d).toMatch(/never call your earlier answer a mistake/);
    expect(d).toMatch(/never claim to know what the setting was before this message/);
  });
});

describe('aiLanguageDirective', () => {
  it("impose la langue active de l'app, nommée en clair", () => {
    expect(aiLanguageDirective('ko')).toContain('Korean');
    expect(aiLanguageDirective('de')).toContain('German');
    expect(aiLanguageDirective('ko')).toMatch(/mandatory/i);
  });
  it("retombe sur l'anglais, jamais sur le français", () => {
    expect(aiLanguageDirective(undefined)).toContain('English');
    expect(aiLanguageDirective('sv')).toContain('English');
  });
  it('se place après toute consigne fournie, même en français', () => {
    const sys = withAiLanguage('Tu es Kalyx Copilot. Réponds en français.', 'ja');
    expect(sys.startsWith('Tu es Kalyx Copilot.')).toBe(true);
    expect(sys.endsWith(aiLanguageDirective('ja'))).toBe(true);
  });
});

describe('Anthropic : modèles 5.x', () => {
  const { anthropicText, anthropicBodyExtras, anthropicMaxTokens, PROVIDER_DEFAULTS: D, buildAiRequestParams: b } = require('./aiConfig');
  it('le modèle par défaut n’est plus le 3.5 retiré', () => {
    expect(D.anthropic.model).toBe('claude-opus-5-5');
  });
  it('lit le premier bloc texte, même après une réflexion vide', () => {
    expect(anthropicText({ content: [{ type: 'thinking', thinking: '' }, { type: 'text', text: 'Bonjour' }] })).toBe('Bonjour');
    expect(anthropicText({ content: [{ type: 'text', text: 'Salut' }] })).toBe('Salut');
    expect(anthropicText({})).toBeUndefined();
  });
  it('effort léger et repli seulement pour les modèles qui les acceptent', () => {
    expect(anthropicBodyExtras('claude-opus-5-5')).toEqual({ output_config: { effort: 'low' }, fallbacks: 'default' });
    expect(anthropicBodyExtras('claude-haiku-5-5')).toEqual({ output_config: { effort: 'low' } });
    expect(anthropicBodyExtras('claude-haiku-4-5')).toEqual({});
    expect(anthropicMaxTokens('claude-opus-5-5', 60)).toBe(2000);
    expect(anthropicMaxTokens('claude-haiku-4-5', 60)).toBe(60);
    expect(b('anthropic', 'k').headers['anthropic-beta']).toBe('server-side-fallback-2026-07-01');
    expect(b('anthropic', 'k', undefined, 'claude-haiku-5-5').headers['anthropic-beta']).toBeUndefined();
  });
});
