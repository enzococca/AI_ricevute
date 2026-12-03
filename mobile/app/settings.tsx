import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { Alert, Linking, Pressable, ScrollView, Text, TextInput, View } from 'react-native';
import { PROVIDER_ORDER, PROVIDERS, resolveLlm, type ProviderId } from '../src/logic/llm';
import { getApiKey, getAuthor, getLlmSettings, getProvider, saveLlmSettings, setApiKey, setAuthor } from '../src/services/keys';
import { useApp } from '../src/ui/AppContext';
import { Button } from '../src/ui/Button';
import { colors, ui } from '../src/ui/theme';

export default function Settings() {
  const { first } = useLocalSearchParams<{ first?: string }>();
  const { kick, refresh } = useApp();
  const [provider, setProvider] = useState<ProviderId | null>(null);
  const [key, setKey] = useState('');
  const [hasKey, setHasKey] = useState(false);
  const [model, setModel] = useState('');
  const [url, setUrl] = useState('');
  const [author, setAuthorState] = useState('');

  async function choose(p: ProviderId) {
    const s = await getLlmSettings(p);
    setProvider(p);
    setKey('');
    setHasKey(!!(await getApiKey(p)));
    setModel(s.model ?? '');
    setUrl(s.url ?? '');
  }

  useEffect(() => {
    getProvider().then(choose);
    getAuthor().then(setAuthorState);
  }, []);

  if (!provider) return <View style={ui.screen} />;
  const preset = PROVIDERS[provider];
  const askUrl = !preset.url;
  const askKey = preset.needsKey || provider === 'custom';

  async function save() {
    const p = provider!;
    const k = key.trim();
    if (p === 'openai' && k && !(k.startsWith('sk-') && k.length > 20)) {
      return Alert.alert('Chiave non valida', "La chiave OpenAI inizia con 'sk-'.");
    }
    const settings = { provider: p, model, url };
    const effectiveKey = k || (await getApiKey(p));
    if (!resolveLlm(settings, effectiveKey)) {
      const missing = preset.needsKey && !effectiveKey ? 'la chiave' : askUrl && !url.trim() ? "l'indirizzo" : 'il modello';
      return Alert.alert('Impostazioni incomplete', `Manca ${missing} per ${preset.label}.`);
    }
    if (k) await setApiKey(p, k);
    await saveLlmSettings(settings);
    await setAuthor(author);
    refresh();
    kick();
    router.back();
  }

  return (
    <ScrollView contentInsetAdjustmentBehavior="automatic" style={ui.screen} contentContainerStyle={{ padding: 16 }} keyboardShouldPersistTaps="handled">
      {first ? (
        <Text style={[ui.title, { marginBottom: 8 }]}>
          Scegli il servizio che legge gli scontrini. Google Gemini è gratuito: basta una chiave del tuo account Google.
        </Text>
      ) : null}

      <Text style={ui.label}>Servizio di analisi</Text>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', marginHorizontal: -4 }}>
        {PROVIDER_ORDER.map((id) => {
          const on = id === provider;
          return (
            <Pressable
              key={id}
              accessibilityRole="radio"
              accessibilityState={{ selected: on }}
              onPress={() => choose(id)}
              style={{
                margin: 4, paddingVertical: 8, paddingHorizontal: 12, borderRadius: 16, borderWidth: 1,
                borderColor: on ? colors.primary : '#C7C7CC', backgroundColor: on ? colors.primary : 'transparent',
              }}
            >
              <Text style={{ color: on ? '#fff' : colors.text }}>{PROVIDERS[id].label}</Text>
            </Pressable>
          );
        })}
      </View>
      <Text style={[ui.muted, { marginTop: 4 }]}>{preset.note}</Text>

      {askUrl && (
        <>
          <Text style={ui.label}>{provider === 'ollama' ? 'Indirizzo del computer con Ollama' : 'Indirizzo del servizio'}</Text>
          <TextInput
            style={ui.input}
            value={url}
            onChangeText={setUrl}
            placeholder={provider === 'ollama' ? '192.168.1.20' : 'https://.../v1'}
            autoCapitalize="none"
            autoCorrect={false}
            keyboardType="url"
          />
        </>
      )}

      {askKey && (
        <>
          <Text style={ui.label}>
            Chiave {preset.label} {hasKey ? '(già salvata: lascia vuoto per non cambiarla)' : ''}
          </Text>
          <TextInput
            style={ui.input}
            value={key}
            onChangeText={setKey}
            placeholder={preset.keyHint}
            autoCapitalize="none"
            autoCorrect={false}
            secureTextEntry
          />
          {preset.keyUrl && (
            <Text style={{ color: colors.primary, marginTop: 6 }} onPress={() => Linking.openURL(preset.keyUrl!)}>
              Ottieni una chiave {preset.label} ›
            </Text>
          )}
        </>
      )}

      <Text style={ui.label}>Modello</Text>
      <TextInput
        style={ui.input}
        value={model}
        onChangeText={setModel}
        placeholder={preset.model || 'nome del modello'}
        autoCapitalize="none"
        autoCorrect={false}
      />
      <Text style={[ui.muted, { marginTop: 4 }]}>
        {preset.model ? `Lascia vuoto per usare ${preset.model}.` : 'Il modello deve saper leggere le immagini.'}
      </Text>

      <Text style={[ui.muted, { marginTop: 8 }]}>
        Le chiavi restano solo nel Portachiavi di questo dispositivo. Le foto vengono inviate al servizio scelto per l'analisi.
      </Text>

      <Text style={ui.label}>Il tuo nome</Text>
      <TextInput style={ui.input} value={author} onChangeText={setAuthorState} placeholder="Compare sugli scontrini che aggiungi" />
      <Text style={[ui.muted, { marginTop: 16 }]}>
        I tassi di cambio sono quelli del giorno dello scontrino (fonte gratuita currency-api).
      </Text>
      <Button title="Salva" onPress={() => save().catch((e) => Alert.alert('Errore', String(e)))} />
      {hasKey && (
        <Text
          style={{ color: colors.danger, textAlign: 'center', marginTop: 16 }}
          onPress={() => Alert.alert(`Rimuovere la chiave ${preset.label}?`, undefined, [
            { text: 'Annulla', style: 'cancel' },
            { text: 'Rimuovi', style: 'destructive', onPress: async () => { await setApiKey(provider, ''); setHasKey(false); } },
          ])}
        >
          Rimuovi chiave {preset.label}
        </Text>
      )}
    </ScrollView>
  );
}
