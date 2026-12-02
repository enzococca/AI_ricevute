import { Stack, router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { ActionSheetIOS, Alert, FlatList, Platform, Pressable, Text, useWindowDimensions, View } from 'react-native';
import { getProject, listReceipts, saveProject } from '../../src/db/repo';
import { totalEur } from '../../src/logic/excel';
import { formatNumberIt } from '../../src/logic/format';
import { addPhotos } from '../../src/services/capture';
import { shareExcel, sharePdf, shareProjectFile } from '../../src/services/share';
import { useApp, useLoad } from '../../src/ui/AppContext';
import { Button } from '../../src/ui/Button';
import { NameDialog } from '../../src/ui/NameDialog';
import { ReceiptForm } from '../../src/ui/ReceiptForm';
import { ReceiptRow } from '../../src/ui/ReceiptRow';
import { colors, ui } from '../../src/ui/theme';

export default function ProjectScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { db, refresh, kick } = useApp();
  const project = useLoad(() => getProject(db, id), [id]);
  const receipts = useLoad(() => listReceipts(db, id), [id]) ?? [];
  const { width } = useWindowDimensions();
  const wide = width >= 768;
  const [selected, setSelected] = useState<string | null>(null);
  const [renaming, setRenaming] = useState(false);
  const { total, missing } = totalEur(receipts);

  const run = (fn: () => Promise<void>) => fn().catch((e) => Alert.alert('Errore', e instanceof Error ? e.message : String(e)));

  async function add(source: 'camera' | 'library') {
    const { added, duplicates } = await addPhotos(db, id, source);
    refresh();
    kick();
    if (duplicates) Alert.alert('Foto già presenti', `${duplicates} foto erano già nel progetto e sono state ignorate.${added ? `\nAggiunte: ${added}.` : ''}`);
  }

  function more() {
    const actions = ['Esporta Excel', 'Esporta PDF', 'Condividi progetto', 'Rinomina progetto', 'Elimina progetto', 'Annulla'];
    const handle = (i: number) => {
      if (i === 0) run(() => shareExcel(db, id));
      if (i === 1) run(() => sharePdf(db, id));
      if (i === 2) run(() => shareProjectFile(db, id));
      if (i === 3) setRenaming(true);
      if (i === 4) confirmDelete();
    };
    if (Platform.OS === 'ios') {
      ActionSheetIOS.showActionSheetWithOptions({ options: actions, cancelButtonIndex: 5, destructiveButtonIndex: 4 }, handle);
    } else {
      Alert.alert('Progetto', undefined, [
        ...actions.slice(0, 5).map((text, i) => ({ text, onPress: () => handle(i), style: i === 4 ? ('destructive' as const) : undefined })),
        { text: 'Annulla', style: 'cancel' as const },
      ]);
    }
  }

  function confirmDelete() {
    Alert.alert('Eliminare il progetto?', 'Il progetto e i suoi scontrini spariranno da questo dispositivo.', [
      { text: 'Annulla', style: 'cancel' },
      {
        text: 'Elimina', style: 'destructive',
        onPress: () => run(async () => {
          if (!project) return;
          await saveProject(db, { ...project, deleted: true, updatedAt: new Date().toISOString() });
          refresh();
          router.back();
        }),
      },
    ]);
  }

  const open = (rid: string) => (wide ? setSelected(rid) : router.push(`/receipt/${rid}`));

  const list = (
    <View style={{ flex: 1 }}>
      <View style={[ui.card, { marginBottom: 10 }]}>
        <Text style={ui.muted}>Totale</Text>
        <Text style={ui.total}>
          {formatNumberIt(total, 2)} €{missing ? <Text style={ui.muted}>{`  (${missing} senza importo)`}</Text> : null}
        </Text>
      </View>
      <FlatList
        contentInsetAdjustmentBehavior="automatic"
        data={receipts}
        keyExtractor={(r) => r.id}
        renderItem={({ item }) => <ReceiptRow r={item} selected={wide && item.id === selected} onPress={() => open(item.id)} />}
        ListEmptyComponent={<Text style={[ui.muted, { padding: 20 }]}>Nessuno scontrino: usa Fotocamera o Galleria.</Text>}
      />
      <View style={[ui.row, { padding: 8, paddingBottom: 28, flexWrap: 'wrap' }]}>
        <Button half title="Fotocamera" onPress={() => run(() => add('camera'))} />
        <Button half title="Galleria" onPress={() => run(() => add('library'))} />
        <Button half title="Esporta Excel" kind="secondary" onPress={() => run(() => shareExcel(db, id))} />
        <Button half title="Esporta PDF" kind="secondary" onPress={() => run(() => sharePdf(db, id))} />
      </View>
    </View>
  );

  return (
    <View style={ui.screen}>
      <Stack.Screen
        options={{
          title: project?.name ?? 'Scontrini',
          headerRight: () => (
            <Pressable onPress={more} hitSlop={10}>
              <Text style={{ color: colors.primary, fontSize: 16 }}>Altro</Text>
            </Pressable>
          ),
        }}
      />
      {wide ? (
        <View style={{ flex: 1, flexDirection: 'row' }}>
          <View style={{ width: Math.min(460, width * 0.45), borderRightWidth: 1, borderRightColor: colors.border }}>{list}</View>
          <View style={{ flex: 1, backgroundColor: '#fff' }}>
            {selected ? (
              <ReceiptForm id={selected} onDeleted={() => setSelected(null)} />
            ) : (
              <Text style={[ui.muted, { padding: 24 }]}>Seleziona uno scontrino.</Text>
            )}
          </View>
        </View>
      ) : (
        list
      )}
      <NameDialog
        visible={renaming}
        title="Rinomina progetto"
        initial={project?.name}
        onCancel={() => setRenaming(false)}
        onSubmit={(name) => run(async () => {
          if (!project) return;
          await saveProject(db, { ...project, name, updatedAt: new Date().toISOString() });
          setRenaming(false);
          refresh();
        })}
      />
    </View>
  );
}
