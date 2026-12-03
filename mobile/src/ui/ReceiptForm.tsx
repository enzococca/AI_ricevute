import { useEffect, useState } from 'react';
import { Alert, Image, Pressable, ScrollView, Text, TextInput, View } from 'react-native';
import { getReceipt, listReceipts, saveReceipt } from '../db/repo';
import { normalizeCurrency, parseAmount } from '../logic/currency';
import { currencyDecimals, formatDateIt, formatNumberIt, parseDateInput } from '../logic/format';
import { projectTags } from '../logic/tags';
import { CATEGORIES, type Category, type Receipt } from '../logic/types';
import { photoFile } from '../services/fileIO';
import { saveUserEdit } from '../services/queue';
import { useApp, useLoad } from './AppContext';
import { Button } from './Button';
import { statusLabel } from './ReceiptRow';
import { TagEditor } from './TagEditor';
import { colors, ui } from './theme';

export function ReceiptForm({ id, onDeleted }: { id: string; onDeleted?(): void }) {
  const { db, deps, kick, refresh } = useApp();
  const r = useLoad(() => getReceipt(db, id), [id]);
  const [form, setForm] = useState({ date: '', amount: '', currency: '', merchant: '', place: '', subcategory: '' });
  const [category, setCategory] = useState<Category>('Altro');
  const [tags, setTags] = useState<string[]>([]);
  const siblings = useLoad(async () => (r ? listReceipts(db, r.projectId) : []), [r?.projectId]) ?? [];
  const [busy, setBusy] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [loadedId, setLoadedId] = useState<string | null>(null);

  useEffect(() => {
    if (!r || r.id !== id) return;
    // Non cancellare ciò che l'utente sta scrivendo se la coda aggiorna lo scontrino
    if (dirty && loadedId === r.id) return;
    setLoadedId(r.id);
    setDirty(false);
    setForm({
      date: formatDateIt(r.date),
      amount: r.amount === null ? '' : formatNumberIt(r.amount, currencyDecimals(r.currency)).replace(/\./g, ''),
      currency: r.currency ?? '',
      merchant: r.merchant, place: r.place, subcategory: r.subcategory,
    });
    setCategory(r.category);
    setTags(r.tags);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [r?.id, r?.updatedAt, id]);

  if (!r || r.id !== id) return null;
  if (r.deleted) return <Text style={[ui.muted, { padding: 20 }]}>Scontrino eliminato.</Text>;

  const set = (k: keyof typeof form) => (v: string) => {
    setDirty(true);
    setForm((f) => ({ ...f, [k]: v }));
  };
  const status = statusLabel(r);

  async function save() {
    if (!r) return;
    const date = form.date.trim() ? parseDateInput(form.date) : null;
    if (form.date.trim() && !date) return Alert.alert('Data non valida', 'Usa il formato gg/mm/aaaa.');
    const amount = form.amount.trim() ? parseAmount(form.amount) : null;
    if (form.amount.trim() && amount === null) return Alert.alert('Importo non valido', 'Esempio: 12,50');
    const currency = normalizeCurrency(form.currency);
    const updated: Receipt = {
      ...r, date, amount, currency, category, tags,
      merchant: form.merchant.trim(), place: form.place.trim(), subcategory: form.subcategory.trim(),
      updatedAt: new Date().toISOString(),
    };
    setBusy(true);
    try {
      await saveUserEdit(deps, r, updated);
      setDirty(false);
      refresh();
      kick();
    } finally {
      setBusy(false);
    }
  }

  async function retry() {
    if (!r) return;
    await saveReceipt(db, { ...r, status: 'pending', attempts: 0, error: null, updatedAt: new Date().toISOString() });
    refresh();
    kick();
  }

  function remove() {
    Alert.alert('Eliminare lo scontrino?', 'Verrà eliminato anche per chi riceve il progetto condiviso.', [
      { text: 'Annulla', style: 'cancel' },
      {
        text: 'Elimina', style: 'destructive',
        onPress: async () => {
          if (!r) return;
          await saveReceipt(db, { ...r, deleted: true, updatedAt: new Date().toISOString() });
          refresh();
          onDeleted?.();
        },
      },
    ]);
  }

  const rateInfo =
    r.rate !== null && r.currency && r.currency !== 'EUR'
      ? `Tasso: 1 ${r.currency} = ${formatNumberIt(r.rate, 4)} € (${r.rateSource === 'riserva' ? 'tasso di riserva' : `del ${formatDateIt(r.rateDate)}`})`
      : null;

  return (
    <ScrollView contentInsetAdjustmentBehavior="automatic" contentContainerStyle={{ padding: 16, paddingBottom: 40 }} keyboardShouldPersistTaps="handled">
      <Image source={{ uri: photoFile(r.file).uri }} style={{ width: '100%', height: 280, borderRadius: 10, backgroundColor: colors.bg }} resizeMode="contain" />
      {status && <Text style={{ color: status.color, fontWeight: '600', marginTop: 10 }}>{status.text}</Text>}
      {r.error && <Text style={{ color: colors.danger, marginTop: 4 }}>{r.error}</Text>}
      {r.possibleDuplicateOf && <Text style={{ color: colors.warning, marginTop: 4 }}>Possibile duplicato di un altro scontrino con stessa data, importo ed esercente.</Text>}

      <View style={[ui.card, { marginHorizontal: 0 }]}>
        <Text style={ui.muted}>Importo in EUR</Text>
        <Text style={ui.total}>{r.amountEur === null ? '—' : `${formatNumberIt(r.amountEur, 2)} €`}</Text>
        {rateInfo && <Text style={ui.muted}>{rateInfo}</Text>}
      </View>

      <Text style={ui.label}>Data</Text>
      <TextInput style={ui.input} value={form.date} onChangeText={set('date')} placeholder="gg/mm/aaaa" keyboardType="numbers-and-punctuation" />
      <View style={ui.row}>
        <View style={{ flex: 2, marginRight: 8 }}>
          <Text style={ui.label}>Importo</Text>
          <TextInput style={ui.input} value={form.amount} onChangeText={set('amount')} placeholder="12,50" keyboardType="decimal-pad" />
        </View>
        <View style={{ flex: 1 }}>
          <Text style={ui.label}>Valuta</Text>
          <TextInput style={ui.input} value={form.currency} onChangeText={set('currency')} placeholder="EUR" autoCapitalize="characters" maxLength={5} />
        </View>
      </View>
      <Text style={ui.label}>Esercente</Text>
      <TextInput style={ui.input} value={form.merchant} onChangeText={set('merchant')} />
      <Text style={ui.label}>Luogo</Text>
      <TextInput style={ui.input} value={form.place} onChangeText={set('place')} />
      <Text style={ui.label}>Categoria</Text>
      <View style={[ui.row, { flexWrap: 'wrap' }]}>
        {CATEGORIES.map((c) => (
          <Pressable
            key={c}
            onPress={() => {
              setDirty(true);
              setCategory(c);
            }}
            style={{
              paddingVertical: 6, paddingHorizontal: 10, borderRadius: 14, margin: 3,
              backgroundColor: category === c ? colors.primary : '#E5E5EA',
            }}
          >
            <Text style={{ color: category === c ? '#fff' : colors.text }}>{c}</Text>
          </Pressable>
        ))}
      </View>
      <Text style={ui.label}>Sottocategoria</Text>
      <TextInput style={ui.input} value={form.subcategory} onChangeText={set('subcategory')} />
      <Text style={ui.label}>Tag</Text>
      <TagEditor
        value={tags}
        suggestions={projectTags(siblings)}
        onChange={(t) => {
          setDirty(true);
          setTags(t);
        }}
      />
      {r.author ? <Text style={[ui.muted, { marginTop: 10 }]}>Aggiunto da {r.author}</Text> : null}

      <View style={[ui.row, { marginTop: 16, flexWrap: 'wrap' }]}>
        <Button title="Salva" onPress={save} disabled={busy} />
        {(r.status === 'error' || r.status === 'done' || r.status === 'pending') && (
          <Button title="Riprova" kind="secondary" onPress={retry} disabled={busy} />
        )}
        <Button title="Elimina" kind="danger" onPress={remove} disabled={busy} />
      </View>
    </ScrollView>
  );
}
