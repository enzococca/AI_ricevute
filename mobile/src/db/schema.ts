import type { Db } from './db';

export async function migrate(db: Db, newId: () => string, now: () => string): Promise<void> {
  await db.exec(`
    CREATE TABLE IF NOT EXISTS projects (
      id TEXT PRIMARY KEY NOT NULL,
      name TEXT NOT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      deleted INTEGER NOT NULL DEFAULT 0
    );
    CREATE TABLE IF NOT EXISTS receipts (
      id TEXT PRIMARY KEY NOT NULL,
      project_id TEXT NOT NULL,
      date TEXT, amount REAL, currency TEXT,
      amount_eur REAL, rate REAL, rate_date TEXT, rate_source TEXT,
      merchant TEXT NOT NULL DEFAULT '', place TEXT NOT NULL DEFAULT '',
      category TEXT NOT NULL DEFAULT 'Altro', subcategory TEXT NOT NULL DEFAULT '',
      file TEXT NOT NULL, hash TEXT NOT NULL,
      status TEXT NOT NULL, error TEXT, attempts INTEGER NOT NULL DEFAULT 0,
      author TEXT NOT NULL DEFAULT '', possible_duplicate_of TEXT,
      created_at TEXT NOT NULL, updated_at TEXT NOT NULL,
      deleted INTEGER NOT NULL DEFAULT 0,
      tags TEXT NOT NULL DEFAULT '[]'
    );
    CREATE INDEX IF NOT EXISTS idx_receipts_project ON receipts(project_id);
    CREATE INDEX IF NOT EXISTS idx_receipts_status ON receipts(status);
    CREATE TABLE IF NOT EXISTS rates (
      currency TEXT NOT NULL, date TEXT NOT NULL,
      rate REAL NOT NULL, rate_date TEXT NOT NULL, source TEXT NOT NULL, approximate INTEGER NOT NULL,
      PRIMARY KEY (currency, date)
    );
  `);
  // Database creati prima dei tag: aggiunge la colonna senza toccare i dati.
  const columns = await db.all<{ name: string }>('PRAGMA table_info(receipts)');
  if (!columns.some((c) => c.name === 'tags')) {
    await db.exec("ALTER TABLE receipts ADD COLUMN tags TEXT NOT NULL DEFAULT '[]'");
  }
  const existing = await db.all<{ n: number }>('SELECT COUNT(*) AS n FROM projects');
  if (existing[0].n === 0) {
    const t = now();
    await db.run('INSERT INTO projects (id, name, created_at, updated_at, deleted) VALUES (?, ?, ?, ?, 0)', [
      newId(), 'Generale', t, t,
    ]);
  }
}
