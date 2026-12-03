import { Image, Pressable, StyleSheet, Text, View } from 'react-native';
import { currencyDecimals, formatDateIt, formatNumberIt } from '../logic/format';
import { description } from '../logic/excel';
import type { Receipt } from '../logic/types';
import { photoFile } from '../services/fileIO';
import { colors, ui } from './theme';

export function statusLabel(r: Receipt): { text: string; color: string } | null {
  switch (r.status) {
    case 'pending':
      if (r.error === 'Chiave mancante' || r.error === 'Chiave OpenAI mancante') return { text: 'In attesa della chiave', color: colors.muted };
      return { text: r.error ? `In attesa: ${r.error}` : 'In attesa', color: colors.muted };
    case 'analyzing': return { text: 'In analisi…', color: colors.primary };
    case 'waiting_rate': return { text: 'In attesa del tasso', color: colors.warning };
    case 'error': return { text: 'Errore', color: colors.danger };
    default:
      return r.amount === null || !r.currency ? { text: 'Da completare', color: colors.warning } : null;
  }
}

export function ReceiptRow({ r, selected, onPress }: { r: Receipt; selected?: boolean; onPress(): void }) {
  const status = statusLabel(r);
  const desc = description(r) || 'Scontrino';
  return (
    <Pressable onPress={onPress} style={[styles.row, selected && { backgroundColor: '#E5F0FF' }]}>
      <Image source={{ uri: photoFile(r.file).uri }} style={styles.thumb} />
      <View style={{ flex: 1, marginLeft: 10 }}>
        <Text style={ui.title} numberOfLines={1}>{desc}</Text>
        <Text style={ui.muted} numberOfLines={1}>
          {[formatDateIt(r.date), r.category, r.author].filter(Boolean).join(' · ')}
        </Text>
        <View style={[ui.row, { marginTop: 2, flexWrap: 'wrap' }]}>
          {status && <Text style={[styles.badge, { color: status.color }]}>{status.text}</Text>}
          {r.possibleDuplicateOf && <Text style={[styles.badge, { color: colors.warning }]}>Possibile duplicato</Text>}
        </View>
      </View>
      <View style={{ alignItems: 'flex-end', marginLeft: 8 }}>
        {r.amountEur !== null && <Text style={styles.eur}>{formatNumberIt(r.amountEur, 2)} €</Text>}
        {r.amount !== null && r.currency && r.currency !== 'EUR' && (
          <Text style={ui.muted}>{formatNumberIt(r.amount, currencyDecimals(r.currency))} {r.currency}</Text>
        )}
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', padding: 12, backgroundColor: '#fff', borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border },
  thumb: { width: 48, height: 48, borderRadius: 6, backgroundColor: colors.bg },
  eur: { fontSize: 16, fontWeight: '600', color: colors.text },
  badge: { fontSize: 12, fontWeight: '600', marginRight: 8 },
});
