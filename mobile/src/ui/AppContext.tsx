import * as Crypto from 'expo-crypto';
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { ActivityIndicator, View } from 'react-native';
import type { Db } from '../db/db';
import { openAppDb } from '../db/openDb';
import { migrate } from '../db/schema';
import { makeQueueDeps, startQueueRuntime } from '../services/runtime';
import type { QueueDeps } from '../services/queue';

interface AppCtx {
  db: Db;
  /** Cambia a ogni modifica dei dati: le schermate la usano per ricaricare. */
  version: number;
  refresh(): void;
  /** Avvia l'elaborazione degli scontrini in coda. */
  kick(): void;
  deps: QueueDeps;
}

const Ctx = createContext<AppCtx | null>(null);

export function AppProvider({ children }: { children: ReactNode }) {
  const [db, setDb] = useState<Db | null>(null);
  const [version, setVersion] = useState(0);
  const kickRef = useRef<() => void>(() => undefined);
  const refresh = useCallback(() => setVersion((v) => v + 1), []);

  useEffect(() => {
    let stop: (() => void) | undefined;
    (async () => {
      const d = await openAppDb();
      await migrate(d, () => Crypto.randomUUID(), () => new Date().toISOString());
      const rt = startQueueRuntime(d, refresh);
      kickRef.current = rt.kick;
      stop = rt.stop;
      setDb(d);
    })();
    return () => stop?.();
  }, [refresh]);

  const value = useMemo(
    () => (db ? { db, version, refresh, kick: () => kickRef.current(), deps: makeQueueDeps(db, refresh) } : null),
    [db, version, refresh],
  );

  if (!value) {
    return (
      <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}>
        <ActivityIndicator />
      </View>
    );
  }
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useApp(): AppCtx {
  const v = useContext(Ctx);
  if (!v) throw new Error('useApp fuori da AppProvider');
  return v;
}

/** Carica dati asincroni e li ricarica quando cambia `version` o le dipendenze. */
export function useLoad<T>(load: () => Promise<T>, deps: unknown[]): T | undefined {
  const { version } = useApp();
  const [data, setData] = useState<T>();
  useEffect(() => {
    let alive = true;
    load().then((d) => alive && setData(d));
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [version, ...deps]);
  return data;
}
