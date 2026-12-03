import { Pressable, ScrollView, Text } from 'react-native';
import type { TagFilter } from '../logic/tags';
import { colors } from './theme';

const same = (a: TagFilter, b: TagFilter) =>
  a.kind === b.kind && (a.kind !== 'tag' || (b.kind === 'tag' && a.tag.toLocaleLowerCase('it') === b.tag.toLocaleLowerCase('it')));

/** Filtro della lista del progetto: Tutti · <tag> · Senza tag. Pressione lunga su un tag: rinomina/elimina. */
export function TagBar({
  tags, value, onChange, onLongPress,
}: { tags: string[]; value: TagFilter; onChange(f: TagFilter): void; onLongPress(tag: string): void }) {
  const items: { label: string; filter: TagFilter }[] = [
    { label: 'Tutti', filter: { kind: 'all' } },
    ...tags.map((tag) => ({ label: tag, filter: { kind: 'tag' as const, tag } })),
    { label: 'Senza tag', filter: { kind: 'none' } },
  ];
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ paddingHorizontal: 9, paddingTop: 8 }} style={{ flexGrow: 0 }}>
      {items.map(({ label, filter }) => {
        const on = same(filter, value);
        return (
          <Pressable
            key={`${filter.kind}:${label}`}
            accessibilityRole="button"
            accessibilityState={{ selected: on }}
            onPress={() => onChange(filter)}
            onLongPress={filter.kind === 'tag' ? () => onLongPress(filter.tag) : undefined}
            style={{
              paddingVertical: 6, paddingHorizontal: 12, borderRadius: 16, margin: 3, borderWidth: 1,
              borderColor: on ? colors.primary : colors.border, backgroundColor: on ? colors.primary : '#fff',
            }}
          >
            <Text style={{ color: on ? '#fff' : colors.text }}>{label}</Text>
          </Pressable>
        );
      })}
    </ScrollView>
  );
}
