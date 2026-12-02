import { randomUUID } from 'crypto';
import { migrate } from '../schema';
import {
  cacheRate, cachedRate, getProject, getReceipt, hashExists, listProjects, listReceipts,
  receiptsByStatus, saveProject, saveReceipt,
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
