import * as Crypto from 'expo-crypto';
import { Link, Stack, router } from 'expo-router';
import { useEffect, useState } from 'react';
import { Alert, FlatList, Pressable, Text, View } from 'react-native';
import { listProjects, saveProject } from '../src/db/repo';
import { formatNumberIt } from '../src/logic/format';
import { getLlmConfig } from '../src/services/keys';
import { useApp, useLoad } from '../src/ui/AppContext';
import { Button } from '../src/ui/Button';
import { NameDialog } from '../src/ui/NameDialog';
import { colors, ui } from '../src/ui/theme';

export default function Projects() {
  const { db, refresh } = useApp();
  const projects = useLoad(() => listProjects(db), []);
  const [creating, setCreating] = useState(false);

  useEffect(() => {
    getLlmConfig().then((k) => {
      if (!k) router.push({ pathname: '/settings', params: { first: '1' } });
    });
  }, []);

  async function create(name: string) {
    const now = new Date().toISOString();
    const id = Crypto.randomUUID();
    await saveProject(db, { id, name, createdAt: now, updatedAt: now, deleted: false });
    setCreating(false);
    refresh();
    router.push(`/project/${id}`);
  }

  return (
    <View style={ui.screen}>
      <Stack.Screen
        options={{
          headerRight: () => (
            <Link href="/settings" asChild>
              <Pressable hitSlop={10}><Text style={{ color: colors.primary, fontSize: 16 }}>Impostazioni</Text></Pressable>
            </Link>
          ),
        }}
      />
      <FlatList
        contentInsetAdjustmentBehavior="automatic"
        data={projects ?? []}
        keyExtractor={(p) => p.id}
        contentContainerStyle={{ paddingBottom: 20 }}
        renderItem={({ item }) => (
          <Pressable style={ui.card} onPress={() => router.push(`/project/${item.id}`)}>
            <View style={ui.row}>
              <View style={{ flex: 1 }}>
                <Text style={ui.title}>{item.name}</Text>
                <Text style={ui.muted}>{item.count === 1 ? '1 scontrino' : `${item.count} scontrini`}</Text>
              </View>
              <Text style={ui.total}>{formatNumberIt(item.totalEur, 2)} €</Text>
            </View>
          </Pressable>
        )}
        ListEmptyComponent={<Text style={[ui.muted, { padding: 20 }]}>Nessun progetto.</Text>}
      />
      <View style={[ui.row, { padding: 8, paddingBottom: 28 }]}>
        <Button title="Nuovo progetto" onPress={() => setCreating(true)} />
        <Button title="Importa progetto" kind="secondary" onPress={() => router.push('/import')} />
      </View>
      <NameDialog visible={creating} title="Nuovo progetto" onCancel={() => setCreating(false)} onSubmit={(n) => create(n).catch((e) => Alert.alert('Errore', String(e)))} />
    </View>
  );
}
