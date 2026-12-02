import { findPossibleDuplicate } from '../duplicates';
import { makeReceipt } from '../../testing/fixtures';

test('stessa data, importo ed esercente (maiuscole/spazi diversi) -> duplicato', () => {
  const a = makeReceipt({ id: 'a', merchant: ' LULU ' });
  const b = makeReceipt({ id: 'b', merchant: 'lulu', amount: 12.501 });
  expect(findPossibleDuplicate(a, [a, b])?.id).toBe('b');
});

test('importo diverso -> non duplicato', () => {
  expect(findPossibleDuplicate(makeReceipt({ id: 'a' }), [makeReceipt({ id: 'b', amount: 13 })])).toBeNull();
});

test('importo o data null -> mai duplicato', () => {
  expect(findPossibleDuplicate(makeReceipt({ id: 'a', amount: null }), [makeReceipt({ id: 'b', amount: null })])).toBeNull();
  expect(findPossibleDuplicate(makeReceipt({ id: 'a', date: null }), [makeReceipt({ id: 'b', date: null })])).toBeNull();
});

test('esclude sé stesso ed eliminati', () => {
  const a = makeReceipt({ id: 'a' });
  expect(findPossibleDuplicate(a, [a, makeReceipt({ id: 'b', deleted: true })])).toBeNull();
});
