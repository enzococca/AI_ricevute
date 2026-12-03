import { useEffect, useState } from 'react';
import { Modal, StyleSheet, Text, TextInput, View } from 'react-native';
import { Button } from './Button';
import { ui } from './theme';

/** Richiesta di un nome (Alert.prompt esiste solo su iOS). */
export function NameDialog({
  visible, title, initial = '', placeholder = 'Es. Viaggio Oman 2026', onCancel, onSubmit,
}: { visible: boolean; title: string; initial?: string; placeholder?: string; onCancel(): void; onSubmit(name: string): void }) {
  const [name, setName] = useState(initial);
  useEffect(() => setName(initial), [initial, visible]);
  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onCancel}>
      <View style={styles.backdrop}>
        <View style={styles.box}>
          <Text style={ui.title}>{title}</Text>
          <TextInput
            style={[ui.input, { marginTop: 12 }]}
            value={name}
            onChangeText={setName}
            autoFocus
            placeholder={placeholder}
            onSubmitEditing={() => name.trim() && onSubmit(name.trim())}
          />
          <View style={[ui.row, { marginTop: 12 }]}>
            <Button title="Annulla" kind="secondary" onPress={onCancel} />
            <Button title="OK" disabled={!name.trim()} onPress={() => onSubmit(name.trim())} />
          </View>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.35)', justifyContent: 'center', padding: 24 },
  box: { backgroundColor: '#fff', borderRadius: 14, padding: 18, maxWidth: 480, width: '100%', alignSelf: 'center' },
});
