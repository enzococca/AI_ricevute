import * as SecureStore from 'expo-secure-store';
import { DEFAULT_PROVIDER, PROVIDERS, resolveLlm, type LlmConfig, type LlmSettings, type ProviderId } from '../logic/llm';

const AUTHOR_KEY = 'author_name';
const PROVIDER_KEY = 'llm_provider';

/** La chiave OpenAI mantiene il nome usato dalla prima versione. */
const keyName = (p: ProviderId) => (p === 'openai' ? 'openai_api_key' : `api_key_${p}`);
const modelName = (p: ProviderId) => `llm_model_${p}`;
const urlName = (p: ProviderId) => `llm_url_${p}`;

async function get(name: string): Promise<string | null> {
  return (await SecureStore.getItemAsync(name)) || null;
}

async function put(name: string, value: string): Promise<void> {
  const v = value.trim();
  if (v) await SecureStore.setItemAsync(name, v);
  else await SecureStore.deleteItemAsync(name);
}

export async function getApiKey(p: ProviderId): Promise<string | null> {
  return get(keyName(p));
}

export async function setApiKey(p: ProviderId, k: string): Promise<void> {
  await put(keyName(p), k);
}

/** Fornitore scelto; chi ha già una chiave OpenAI resta su OpenAI. */
export async function getProvider(): Promise<ProviderId> {
  const saved = (await get(PROVIDER_KEY)) as ProviderId | null;
  if (saved && saved in PROVIDERS) return saved;
  return (await getApiKey('openai')) ? 'openai' : DEFAULT_PROVIDER;
}

export async function getLlmSettings(p?: ProviderId): Promise<LlmSettings> {
  const provider = p ?? (await getProvider());
  return { provider, model: (await get(modelName(provider))) ?? undefined, url: (await get(urlName(provider))) ?? undefined };
}

export async function saveLlmSettings(s: LlmSettings): Promise<void> {
  await SecureStore.setItemAsync(PROVIDER_KEY, s.provider);
  await put(modelName(s.provider), s.model ?? '');
  await put(urlName(s.provider), s.url ?? '');
}

export async function getLlmConfig(): Promise<LlmConfig | null> {
  const s = await getLlmSettings();
  return resolveLlm(s, await getApiKey(s.provider));
}

export async function getAuthor(): Promise<string> {
  return (await SecureStore.getItemAsync(AUTHOR_KEY)) ?? '';
}

export async function setAuthor(name: string): Promise<void> {
  await SecureStore.setItemAsync(AUTHOR_KEY, name.trim());
}
