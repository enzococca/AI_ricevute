/** Dal modulo di modifica allo scontrino da salvare. */
import { normalizeCurrency, parseAmount } from './currency';
import { currencyDecimals, formatDateIt, formatNumberIt, parseDateInput } from './format';
import { normalizeTags } from './tags';
import type { Category, Receipt } from './types';

export interface ReceiptFormValues {
  date: string;
  amount: string;
  currency: string;
  merchant: string;
  place: string;
  subcategory: string;
}

export function formFromReceipt(r: Receipt): ReceiptFormValues {
  return {
    date: formatDateIt(r.date),
    amount: r.amount === null ? '' : formatNumberIt(r.amount, currencyDecimals(r.currency)).replace(/\./g, ''),
    currency: r.currency ?? '',
    merchant: r.merchant, place: r.place, subcategory: r.subcategory,
  };
}

/**
 * Applica il modulo a `base`, lo scontrino con cui il modulo è stato riempito: i campi non toccati
 * restano esattamente come in `base` (niente arrotondamenti o spazi tolti), così una modifica dei soli
 * tag resta tale. Il testo scritto nel campo tag e non confermato viene aggiunto.
 */
export function applyForm(
  base: Receipt, form: ReceiptFormValues, category: Category, tags: string[], tagDraft: string, now: string,
): { receipt: Receipt } | { error: string } {
  const initial = formFromReceipt(base);
  const changed = (k: keyof ReceiptFormValues) => form[k] !== initial[k];

  let date = base.date;
  if (changed('date')) {
    date = form.date.trim() ? parseDateInput(form.date) : null;
    if (form.date.trim() && !date) return { error: 'Data non valida' };
  }
  let amount = base.amount;
  if (changed('amount')) {
    amount = form.amount.trim() ? parseAmount(form.amount) : null;
    if (form.amount.trim() && amount === null) return { error: 'Importo non valido' };
  }
  const text = (k: 'merchant' | 'place' | 'subcategory') => (changed(k) ? form[k].trim() : base[k]);
  return {
    receipt: {
      ...base,
      date,
      amount,
      currency: changed('currency') ? normalizeCurrency(form.currency) : base.currency,
      merchant: text('merchant'), place: text('place'), subcategory: text('subcategory'),
      category,
      tags: normalizeTags([...tags, tagDraft]),
      updatedAt: now,
    },
  };
}
