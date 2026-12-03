import { DEFAULT_PROVIDER, PROVIDERS, resolveLlm } from '../llm';

test('Gemini: endpoint compatibile OpenAI di Google e modello flash', () => {
  const g = PROVIDERS.gemini;
  expect(g.url).toBe('https://generativelanguage.googleapis.com/v1beta/openai/chat/completions');
  expect(g.model).toBe('gemini-flash-lite-latest');
  expect(g.needsKey).toBe(true);
});

test('senza chiave OpenAI il fornitore suggerito è Gemini', () => {
  expect(DEFAULT_PROVIDER).toBe('gemini');
});

test('resolveLlm: chiave obbligatoria mancante -> null', () => {
  expect(resolveLlm({ provider: 'gemini' }, null)).toBeNull();
  expect(resolveLlm({ provider: 'gemini' }, '  ')).toBeNull();
});

test('resolveLlm: preset con modello personalizzato', () => {
  expect(resolveLlm({ provider: 'gemini', model: ' gemini-2.5-pro ' }, 'AIza-x')).toEqual({
    provider: 'gemini', label: 'Google Gemini', url: PROVIDERS.gemini.url, model: 'gemini-2.5-pro', apiKey: 'AIza-x', structured: true,
  });
  expect(resolveLlm({ provider: 'openai', model: '' }, 'sk-x')?.model).toBe('gpt-4o');
});

test('Ollama: niente chiave, indirizzo del computer completato con porta e percorso', () => {
  expect(resolveLlm({ provider: 'ollama', url: '192.168.1.20' }, null)).toMatchObject({
    url: 'http://192.168.1.20:11434/v1/chat/completions', apiKey: null, structured: false,
  });
  expect(resolveLlm({ provider: 'ollama', url: 'http://mac.local:11434/' }, null)?.url).toBe('http://mac.local:11434/v1/chat/completions');
  expect(resolveLlm({ provider: 'ollama', url: '' }, null)).toBeNull();
});

test('personalizzato: URL base compatibile OpenAI completato con /chat/completions', () => {
  expect(resolveLlm({ provider: 'custom', url: 'https://api.example.com/v1', model: 'm' }, 'k')?.url).toBe('https://api.example.com/v1/chat/completions');
  expect(resolveLlm({ provider: 'custom', url: 'https://api.example.com/v1', model: '' }, 'k')).toBeNull();
});
