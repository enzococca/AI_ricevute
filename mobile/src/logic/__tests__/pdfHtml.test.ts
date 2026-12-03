import { buildReportHtml } from '../pdfHtml';
import { formatDateIt, formatNumberIt } from '../format';
import { makeProject, makeReceipt } from '../../testing/fixtures';

test('formati italiani', () => {
  expect(formatNumberIt(1234.5, 2)).toBe('1.234,50');
  expect(formatNumberIt(12.5, 3)).toBe('12,500');
  expect(formatNumberIt(-3, 2)).toBe('-3,00');
  expect(formatDateIt('2024-12-16')).toBe('16/12/2024');
  expect(formatDateIt(null)).toBe('');
});

test('report: A4 orizzontale, totale, categorie, arabo intatto, HTML escapato', () => {
  const html = buildReportHtml(
    makeProject({ name: 'Oman & co' }),
    [
      makeReceipt({ id: 'a', amountEur: 40, category: 'Cibo e Ristorazione', merchant: '<script>x</script>' }),
      makeReceipt({ id: 'b', amountEur: 6.44, category: 'Trasporti', merchant: 'مقهى' }),
      makeReceipt({ id: 'c', amountEur: null }),
      makeReceipt({ id: 'd', amountEur: 500, deleted: true }),
    ],
    '2026-12-03T10:00:00.000Z',
  );
  expect(html).toContain('size: A4 landscape');
  expect(html).toContain('Totale spese: 46,44 EUR');
  expect(html).toContain('Scontrini senza importo: 1');
  expect(html).toContain('Spese per categoria');
  expect(html).toContain('Cibo e Ristorazione');
  expect(html).toContain('مقهى');
  expect(html).toContain('Oman &amp; co');
  expect(html).not.toContain('<script>x');
  expect(html).toContain('&lt;script&gt;');
  expect(html).not.toContain('500,00');
});

test('report con tag: colonna Tag, tag escapati, riepilogo per tag con la nota', () => {
  const html = buildReportHtml(
    makeProject(),
    [
      makeReceipt({ id: 'a', amountEur: 40, tags: ['Hotel', 'Rimborsabile'] }),
      makeReceipt({ id: 'b', amountEur: 10, tags: ['<b>x'] }),
      makeReceipt({ id: 'c', amountEur: null, tags: ['Hotel'] }),
    ],
    '2026-12-03T10:00:00.000Z',
  );
  expect(html).toContain('<th>Tag</th>');
  expect(html).toContain('Hotel, Rimborsabile');
  expect(html).toContain('&lt;b&gt;x');
  expect(html).toContain('Spese per tag');
  expect(html).toContain('Hotel (2, 1 senza importo)');
  expect(html).toContain('Uno scontrino con più tag è contato in ognuno.');
});

test('report senza tag: niente riepilogo per tag', () => {
  const html = buildReportHtml(makeProject(), [makeReceipt()], '2026-12-03T10:00:00.000Z');
  expect(html).not.toContain('Spese per tag');
});

import { parseDateInput } from '../format';

test.each([
  ['16/12/2024', '2024-12-16'], ['6/1/2025', '2025-01-06'], ['16-12-24', '2024-12-16'],
  ['2024-12-16', '2024-12-16'], ['', null], ['31/02/2024', null], ['abc', null],
])('parseDateInput(%p) = %p', (raw, expected) => {
  expect(parseDateInput(raw)).toBe(expected);
});
