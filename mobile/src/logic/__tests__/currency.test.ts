import { FALLBACK_EUR_RATES, normalizeCurrency, parseAmount, roundEur } from '../currency';

test.each([
  ['RO', 'OMR'], ['r.o.', 'OMR'], ['Rial', 'OMR'], ['€', 'EUR'], ['euro', 'EUR'],
  ['US$', 'USD'], ['$', 'USD'], ['£', 'GBP'], ['Dhs', 'AED'], ['SR', 'SAR'], ['Rp', 'IDR'], [' eur ', 'EUR'],
])('normalizeCurrency(%s) = %s', (raw, expected) => {
  expect(normalizeCurrency(raw)).toBe(expected);
});

test('normalizeCurrency: vuoto o null -> null', () => {
  expect(normalizeCurrency('')).toBeNull();
  expect(normalizeCurrency('  ')).toBeNull();
  expect(normalizeCurrency(null)).toBeNull();
  expect(normalizeCurrency(undefined)).toBeNull();
});

test.each([
  ['12,5', 12.5], ['12,500', 12.5], ['1.234,56', 1234.56], ['1,234.56', 1234.56],
  [7, 7], ['7.25', 7.25], [' 40 ', 40], ['abc', null], ['', null], [null, null],
])('parseAmount(%p) = %p', (raw, expected) => {
  expect(parseAmount(raw as string | number | null)).toBe(expected);
});

test('tabella di riserva: valute del desktop presenti, EUR = 1', () => {
  for (const c of ['OMR', 'USD', 'AED', 'SAR', 'IDR', 'KZT', 'UZS', 'GBP']) {
    expect(FALLBACK_EUR_RATES[c]).toBeGreaterThan(0);
  }
  expect(FALLBACK_EUR_RATES.EUR).toBe(1);
});

test('roundEur arrotonda a 2 decimali', () => {
  expect(roundEur(30.8725)).toBe(30.87);
  expect(roundEur(0.125)).toBe(0.13);
});
