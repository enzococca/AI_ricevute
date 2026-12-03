import { mergeProjectFile, normalizeIncomingReceipt, type ProjectFile } from '../merge';
import { makeProject, makeReceipt } from '../../testing/fixtures';

const T1 = '2026-01-01T00:00:00.000Z';
const T2 = '2026-02-01T00:00:00.000Z';
const file = (receipts = [makeReceipt()], project = makeProject()): ProjectFile => ({ formatVersion: 1, project, receipts });

test('progetto nuovo: tutti gli scontrini sono nuovi', () => {
  const r = mergeProjectFile(null, [], file([makeReceipt(), makeReceipt({ id: 'r2' })]));
  expect(r.summary).toEqual({ nuovi: 2, aggiornati: 0, eliminati: 0, invariati: 0 });
  expect(r.upserts.map((x) => x.id)).toEqual(['r1', 'r2']);
  expect(r.project.id).toBe('p1');
});

test('modifica remota più recente vince', () => {
  const local = makeReceipt({ merchant: 'Lulu', updatedAt: T1 });
  const remote = makeReceipt({ merchant: 'Lulu Hypermarket', updatedAt: T2 });
  const r = mergeProjectFile(makeProject(), [local], file([remote]));
  expect(r.summary).toEqual({ nuovi: 0, aggiornati: 1, eliminati: 0, invariati: 0 });
  expect(r.upserts[0].merchant).toBe('Lulu Hypermarket');
});

test('modifica locale più recente resta', () => {
  const local = makeReceipt({ merchant: 'Locale', updatedAt: T2 });
  const remote = makeReceipt({ merchant: 'Remoto', updatedAt: T1 });
  const r = mergeProjectFile(makeProject(), [local], file([remote]));
  expect(r.summary.invariati).toBe(1);
  expect(r.upserts).toHaveLength(0);
});

test('cancellazione remota più recente si propaga', () => {
  const r = mergeProjectFile(makeProject(), [makeReceipt({ updatedAt: T1 })], file([makeReceipt({ deleted: true, updatedAt: T2 })]));
  expect(r.summary.eliminati).toBe(1);
  expect(r.upserts[0].deleted).toBe(true);
});

test('modifica locale più recente di una cancellazione remota: lo scontrino resta', () => {
  const r = mergeProjectFile(makeProject(), [makeReceipt({ updatedAt: T2 })], file([makeReceipt({ deleted: true, updatedAt: T1 })]));
  expect(r.summary.invariati).toBe(1);
  expect(r.upserts).toHaveLength(0);
});

test('ripristino remoto più recente di una cancellazione locale conta come aggiornato', () => {
  const r = mergeProjectFile(makeProject(), [makeReceipt({ deleted: true, updatedAt: T1 })], file([makeReceipt({ updatedAt: T2 })]));
  expect(r.summary.aggiornati).toBe(1);
});

test('nome progetto più recente vince', () => {
  const local = makeProject({ name: 'Vecchio', updatedAt: T1 });
  expect(mergeProjectFile(local, [], file([], makeProject({ name: 'Nuovo', updatedAt: T2 }))).project.name).toBe('Nuovo');
  expect(mergeProjectFile(makeProject({ name: 'Mio', updatedAt: T2 }), [], file([], makeProject({ name: 'Suo', updatedAt: T1 }))).project.name).toBe('Mio');
});

test('scontrini del file con projectId diverso vengono riassegnati al progetto', () => {
  const r = mergeProjectFile(null, [], file([makeReceipt({ projectId: 'altro' })]));
  expect(r.upserts[0].projectId).toBe('p1');
});

test('formato non supportato -> errore', () => {
  expect(() => mergeProjectFile(null, [], { ...file(), formatVersion: 2 } as any)).toThrow('Formato file non supportato');
});

test('scontrino cancellato mai visto in locale: salvato come tombstone ma non conta come nuovo', () => {
  const r = mergeProjectFile(null, [], file([makeReceipt(), makeReceipt({ id: 'gone', deleted: true })]));
  expect(r.summary).toEqual({ nuovi: 1, aggiornati: 0, eliminati: 0, invariati: 1 });
  expect(r.upserts.map((x) => x.id)).toEqual(['r1', 'gone']);
});

test('importare un progetto cancellato localmente lo rende di nuovo visibile', () => {
  const local = makeProject({ deleted: true, updatedAt: T2 });
  expect(mergeProjectFile(local, [], file([makeReceipt()], makeProject({ updatedAt: T1 }))).project.deleted).toBe(false);
});

test('tag dal file: validi, non validi o assenti', () => {
  expect(normalizeIncomingReceipt(makeReceipt({ tags: [' Hotel ', 'hotel'] }), 'p1')?.tags).toEqual(['Hotel']);
  expect(normalizeIncomingReceipt({ ...makeReceipt(), tags: 5 }, 'p1')?.tags).toEqual([]);
  const { tags, ...old } = makeReceipt();
  expect(normalizeIncomingReceipt(old, 'p1')?.tags).toEqual([]);
});
