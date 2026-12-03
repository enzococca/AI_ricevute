import { useRef } from 'react';
import { Modal, Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import { colors } from './theme';

export interface MenuAction {
  text: string;
  destructive?: boolean;
  onPress(): void;
}

/** Menu di azioni a tutta lista (su Android Alert mostra al massimo 3 pulsanti). */
export function ActionMenu({
  visible, title, actions, onClose,
}: { visible: boolean; title?: string; actions: MenuAction[]; onClose(): void }) {
  // Su iOS un'altra finestra (dialogo, conferma) si apre solo a menu chiuso del tutto.
  const pending = useRef<(() => void) | null>(null);
  // Durante la dissolvenza di chiusura il menu mostra ancora le voci che aveva
  const shown = useRef({ title, actions });
  if (visible) shown.current = { title, actions };
  const runPending = () => {
    const fn = pending.current;
    pending.current = null;
    fn?.();
  };
  const choose = (fn: () => void) => {
    if (Platform.OS === 'ios') {
      pending.current = fn;
      onClose();
    } else {
      onClose();
      fn();
    }
  };
  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose} onDismiss={runPending}>
      <Pressable style={styles.backdrop} onPress={onClose}>
        {/* i tocchi sul pannello (titolo, margini) non chiudono il menu */}
        <View style={styles.sheet} onStartShouldSetResponder={() => true}>
          {shown.current.title ? <Text style={styles.title}>{shown.current.title}</Text> : null}
          {shown.current.actions.map((a) => (
            <Pressable
              key={a.text}
              accessibilityRole="button"
              style={({ pressed }) => [styles.item, pressed && { backgroundColor: '#F2F2F7' }]}
              onPress={() => choose(a.onPress)}
            >
              <Text style={[styles.itemText, a.destructive && { color: colors.danger }]}>{a.text}</Text>
            </Pressable>
          ))}
          <Pressable accessibilityRole="button" style={styles.item} onPress={onClose}>
            <Text style={[styles.itemText, { color: colors.muted }]}>Annulla</Text>
          </Pressable>
        </View>
      </Pressable>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.35)', justifyContent: 'flex-end' },
  sheet: { backgroundColor: '#fff', borderTopLeftRadius: 14, borderTopRightRadius: 14, paddingBottom: 24, paddingTop: 8 },
  title: { fontSize: 13, color: colors.muted, textAlign: 'center', paddingVertical: 8 },
  item: { paddingVertical: 14, paddingHorizontal: 20, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border },
  itemText: { fontSize: 17, color: colors.primary, textAlign: 'center' },
});
