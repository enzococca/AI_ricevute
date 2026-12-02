import { randomUUID } from 'crypto';
import JSZip from 'jszip';
import { migrate } from '../../db/schema';
import { getProject, listReceipts, saveProject, saveReceipt } from '../../db/repo';
import { testDb } from '../../db/testDb';
import { makeProject, makeReceipt } from '../../testing/fixtures';
import { exportFileName, exportProject, importProject, type FileIO } from '../projectFile';

function memoryIO(files: Record<string, string> = {}): FileIO & { files: Record<string, string> } {
  return {
    files,
    readBase64: async (p) => {
      if (!(p in files)) throw new Error('missing ' + p);
      return files[p];
    },
    writeBase64: async (p, b64) => {
      files[p] = b64;
    },
    exists: async (p) => p in files,
    photoPath: (file) => `/doc/foto/${file}`,
  };
}

async function db() {
  const d = testDb();
  await migrate(d, randomUUID, () => 'T0');
  return d;
}

async function seeded() {
  const d = await db();
  await saveProject(d, makeProject());
  await saveReceipt(d, makeReceipt({ id: 'a', file: 'a.jpg' }));
  await saveReceipt(d, makeReceipt({ id: 'b', file: 'b.jpg', deleted: true }));
  const io = memoryIO({ '/doc/foto/a.jpg': 'QUFB', '/doc/foto/b.jpg': 'QkJC' });
  return { d, io };
}

test('export -> import su un altro dispositivo ricrea progetto, scontrini e foto', async () => {
  const { d, io } = await seeded();
  const zip = await exportProject(d, io, 'p1');

  const other = await db();
  const otherIO = memoryIO();
  const res = await importProject(other, otherIO, zip);
  expect(res).toEqual({ projectId: 'p1', nuovi: 1, aggiornati: 0, eliminati: 0, invariati: 1 });
  expect((await getProject(other, 'p1'))?.name).toBe('Viaggio Oman');
  expect((await listReceipts(other, 'p1')).map((r) => r.id)).toEqual(['a']);
  expect(otherIO.files['/doc/foto/a.jpg']).toBe('QUFB');
  expect(otherIO.files['/doc/foto/b.jpg']).toBeUndefined(); // tombstone senza foto
});

test('importare due volte lo stesso file non cambia nulla', async () => {
  const { d, io } = await seeded();
  const zip = await exportProject(d, io, 'p1');
  const other = await db();
  const otherIO = memoryIO();
  await importProject(other, otherIO, zip);
  expect(await importProject(other, otherIO, zip)).toMatchObject({ nuovi: 0, aggiornati: 0, eliminati: 0, invariati: 2 });
});

test('foto già presente non viene sovrascritta', async () => {
  const { d, io } = await seeded();
  const zip = await exportProject(d, io, 'p1');
  const other = await db();
  const otherIO = memoryIO({ '/doc/foto/a.jpg': 'TUlB' });
  await importProject(other, otherIO, zip);
  expect(otherIO.files['/doc/foto/a.jpg']).toBe('TUlB');
});

test('nome file malevolo nello zip non esce dalla cartella foto', async () => {
  const zip = new JSZip();
  zip.file('project.json', JSON.stringify({
    formatVersion: 1, project: makeProject(), receipts: [makeReceipt({ id: 'evil', file: '../../etc/x.jpg' })],
  }));
  zip.file('foto/../../etc/x.jpg', 'QUFB', { base64: true });
  const other = await db();
  const io = memoryIO();
  await importProject(other, io, await zip.generateAsync({ type: 'base64' }));
  expect(Object.keys(io.files).every((p) => p.startsWith('/doc/foto/') && !p.includes('..'))).toBe(true);
  expect((await listReceipts(other, 'p1'))[0].file).toBe('x.jpg');
});

test('zip senza project.json -> File non valido', async () => {
  const zip = new JSZip();
  zip.file('altro.txt', 'ciao');
  await expect(importProject(await db(), memoryIO(), await zip.generateAsync({ type: 'base64' }))).rejects.toThrow('File non valido');
});

test('project.json senza progetto -> File non valido', async () => {
  const zip = new JSZip();
  zip.file('project.json', JSON.stringify({ formatVersion: 1 }));
  await expect(importProject(await db(), memoryIO(), await zip.generateAsync({ type: 'base64' }))).rejects.toThrow('File non valido');
});

test('dati non zip -> File non valido', async () => {
  await expect(importProject(await db(), memoryIO(), 'bm9uIHppcA==')).rejects.toThrow('File non valido');
});

test('exportFileName sostituisce i caratteri non validi', () => {
  expect(exportFileName('Oman/2026: spese')).toBe('Oman_2026_ spese.scontrini');
  expect(exportFileName('  ')).toBe('Progetto.scontrini');
});

test('scontrini malformati: normalizzati o scartati, stato "analyzing" torna in coda, niente import parziale', async () => {
  const zip = new JSZip();
  const good = makeReceipt({ id: 'ok', status: 'analyzing' });
  const partial: any = { id: 'partial', updatedAt: '2026-01-01T00:00:00.000Z', amount: '12,5', category: 'Musei' };
  const noId: any = { merchant: 'senza id' };
  zip.file('project.json', JSON.stringify({ formatVersion: 1, project: makeProject(), receipts: [good, partial, noId] }));
  const d = await db();
  const res = await importProject(d, memoryIO(), await zip.generateAsync({ type: 'base64' }));
  expect(res.nuovi).toBe(2);
  const rows = await listReceipts(d, 'p1');
  const byId = Object.fromEntries(rows.map((r) => [r.id, r]));
  expect(byId.ok.status).toBe('pending');
  expect(byId.partial).toMatchObject({ amount: 12.5, category: 'Altro', status: 'pending', file: 'foto.jpg', merchant: '', hash: '' });
});
