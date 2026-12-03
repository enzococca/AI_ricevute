import type { Project, Receipt } from '../logic/types';

export function makeProject(over: Partial<Project> = {}): Project {
  return { id: 'p1', name: 'Viaggio Oman', createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-01T00:00:00.000Z', deleted: false, ...over };
}

export function makeReceipt(over: Partial<Receipt> = {}): Receipt {
  return {
    id: 'r1', projectId: 'p1',
    date: '2024-12-16', amount: 12.5, currency: 'OMR', amountEur: 30.87,
    rate: 2.4698, rateDate: '2024-12-16', rateSource: 'currency-api',
    merchant: 'Lulu', place: 'Muscat', category: 'Shopping', subcategory: 'Supermercato',
    file: 'r1.jpg', hash: 'h1', status: 'done', error: null, attempts: 0,
    author: 'Enzo', possibleDuplicateOf: null, tags: [],
    createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-01T00:00:00.000Z', deleted: false,
    ...over,
  };
}
