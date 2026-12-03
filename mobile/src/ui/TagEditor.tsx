import { Pressable, Text, TextInput, View } from 'react-native';
import { normalizeTags } from '../logic/tags';
import { colors, ui } from './theme';

const key = (t: string) => t.toLocaleLowerCase('it');

/** Tag di uno scontrino: pastiglie con ✕, campo per aggiungerne e suggerimenti dai tag del progetto. */
export function TagEditor({
  value, text, onTextChange, suggestions, onChange,
}: { value: string[]; text: string; onTextChange(t: string): void; suggestions: string[]; onChange(tags: string[]): void }) {
  const setText = onTextChange;
  const add = (t: string) => {
    const next = normalizeTags([...value, t]);
    if (next.length !== value.length) onChange(next);
    setText('');
  };
  const typed = key(text.trim());
  const present = new Set(value.map(key));
  const hints = suggestions.filter((s) => !present.has(key(s)) && key(s).startsWith(typed)).slice(0, 6);

  return (
    <View>
      <View style={[ui.row, { flexWrap: 'wrap' }]}>
        {value.map((t) => (
          <Pressable
            key={t}
            accessibilityRole="button"
            accessibilityLabel={`Togli il tag ${t}`}
            onPress={() => onChange(value.filter((x) => x !== t))}
            style={{ flexDirection: 'row', alignItems: 'center', paddingVertical: 6, paddingHorizontal: 10, borderRadius: 14, margin: 3, backgroundColor: colors.primary }}
          >
            <Text style={{ color: '#fff' }}>{t}  ✕</Text>
          </Pressable>
        ))}
      </View>
      <TextInput
        style={[ui.input, { marginTop: 6 }]}
        value={text}
        onChangeText={setText}
        placeholder="+ tag (es. Hotel, Rimborsabile)"
        autoCorrect={false}
        returnKeyType="done"
        blurOnSubmit={false}
        onSubmitEditing={() => text.trim() && add(text)}
      />
      {hints.length > 0 && (
        <View style={[ui.row, { flexWrap: 'wrap', marginTop: 4 }]}>
          {hints.map((s) => (
            <Pressable
              key={s}
              accessibilityRole="button"
              accessibilityLabel={`Aggiungi il tag ${s}`}
              onPress={() => add(s)}
              style={{ paddingVertical: 5, paddingHorizontal: 10, borderRadius: 14, margin: 3, borderWidth: 1, borderColor: colors.primary }}
            >
              <Text style={{ color: colors.primary }}>+ {s}</Text>
            </Pressable>
          ))}
        </View>
      )}
    </View>
  );
}
