import * as SecureStore from 'expo-secure-store';

const OPENAI_KEY = 'openai_api_key';
const AUTHOR_KEY = 'author_name';

export async function getOpenAIKey(): Promise<string | null> {
  return (await SecureStore.getItemAsync(OPENAI_KEY)) || null;
}

export async function setOpenAIKey(k: string): Promise<void> {
  const v = k.trim();
  if (v) await SecureStore.setItemAsync(OPENAI_KEY, v);
  else await SecureStore.deleteItemAsync(OPENAI_KEY);
}

export async function getAuthor(): Promise<string> {
  return (await SecureStore.getItemAsync(AUTHOR_KEY)) ?? '';
}

export async function setAuthor(name: string): Promise<void> {
  await SecureStore.setItemAsync(AUTHOR_KEY, name.trim());
}
