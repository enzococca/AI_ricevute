import { Stack, router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { ActionSheetIOS, Alert, FlatList, Platform, Pressable, Text, useWindowDimensions, View } from 'react-native';
import { getProject, listReceipts, renameTagInProject, saveProject } from '../../src/db/repo';
import { totalEur } from '../../src/logic/excel';
import { formatNumberIt } from '../../src/logic/format';
import { filterByTag, projectTags, tagSummary, type TagFilter } from '../../src/logic/tags';
import { addPhotos } from '../../src/services/capture';
import { shareExcel, sharePdf, shareProjectFile } from '../../src/services/share';
import { useApp, useLoad } from '../../src/ui/AppContext';
import { Button } from '../../src/ui/Button';
import { ActionMenu, type MenuAction } from '../../src/ui/ActionMenu';
import { NameDialog } from '../../src/ui/NameDialog';
import { ReceiptForm } from '../../src/ui/ReceiptForm';
import { ReceiptRow } from '../../src/ui/ReceiptRow';
import { TagBar } from '../../src/ui/TagBar';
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
  const [menu, setMenu] = useState<MenuAction[] | null>(null);
  const [filter, setFilter] = useState<TagFilter>({ kind: 'all' });
  const [tagMenu, setTagMenu] = useState<string | null>(null);
  const [renamingTag, setRenamingTag] = useState<string | null>(null);
  const tags = projectTags(receipts);
  // un tag rinominato o sparito (es. da un progetto importato) riporta su "Tutti"
  const active: TagFilter =
    filter.kind === 'tag' && !tags.some((t) => t.toLocaleLowerCase('it') === filter.tag.toLocaleLowerCase('it')) ? { kind: 'all' } : filter;
  const shown = filterByTag(receipts, active);
  const { total, missing } = totalEur(shown);
  const byTag = active.kind === 'all' ? tagSummary(receipts) : [];
  const totalLabel = active.kind === 'tag' ? `Totale · ${active.tag}` : active.kind === 'none' ? 'Totale · Senza tag' : 'Totale';

  function changeTag(from: string, to: string) {
    run(async () => {
      await renameTagInProject(db, id, from, to, new Date().toISOString());
      setFilter({ kind: 'all' });
      refresh();
      kick();
    });
  }

  function confirmDeleteTag(tag: string) {
    Alert.alert(`Eliminare il tag "${tag}"?`, 'Verrà tolto da tutti gli scontrini del progetto. Gli scontrini restano.', [
      { text: 'Annulla', style: 'cancel' },
      { text: 'Elimina', style: 'destructive', onPress: () => changeTag(tag, '') },
    ]);
  }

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
      setMenu(actions.slice(0, 5).map((text, i) => ({ text, destructive: i === 4, onPress: () => handle(i) })));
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
      {tags.length > 0 && <TagBar tags={tags} value={active} onChange={setFilter} onLongPress={setTagMenu} />}
      <View style={[ui.card, { marginBottom: 10 }]}>
        <Text style={ui.muted}>{totalLabel}</Text>
        <Text style={ui.total}>
          {formatNumberIt(total, 2)} €{missing ? <Text style={ui.muted}>{`  (${missing} senza importo)`}</Text> : null}
        </Text>
        {byTag.length > 0 && (
          <View style={{ marginTop: 8 }}>
            {byTag.map((t) => (
              <View key={t.tag} style={[ui.row, { justifyContent: 'space-between', paddingVertical: 2 }]}>
                <Text style={{ color: colors.text, flexShrink: 1 }}>{`${t.tag} (${t.count})`}</Text>
                <Text style={{ color: colors.text }}>{formatNumberIt(t.totalEur, 2)} €</Text>
              </View>
            ))}
            <Text style={[ui.muted, { marginTop: 4 }]}>Uno scontrino con più tag è contato in ognuno.</Text>
          </View>
        )}
      </View>
      <FlatList
        contentInsetAdjustmentBehavior="automatic"
        data={shown}
        keyExtractor={(r) => r.id}
        renderItem={({ item }) => <ReceiptRow r={item} selected={wide && item.id === selected} onPress={() => open(item.id)} />}
        ListEmptyComponent={
          <Text style={[ui.muted, { padding: 20 }]}>
            {receipts.length ? 'Nessuno scontrino con questo filtro.' : 'Nessuno scontrino: usa Fotocamera o Galleria.'}
          </Text>
        }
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
      <ActionMenu visible={!!menu} title={project?.name} actions={menu ?? []} onClose={() => setMenu(null)} />
      <ActionMenu
        visible={!!tagMenu}
        title={tagMenu ? `Tag "${tagMenu}"` : undefined}
        actions={tagMenu ? [
          { text: 'Rinomina tag', onPress: () => setRenamingTag(tagMenu) },
          { text: 'Elimina tag', destructive: true, onPress: () => confirmDeleteTag(tagMenu) },
        ] : []}
        onClose={() => setTagMenu(null)}
      />
      <NameDialog
        visible={!!renamingTag}
        title="Rinomina tag"
        initial={renamingTag ?? ''}
        placeholder="Es. Hotel"
        onCancel={() => setRenamingTag(null)}
        onSubmit={(name) => {
          const from = renamingTag;
          setRenamingTag(null);
          if (from) changeTag(from, name);
        }}
      />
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
