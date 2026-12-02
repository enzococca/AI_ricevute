import { StyleSheet } from 'react-native';

export const colors = {
  primary: '#0A84FF',
  danger: '#FF3B30',
  warning: '#FF9500',
  ok: '#34C759',
  text: '#111',
  muted: '#6B6B70',
  border: '#D1D1D6',
  bg: '#F2F2F7',
  card: '#FFFFFF',
};

export const ui = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.bg },
  card: { backgroundColor: colors.card, borderRadius: 12, padding: 14, marginHorizontal: 12, marginTop: 10 },
  row: { flexDirection: 'row', alignItems: 'center' },
  title: { fontSize: 17, fontWeight: '600', color: colors.text },
  muted: { color: colors.muted, fontSize: 13 },
  total: { fontSize: 22, fontWeight: '700', color: colors.text },
  input: {
    borderWidth: StyleSheet.hairlineWidth, borderColor: colors.border, borderRadius: 8,
    paddingHorizontal: 10, paddingVertical: 8, fontSize: 16, backgroundColor: '#fff', color: colors.text,
  },
  label: { fontSize: 13, color: colors.muted, marginTop: 12, marginBottom: 4 },
});
