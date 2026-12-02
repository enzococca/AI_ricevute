/** Adattatore better-sqlite3 dell'interfaccia Db, solo per i test in Node. */
import Database from 'better-sqlite3';
import type { Db } from './db';

export function testDb(): Db {
  const sqlite = new Database(':memory:');
  return {
    exec: async (sql) => {
      sqlite.exec(sql);
    },
    run: async (sql, params = []) => {
      sqlite.prepare(sql).run(...params);
    },
    all: async <T,>(sql: string, params: any[] = []) => sqlite.prepare(sql).all(...params) as T[],
  };
}
