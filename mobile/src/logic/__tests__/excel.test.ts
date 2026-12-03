import * as XLSX from 'xlsx';
import { buildWorkbookBase64, EXCEL_COLUMNS, receiptsToRows, tagSummaryRows, totalEur } from '../excel';
import { makeReceipt } from '../../testing/fixtures';

const receipts = [
  makeReceipt({ id: 'b', date: '2024-12-18', amount: 7, currency: 'USD', amountEur: 6.44, merchant: 'Café مقهى', place: 'Dubai', file: 'b.jpg' }),
  makeReceipt({ id: 'a', date: '2024-12-17', amount: 40, currency: 'EUR', amountEur: 40, merchant: 'Bar Roma', place: '', file: 'a.jpg', tags: ['Hotel', 'Rimborsabile'] }),
  makeReceipt({ id: 'n', date: null, amount: null, currency: null, amountEur: null, merchant: '', place: '', file: 'n.jpg' }),
  makeReceipt({ id: 'x', deleted: true, amountEur: 999 }),
];

test('colonne del desktop più Tag dopo Sottocategoria (il desktop legge per nome)', () => {
  expect(EXCEL_COLUMNS).toEqual(['Data', 'Importo Originale', 'Valuta', 'Importo (EUR)', 'Descrizione', 'Categoria', 'Sottocategoria', 'Tag', 'File']);
});

test('righe: header, ordine per data (null in fondo), eliminati esclusi, numeri come numeri', () => {
  const rows = receiptsToRows(receipts);
  expect(rows[0]).toEqual([...EXCEL_COLUMNS]);
  expect(rows).toHaveLength(4);
  expect(rows[1]).toEqual(['2024-12-17', 40, 'EUR', 40, 'Bar Roma', 'Shopping', 'Supermercato', 'Hotel, Rimborsabile', 'a.jpg']);
  expect(rows[2][4]).toBe('Café مقهى - Dubai');
  expect(rows[3][0]).toBeNull();
});

test('workbook riletto: foglio Scontrini con 3 righe dati', () => {
  const wb = XLSX.read(buildWorkbookBase64(receipts), { type: 'base64' });
  expect(wb.SheetNames).toEqual(['Scontrini', 'Per tag']);
  const data = XLSX.utils.sheet_to_json<Record<string, unknown>>(wb.Sheets.Scontrini);
  expect(data).toHaveLength(3);
  expect(data[0]['Importo (EUR)']).toBe(40);
});

test('totalEur: esclude eliminati e conta quelli senza importo', () => {
  expect(totalEur(receipts)).toEqual({ total: 46.44, missing: 1 });
});

test('tagSummaryRows: intestazione e una riga per tag', () => {
  expect(tagSummaryRows(receipts)).toEqual([
    ['Tag', 'Scontrini', 'Totale EUR', 'Senza importo'],
    ['Hotel', 1, 40, 0],
    ['Rimborsabile', 1, 40, 0],
  ]);
});

test('progetto senza tag: solo il foglio Scontrini', () => {
  const plain = receipts.map((r) => ({ ...r, tags: [] }));
  expect(XLSX.read(buildWorkbookBase64(plain), { type: 'base64' }).SheetNames).toEqual(['Scontrini']);
});
