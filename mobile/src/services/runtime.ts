import * as Network from 'expo-network';
import { AppState } from 'react-native';
import type { Db } from '../db/db';
import { extractReceipt } from '../logic/extract';
import { getRateToEur } from '../logic/rates';
import { photoFile } from './fileIO';
import { getOpenAIKey } from './keys';
import { recoverInterrupted, runQueue, type QueueDeps } from './queue';

const today = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

export function makeQueueDeps(db: Db, onChange: () => void): QueueDeps {
  return {
    db,
    getApiKey: getOpenAIKey,
    readImageBase64: (file) => photoFile(file).base64(),
    extract: extractReceipt,
    getRate: getRateToEur,
    fetchFn: (url, init) => fetch(url, init),
    today,
    now: () => new Date().toISOString(),
    onChange,
  };
}

/** Avvia la coda: all'apertura, al ritorno in primo piano e al ritorno della rete. */
export function startQueueRuntime(db: Db, onChange: () => void): { kick: () => void; stop: () => void } {
  const deps = makeQueueDeps(db, onChange);
  const kick = () => {
    runQueue(deps).catch(() => undefined);
  };
  recoverInterrupted(deps).then(kick, kick);
  const appSub = AppState.addEventListener('change', (s) => s === 'active' && kick());
  const netSub = Network.addNetworkStateListener((s) => {
    if (s.isConnected && s.isInternetReachable !== false) kick();
  });
  return {
    kick,
    stop: () => {
      appSub.remove();
      netSub.remove();
    },
  };
}
