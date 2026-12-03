import { makeReceipt } from '../../testing/fixtures';
import { applyForm, formFromReceipt } from '../receiptEdit';

const NOW = '2026-12-03T12:00:00.000Z';

test('modulo non toccato: lo scontrino resta identico (anche OMR a 3 decimali e testi con spazi)', () => {
  const base = makeReceipt({ amount: 2.803, currency: 'OMR', merchant: ' Lulu ', place: 'Muscat ', amountEur: 6.92 });
  const res = applyForm(base, formFromReceipt(base), base.category, base.tags, '', NOW);
  expect(res).toEqual({ receipt: { ...base, updatedAt: NOW } });
});

test('solo un tag aggiunto: cambia solo tags (base presa quando il modulo è stato riempito)', () => {
  const base = makeReceipt({ status: 'pending', date: null, amount: null, currency: null, merchant: '', place: '' });
  const res = applyForm(base, formFromReceipt(base), base.category, ['Hotel'], '', NOW);
  expect(res).toEqual({ receipt: { ...base, tags: ['Hotel'], updatedAt: NOW } });
});

test('tag scritto ma non confermato con Invio: viene salvato', () => {
  const base = makeReceipt({ tags: ['Cena'] });
  const res = applyForm(base, formFromReceipt(base), base.category, base.tags, '  hotel ', NOW);
  expect(res).toMatchObject({ receipt: { tags: ['Cena', 'hotel'] } });
});

test('campi modificati: valori letti dal modulo', () => {
  const base = makeReceipt();
  const form = { ...formFromReceipt(base), amount: '1.234,5', date: '6/1/2025', merchant: ' Bar ' };
  const res = applyForm(base, form, 'Trasporti', [], '', NOW);
  expect(res).toMatchObject({ receipt: { amount: 1234.5, date: '2025-01-06', merchant: 'Bar', category: 'Trasporti' } });
});

test('data o importo non validi: errore', () => {
  const base = makeReceipt();
  expect(applyForm(base, { ...formFromReceipt(base), date: '31/02/2024' }, base.category, [], '', NOW)).toEqual({ error: 'Data non valida' });
  expect(applyForm(base, { ...formFromReceipt(base), amount: 'abc' }, base.category, [], '', NOW)).toEqual({ error: 'Importo non valido' });
});
