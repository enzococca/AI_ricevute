import { randomUUID } from 'crypto';
import { migrate } from '../schema';
import {
  cacheRate, cachedRate, getProject, getReceipt, hashExists, listProjects, listReceipts,
  receiptsByStatus, renameTagInProject, saveProject, saveReceipt,
} from '../repo';
import { testDb } from '../testDb';
import { makeProject, makeReceipt } from '../../testing/fixtures';

const NOW = '2026-12-03T10:00:00.000Z';

async function freshDb() {
  const db = testDb();
  await migrate(db, randomUUID, () => NOW);
  return db;
}

test('migrate crea il progetto "Generale" una sola volta', async () => {
  const db = await freshDb();
  await migrate(db, randomUUID, () => NOW);
  const projects = await listProjects(db);
  expect(projects.map((p) => p.name)).toEqual(['Generale']);
});

test('round-trip scontrino identico (null, booleani, numeri)', async () => {
  const db = await freshDb();
  const r = makeReceipt({ amount: null, amountEur: null, possibleDuplicateOf: 'zz', deleted: true, error: 'x', attempts: 2 });
  await saveReceipt(db, r);
  expect(await getReceipt(db, 'r1')).toEqual(r);
  await saveReceipt(db, { ...r, merchant: 'Altro nome' });
  expect((await getReceipt(db, 'r1'))?.merchant).toBe('Altro nome');
  expect(await getReceipt(db, 'nessuno')).toBeNull();
});

test('listReceipts filtra per progetto ed esclude eliminati salvo richiesta', async () => {
  const db = await freshDb();
  await saveProject(db, makeProject());
  await saveReceipt(db, makeReceipt({ id: 'a' }));
  await saveReceipt(db, makeReceipt({ id: 'b', deleted: true }));
  await saveReceipt(db, makeReceipt({ id: 'c', projectId: 'altro' }));
  expect((await listReceipts(db, 'p1')).map((r) => r.id)).toEqual(['a']);
  expect((await listReceipts(db, 'p1', true)).map((r) => r.id).sort()).toEqual(['a', 'b']);
});

test('listProjects: totale EUR e conteggio senza eliminati e senza null; progetti eliminati nascosti', async () => {
  const db = await freshDb();
  await saveProject(db, makeProject());
  await saveProject(db, makeProject({ id: 'p2', name: 'Vecchio', deleted: true }));
  await saveReceipt(db, makeReceipt({ id: 'a', amountEur: 40 }));
  await saveReceipt(db, makeReceipt({ id: 'b', amountEur: 6.44 }));
  await saveReceipt(db, makeReceipt({ id: 'c', amountEur: null }));
  await saveReceipt(db, makeReceipt({ id: 'd', amountEur: 100, deleted: true }));
  const p = (await listProjects(db)).find((x) => x.id === 'p1')!;
  expect(p).toMatchObject({ name: 'Viaggio Oman', totalEur: 46.44, count: 3 });
  expect((await listProjects(db)).some((x) => x.id === 'p2')).toBe(false);
  expect((await getProject(db, 'p2'))?.deleted).toBe(true);
});

test('receiptsByStatus e hashExists', async () => {
  const db = await freshDb();
  await saveReceipt(db, makeReceipt({ id: 'a', status: 'pending', hash: 'H' }));
  await saveReceipt(db, makeReceipt({ id: 'b', status: 'done' }));
  await saveReceipt(db, makeReceipt({ id: 'c', status: 'pending', deleted: true }));
  expect((await receiptsByStatus(db, ['pending', 'analyzing'])).map((r) => r.id)).toEqual(['a']);
  expect(await hashExists(db, 'p1', 'H')).toBe(true);
  expect(await hashExists(db, 'p2', 'H')).toBe(false);
});

test('cache tassi round-trip', async () => {
  const db = await freshDb();
  expect(await cachedRate(db, 'OMR', '2024-12-16')).toBeNull();
  const r = { rate: 2.4698, rateDate: '2024-12-16', source: 'currency-api' as const, approximate: false };
  await cacheRate(db, 'OMR', '2024-12-16', r);
  expect(await cachedRate(db, 'OMR', '2024-12-16')).toEqual(r);
});

test('i tag si salvano e si rileggono', async () => {
  const db = await freshDb();
  await saveReceipt(db, makeReceipt({ tags: ['Hotel', 'Rimborsabile'] }));
  expect((await getReceipt(db, 'r1'))?.tags).toEqual(['Hotel', 'Rimborsabile']);
});

test('database vecchio senza colonna tags: migrate la aggiunge senza perdere dati, due volte senza errori', async () => {
  const db = testDb();
  await db.exec(`CREATE TABLE projects (id TEXT PRIMARY KEY NOT NULL, name TEXT NOT NULL, created_at TEXT NOT NULL, updated_at TEXT NOT NULL, deleted INTEGER NOT NULL DEFAULT 0);
    CREATE TABLE receipts (
      id TEXT PRIMARY KEY NOT NULL, project_id TEXT NOT NULL, date TEXT, amount REAL, currency TEXT,
      amount_eur REAL, rate REAL, rate_date TEXT, rate_source TEXT,
      merchant TEXT NOT NULL DEFAULT '', place TEXT NOT NULL DEFAULT '',
      category TEXT NOT NULL DEFAULT 'Altro', subcategory TEXT NOT NULL DEFAULT '',
      file TEXT NOT NULL, hash TEXT NOT NULL, status TEXT NOT NULL, error TEXT, attempts INTEGER NOT NULL DEFAULT 0,
      author TEXT NOT NULL DEFAULT '', possible_duplicate_of TEXT,
      created_at TEXT NOT NULL, updated_at TEXT NOT NULL, deleted INTEGER NOT NULL DEFAULT 0);
    INSERT INTO receipts (id, project_id, merchant, file, hash, status, created_at, updated_at) VALUES ('old', 'p1', 'Lulu', 'f.jpg', 'h', 'done', 'T', 'T');`);
  await migrate(db, randomUUID, () => NOW);
  await migrate(db, randomUUID, () => NOW);
  expect(await getReceipt(db, 'old')).toMatchObject({ merchant: 'Lulu', tags: [] });
});

test('renameTagInProject cambia solo gli scontrini con quel tag e ne aggiorna la data', async () => {
  const db = await freshDb();
  await saveReceipt(db, makeReceipt({ id: 'a', tags: ['Hotel', 'Cena'] }));
  await saveReceipt(db, makeReceipt({ id: 'b', tags: ['hotel'] }));
  await saveReceipt(db, makeReceipt({ id: 'c', tags: ['Cena'] }));
  await saveReceipt(db, makeReceipt({ id: 'd', tags: ['Hotel'], deleted: true }));
  await saveReceipt(db, makeReceipt({ id: 'e', projectId: 'altro', tags: ['Hotel'] }));
  expect(await renameTagInProject(db, 'p1', 'Hotel', 'Alloggio', '2026-12-03T09:00:00.000Z')).toBe(2);
  expect(await getReceipt(db, 'a')).toMatchObject({ tags: ['Alloggio', 'Cena'], updatedAt: '2026-12-03T09:00:00.000Z' });
  expect(await getReceipt(db, 'b')).toMatchObject({ tags: ['Alloggio'], updatedAt: '2026-12-03T09:00:00.000Z' });
  expect((await getReceipt(db, 'c'))?.updatedAt).toBe('2026-01-01T00:00:00.000Z');
  expect((await getReceipt(db, 'd'))?.tags).toEqual(['Hotel']);
  expect((await getReceipt(db, 'e'))?.tags).toEqual(['Hotel']);
  expect(await renameTagInProject(db, 'p1', 'Cena', '', '2026-12-03T10:00:00.000Z')).toBe(2);
  expect((await getReceipt(db, 'a'))?.tags).toEqual(['Alloggio']);
});

test('renameTagInProject su uno scontrino in analisi: torna in coda (non resta bloccato)', async () => {
  const db = await freshDb();
  await saveReceipt(db, makeReceipt({ id: 'a', status: 'analyzing', tags: ['Hotel'] }));
  await renameTagInProject(db, 'p1', 'Hotel', 'Alloggio', '2026-12-03T09:00:00.000Z');
  expect(await getReceipt(db, 'a')).toMatchObject({ status: 'pending', tags: ['Alloggio'] });
});

test('renameTagInProject: data di modifica sempre più recente di quella attuale (orologi diversi)', async () => {
  const db = await freshDb();
  await saveReceipt(db, makeReceipt({ id: 'a', tags: ['Hotel'], updatedAt: '2030-01-01T00:00:00.000Z' }));
  await renameTagInProject(db, 'p1', 'Hotel', 'Alloggio', '2026-12-03T10:00:00.000Z');
  expect((await getReceipt(db, 'a'))!.updatedAt > '2030-01-01T00:00:00.000Z').toBe(true);
});

test('renameTagInProject con una scrittura concorrente: la tiene e rinomina comunque', async () => {
  const base = await freshDb();
  await saveReceipt(base, makeReceipt({ id: 'a', tags: ['Hotel'], merchant: '' }));
  let fired = false;
  const db = {
    ...base,
    all: async (sql: string, params?: any[]) => {
      const rows = await base.all(sql, params);
      if (!fired && /SELECT \* FROM receipts WHERE id = \?/.test(sql)) {
        fired = true;
        await saveReceipt(base, makeReceipt({ id: 'a', tags: ['Hotel'], merchant: 'Lulu', updatedAt: '2026-06-01T00:00:00.000Z' }));
      }
      return rows as any;
    },
  };
  await renameTagInProject(db, 'p1', 'Hotel', 'Alloggio', '2026-12-03T09:00:00.000Z');
  expect(await getReceipt(base, 'a')).toMatchObject({ merchant: 'Lulu', tags: ['Alloggio'] });
});
