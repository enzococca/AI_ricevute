import { Pressable, StyleSheet, Text } from 'react-native';
import { colors } from './theme';

export function Button({
  title, onPress, kind = 'primary', disabled, half,
}: { title: string; onPress(): void; kind?: 'primary' | 'secondary' | 'danger'; disabled?: boolean; half?: boolean }) {
  const bg = kind === 'primary' ? colors.primary : kind === 'danger' ? colors.danger : '#E5E5EA';
  const fg = kind === 'secondary' ? colors.text : '#fff';
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      disabled={disabled}
      style={({ pressed }) => [styles.btn, half && { flexBasis: '40%' }, { backgroundColor: bg, opacity: disabled ? 0.4 : pressed ? 0.7 : 1 }]}
    >
      <Text style={[styles.text, { color: fg }]}>{title}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  btn: { paddingVertical: 11, paddingHorizontal: 14, borderRadius: 10, alignItems: 'center', flexGrow: 1, margin: 4 },
  text: { fontSize: 15, fontWeight: '600' },
});
