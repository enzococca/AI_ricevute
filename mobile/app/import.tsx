import { Text, View } from 'react-native';
import { ui } from '../src/ui/theme';

/** Completata nel Task 11 (importazione file .scontrini). */
export default function ImportScreen() {
  return (
    <View style={ui.screen}>
      <Text style={[ui.muted, { padding: 20 }]}>Importazione in arrivo.</Text>
    </View>
  );
}
