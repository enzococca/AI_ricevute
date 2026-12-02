import * as SQLite from 'expo-sqlite';
import type { Db } from './db';

export async function openAppDb(): Promise<Db> {
  const sqlite = await SQLite.openDatabaseAsync('scontrini.db');
  await sqlite.execAsync('PRAGMA journal_mode = WAL;');
  return {
    exec: (sql) => sqlite.execAsync(sql),
    run: async (sql, params = []) => {
      await sqlite.runAsync(sql, params);
    },
    all: (sql, params = []) => sqlite.getAllAsync(sql, params),
  };
}
