import * as DocumentPicker from 'expo-document-picker';
import { File } from 'expo-file-system';
import { readAsStringAsync } from 'expo-file-system/legacy';
import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { ActivityIndicator, Text, View } from 'react-native';
import { getProject } from '../src/db/repo';
import { deviceFileIO } from '../src/services/fileIO';
import { importProject } from '../src/services/projectFile';
import { useApp } from '../src/ui/AppContext';
import { Button } from '../src/ui/Button';
import { colors, ui } from '../src/ui/theme';

type Result = { projectId: string; name: string; nuovi: number; aggiornati: number; eliminati: number };

async function readBase64(uri: string): Promise<string> {
  try {
    return await new File(uri).base64();
  } catch {
    return readAsStringAsync(uri, { encoding: 'base64' }); // content:// su Android
  }
}

export default function ImportScreen() {
  const { uri } = useLocalSearchParams<{ uri?: string }>();
  const { db, refresh, kick } = useApp();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<Result | null>(null);

  async function run(fileUri: string) {
    setBusy(true);
    setError(null);
    try {
      const summary = await importProject(db, deviceFileIO, await readBase64(fileUri));
      const project = await getProject(db, summary.projectId);
      setResult({ ...summary, name: project?.name ?? '' });
      refresh();
      kick(); // eventuali scontrini ancora da analizzare
    } catch (e) {
      setError(e instanceof Error && e.message === 'File non valido'
        ? 'Il file non è un progetto Scontrini valido.'
        : e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  useEffect(() => {
    if (uri) run(uri);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [uri]);

  async function pick() {
    const res = await DocumentPicker.getDocumentAsync({ type: '*/*', copyToCacheDirectory: true });
    if (res.canceled || !res.assets[0]) return;
    run(res.assets[0].uri);
  }

  return (
    <View style={[ui.screen, { padding: 16 }]}>
      {busy && <ActivityIndicator size="large" style={{ marginTop: 40 }} />}
      {!busy && result && (
        <View style={ui.card}>
          <Text style={ui.title}>Progetto "{result.name}" importato</Text>
          <Text style={{ marginTop: 8, fontSize: 16 }}>
            Importati: {result.nuovi} nuovi, {result.aggiornati} aggiornati, {result.eliminati} eliminati
          </Text>
          <View style={{ marginTop: 12 }}>
            <Button title="Apri progetto" onPress={() => router.replace(`/project/${result.projectId}`)} />
          </View>
        </View>
      )}
      {!busy && error && <Text style={{ color: colors.danger, marginTop: 16, fontSize: 16 }}>{error}</Text>}
      {!busy && !result && (
        <View style={{ marginTop: 16 }}>
          <Text style={ui.muted}>
            Scegli un file .scontrini ricevuto da un'altra persona. Gli scontrini verranno uniti a quelli già presenti:
            per ogni scontrino vale la modifica più recente.
          </Text>
          <View style={{ marginTop: 12 }}>
            <Button title="Scegli file" onPress={() => pick().catch((e) => setError(String(e)))} />
          </View>
        </View>
      )}
    </View>
  );
}
