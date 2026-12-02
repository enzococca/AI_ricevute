import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { AppProvider } from '../src/ui/AppContext';

/** Aprendo un file .scontrini dall'esterno, sotto l'importazione c'è la lista progetti. */
export const unstable_settings = { anchor: 'index' };

export default function RootLayout() {
  return (
    <AppProvider>
      <StatusBar style="dark" />
      <Stack
        screenOptions={{
          headerBackTitle: 'Indietro',
          // iOS 26 rende l'intestazione trasparente: il contenuto deve iniziare sotto
          headerTransparent: false,
          headerStyle: { backgroundColor: '#F2F2F7' },
          headerShadowVisible: false,
        }}
      >
        <Stack.Screen name="index" options={{ title: 'Progetti' }} />
        <Stack.Screen name="project/[id]" options={{ title: 'Scontrini' }} />
        <Stack.Screen name="receipt/[id]" options={{ title: 'Scontrino' }} />
        <Stack.Screen name="settings" options={{ title: 'Impostazioni', presentation: 'modal' }} />
        <Stack.Screen name="import" options={{ title: 'Importa progetto', presentation: 'modal' }} />
      </Stack>
    </AppProvider>
  );
}
