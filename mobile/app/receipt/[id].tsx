import { router, useLocalSearchParams } from 'expo-router';
import { View } from 'react-native';
import { ReceiptForm } from '../../src/ui/ReceiptForm';
import { ui } from '../../src/ui/theme';

export default function ReceiptScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return (
    <View style={[ui.screen, { backgroundColor: '#fff' }]}>
      <ReceiptForm id={id} onDeleted={() => router.back()} />
    </View>
  );
}
