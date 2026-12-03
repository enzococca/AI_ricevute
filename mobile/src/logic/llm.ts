/**
 * Fornitori del modello che legge gli scontrini. Tutti espongono l'API "chat/completions"
 * compatibile OpenAI, quindi cambia solo indirizzo, modello e chiave.
 */
export type ProviderId = 'openai' | 'gemini' | 'openrouter' | 'ollama' | 'custom';

export interface ProviderPreset {
  id: ProviderId;
  label: string;
  /** Endpoint completo; vuoto se lo indica l'utente (Ollama, personalizzato). */
  url: string;
  model: string;
  needsKey: boolean;
  /** Supporta response_format json_schema strict. */
  structured: boolean;
  keyHint: string;
  keyUrl?: string;
  note: string;
}

export const PROVIDERS: Record<ProviderId, ProviderPreset> = {
  gemini: {
    id: 'gemini', label: 'Google Gemini', url: 'https://generativelanguage.googleapis.com/v1beta/openai/chat/completions',
    model: 'gemini-flash-lite-latest', needsKey: true, structured: true, keyHint: 'AIza...',
    keyUrl: 'https://aistudio.google.com/apikey', note: 'Gratuito con un account Google (limiti giornalieri).',
  },
  openai: {
    id: 'openai', label: 'OpenAI', url: 'https://api.openai.com/v1/chat/completions',
    model: 'gpt-4o', needsKey: true, structured: true, keyHint: 'sk-...',
    keyUrl: 'https://platform.openai.com/api-keys', note: 'A pagamento.',
  },
  openrouter: {
    id: 'openrouter', label: 'OpenRouter (modelli open)', url: 'https://openrouter.ai/api/v1/chat/completions',
    model: 'qwen/qwen2.5-vl-72b-instruct:free', needsKey: true, structured: false, keyHint: 'sk-or-...',
    keyUrl: 'https://openrouter.ai/keys', note: 'Modelli open gratuiti; disponibilità variabile.',
  },
  ollama: {
    id: 'ollama', label: 'Ollama (sul tuo computer)', url: '', model: 'qwen2.5vl', needsKey: false, structured: false,
    keyHint: '', note: 'Il telefono deve essere sulla stessa rete Wi-Fi del computer con Ollama acceso.',
  },
  custom: {
    id: 'custom', label: 'Altro (compatibile OpenAI)', url: '', model: '', needsKey: false, structured: false,
    keyHint: 'chiave (se richiesta)', note: 'Indirizzo base del servizio, es. https://.../v1',
  },
};

export const PROVIDER_ORDER: ProviderId[] = ['gemini', 'openai', 'openrouter', 'ollama', 'custom'];
export const DEFAULT_PROVIDER: ProviderId = 'gemini';

export interface LlmSettings {
  provider: ProviderId;
  model?: string;
  url?: string;
}

export interface LlmConfig {
  provider: ProviderId;
  label: string;
  url: string;
  model: string;
  apiKey: string | null;
  structured: boolean;
}

function endpoint(provider: ProviderId, raw: string): string | null {
  let u = raw.trim().replace(/\/+$/, '');
  if (!u) return null;
  if (!/^https?:\/\//i.test(u)) u = `http://${u}`;
  if (/\/chat\/completions$/.test(u)) return u;
  if (provider === 'ollama') {
    if (!/:\d+$/.test(u.replace(/^https?:\/\//i, '').split('/')[0])) u = u.replace(/^(https?:\/\/[^/]+)/i, '$1:11434');
    if (!/\/v1$/.test(u)) u = `${u}/v1`;
  }
  return `${u}/chat/completions`;
}

/** Configurazione pronta per l'uso, o null se manca qualcosa (chiave, indirizzo, modello). */
export function resolveLlm(settings: LlmSettings, apiKey: string | null): LlmConfig | null {
  const p = PROVIDERS[settings.provider] ?? PROVIDERS[DEFAULT_PROVIDER];
  const key = apiKey?.trim() || null;
  if (p.needsKey && !key) return null;
  const url = p.url || endpoint(p.id, settings.url ?? '');
  const model = settings.model?.trim() || p.model;
  if (!url || !model) return null;
  return { provider: p.id, label: p.label, url, model, apiKey: key, structured: p.structured };
}
