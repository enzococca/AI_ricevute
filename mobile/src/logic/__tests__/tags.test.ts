import { makeReceipt } from '../../testing/fixtures';
import { effectiveFilter, filterByTag, normalizeTags, projectTags, renameTagIn, tagSummary } from '../tags';

test('normalizeTags: spazi, doppioni senza maiuscole, 30 caratteri, non-stringhe', () => {
  expect(normalizeTags(['  Hotel ', 'hotel', 'Cliente   Rossi', '', 3, 'x'.repeat(40)])).toEqual(['Hotel', 'Cliente Rossi', 'x'.repeat(30)]);
  expect(normalizeTags(undefined)).toEqual([]);
  expect(normalizeTags('Hotel')).toEqual([]);
});

const r1 = makeReceipt({ id: 'r1', tags: ['Hotel', 'Rimborsabile'], amountEur: 30.87 });
const r2 = makeReceipt({ id: 'r2', tags: ['hotel', 'Cliente Rossi'], amountEur: null });
const r3 = makeReceipt({ id: 'r3', tags: ['Vecchio'], deleted: true });
const r4 = makeReceipt({ id: 'r4', tags: [], amountEur: 5 });

test('projectTags: unione ordinata, esclusi gli eliminati', () => {
  expect(projectTags([r1, r2, r3, r4])).toEqual(['Cliente Rossi', 'Hotel', 'Rimborsabile']);
});

test('filterByTag: tag (senza maiuscole), Senza tag, Tutti', () => {
  const all = [r1, r2, r4];
  expect(filterByTag(all, { kind: 'tag', tag: 'HOTEL' }).map((r) => r.id)).toEqual(['r1', 'r2']);
  expect(filterByTag(all, { kind: 'none' }).map((r) => r.id)).toEqual(['r4']);
  expect(filterByTag(all, { kind: 'all' }).map((r) => r.id)).toEqual(['r1', 'r2', 'r4']);
});

test('tagSummary: scontrino con due tag contato in entrambi; senza EUR conta nel numero ma non nel totale', () => {
  const a = makeReceipt({ id: 'a', tags: ['Hotel', 'Rimborsabile'], amountEur: 30.87 });
  const b = makeReceipt({ id: 'b', tags: ['Hotel'], amountEur: null });
  const c = makeReceipt({ id: 'c', tags: ['Rimborsabile'], amountEur: 10 });
  const d = makeReceipt({ id: 'd', tags: ['Hotel'], amountEur: 99, deleted: true });
  expect(tagSummary([a, b, c, d])).toEqual([
    { tag: 'Hotel', count: 2, totalEur: 30.87, missing: 1 },
    { tag: 'Rimborsabile', count: 2, totalEur: 40.87, missing: 0 },
  ]);
});

test('renameTagIn: rinomina, unisce se già presente, elimina con nome vuoto', () => {
  expect(renameTagIn(['Hotel', 'Albergo'], 'hotel', 'Albergo')).toEqual(['Albergo']);
  expect(renameTagIn(['Hotel', 'Cena'], 'Hotel', 'Alloggio')).toEqual(['Alloggio', 'Cena']);
  expect(renameTagIn(['Hotel', 'Cena'], 'Hotel', '')).toEqual(['Cena']);
  expect(renameTagIn(['Cena'], 'Hotel', 'Alloggio')).toEqual(['Cena']);
});

test('effectiveFilter: tag sparito o nessun tag nel progetto -> Tutti', () => {
  expect(effectiveFilter({ kind: 'tag', tag: 'hotel' }, ['Hotel'])).toEqual({ kind: 'tag', tag: 'hotel' });
  expect(effectiveFilter({ kind: 'tag', tag: 'Vecchio' }, ['Hotel'])).toEqual({ kind: 'all' });
  expect(effectiveFilter({ kind: 'none' }, ['Hotel'])).toEqual({ kind: 'none' });
  expect(effectiveFilter({ kind: 'none' }, [])).toEqual({ kind: 'all' });
});
