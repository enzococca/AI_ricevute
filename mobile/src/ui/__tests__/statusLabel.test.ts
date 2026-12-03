import { makeReceipt } from '../../testing/fixtures';
import { statusLabel } from '../ReceiptRow';

test('in attesa con un motivo -> il motivo è nella lista', () => {
  const r = makeReceipt({ status: 'pending', error: 'Quota di Google Gemini esaurita: riprovo più tardi' });
  expect(statusLabel(r)?.text).toBe('In attesa: Quota di Google Gemini esaurita: riprovo più tardi');
});

test('in attesa senza motivo o senza chiave', () => {
  expect(statusLabel(makeReceipt({ status: 'pending', error: null }))?.text).toBe('In attesa');
  expect(statusLabel(makeReceipt({ status: 'pending', error: 'Chiave mancante' }))?.text).toBe('In attesa della chiave');
});
