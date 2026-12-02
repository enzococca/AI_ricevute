import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { Alert, ScrollView, Text, TextInput } from 'react-native';
import { getAuthor, getOpenAIKey, setAuthor, setOpenAIKey } from '../src/services/keys';
import { useApp } from '../src/ui/AppContext';
import { Button } from '../src/ui/Button';
import { colors, ui } from '../src/ui/theme';

export default function Settings() {
  const { first } = useLocalSearchParams<{ first?: string }>();
  const { kick, refresh } = useApp();
  const [key, setKey] = useState('');
  const [hasKey, setHasKey] = useState(false);
  const [author, setAuthorState] = useState('');

  useEffect(() => {
    getOpenAIKey().then((k) => setHasKey(!!k));
    getAuthor().then(setAuthorState);
  }, []);

  async function save() {
    const k = key.trim();
    if (k && !(k.startsWith('sk-') && k.length > 20)) {
      return Alert.alert('Chiave non valida', "La chiave OpenAI inizia con 'sk-'.");
    }
    if (k) await setOpenAIKey(k);
    await setAuthor(author);
    refresh();
    kick();
    router.back();
  }

  return (
    <ScrollView contentInsetAdjustmentBehavior="automatic" style={ui.screen} contentContainerStyle={{ padding: 16 }} keyboardShouldPersistTaps="handled">
      {first ? (
        <Text style={[ui.title, { marginBottom: 8 }]}>Inserisci la tua chiave OpenAI per analizzare gli scontrini</Text>
      ) : null}
      <Text style={ui.label}>Chiave OpenAI {hasKey ? '(già salvata: lascia vuoto per non cambiarla)' : ''}</Text>
      <TextInput
        style={ui.input}
        value={key}
        onChangeText={setKey}
        placeholder="sk-..."
        autoCapitalize="none"
        autoCorrect={false}
        secureTextEntry
      />
      <Text style={[ui.muted, { marginTop: 4 }]}>
        Salvata solo nel Portachiavi di questo dispositivo. Le foto vengono inviate a OpenAI per l'analisi.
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
          onPress={() => Alert.alert('Rimuovere la chiave?', undefined, [
            { text: 'Annulla', style: 'cancel' },
            { text: 'Rimuovi', style: 'destructive', onPress: async () => { await setOpenAIKey(''); setHasKey(false); } },
          ])}
        >
          Rimuovi chiave OpenAI
        </Text>
      )}
    </ScrollView>
  );
}
