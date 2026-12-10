import { prettyModel } from './aiModelName';

it('nom de modèle lisible', () => {
  expect(prettyModel('claude-sonnet-5-5', 'Anthropic')).toBe('Claude Sonnet 5.5');
  expect(prettyModel('claude-3-5-haiku-20241022', 'Anthropic')).toBe('Anthropic · claude-3-5-haiku-20241022');
  expect(prettyModel('gpt-4o-mini', 'OpenAI')).toBe('GPT-4o-mini');
  expect(prettyModel('deepseek-chat', 'DeepSeek')).toBe('DeepSeek chat');
  expect(prettyModel('llama-3.1-8b', 'Groq')).toBe('Groq · llama-3.1-8b');
  expect(prettyModel('', 'Groq')).toBe('Groq');
});
