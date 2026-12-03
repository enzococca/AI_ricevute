import * as XLSX from 'xlsx';
import { roundEur } from './currency';
import { tagSummary } from './tags';
import type { Receipt } from './types';

export const EXCEL_COLUMNS = [
  'Data', 'Importo Originale', 'Valuta', 'Importo (EUR)', 'Descrizione', 'Categoria', 'Sottocategoria', 'Tag', 'File',
] as const;

export function description(r: Pick<Receipt, 'merchant' | 'place'>): string {
  return [r.merchant.trim(), r.place.trim()].filter(Boolean).join(' - ');
}

/** Scontrini non eliminati, in ordine di data (quelli senza data in fondo). */
export function activeSorted(receipts: Receipt[]): Receipt[] {
  return receipts
    .filter((r) => !r.deleted)
    .sort((a, b) => (a.date ?? '9999') .localeCompare(b.date ?? '9999') || a.createdAt.localeCompare(b.createdAt));
}

export function receiptsToRows(receipts: Receipt[]): (string | number | null)[][] {
  return [
    [...EXCEL_COLUMNS],
    ...activeSorted(receipts).map((r) => [
      r.date, r.amount, r.currency, r.amountEur, description(r), r.category, r.subcategory, r.tags.join(', '), r.file,
    ]),
  ];
}

export function buildWorkbookBase64(receipts: Receipt[]): string {
  const sheet = XLSX.utils.aoa_to_sheet(receiptsToRows(receipts));
  sheet['!cols'] = [15, 15, 10, 15, 40, 20, 25, 25, 25].map((wch) => ({ wch }));
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, sheet, 'Scontrini');
  const byTag = tagSummaryRows(receipts);
  if (byTag.length > 1) {
    const tagSheet = XLSX.utils.aoa_to_sheet(byTag);
    tagSheet['!cols'] = [30, 12, 15, 14].map((wch) => ({ wch }));
    XLSX.utils.book_append_sheet(wb, tagSheet, 'Per tag');
  }
  return XLSX.write(wb, { type: 'base64', bookType: 'xlsx' });
}

export function totalEur(receipts: Receipt[]): { total: number; missing: number } {
  let total = 0;
  let missing = 0;
  for (const r of receipts) {
    if (r.deleted) continue;
    if (r.amountEur === null) missing++;
    else total += r.amountEur;
  }
  return { total: roundEur(total), missing };
}

/** Foglio "Per tag": uno scontrino con più tag è contato in ognuno. */
export function tagSummaryRows(receipts: Receipt[]): (string | number)[][] {
  return [
    ['Tag', 'Scontrini', 'Totale EUR', 'Senza importo'],
    ...tagSummary(receipts).map((t) => [t.tag, t.count, t.totalEur, t.missing]),
  ];
}
