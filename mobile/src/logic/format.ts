/** Formati italiani senza dipendere da Intl (supporto variabile sui motori mobili). */
export function formatNumberIt(n: number, decimals: number): string {
  const sign = n < 0 ? '-' : '';
  const [int, dec] = Math.abs(n).toFixed(decimals).split('.');
  const grouped = int.replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  return sign + grouped + (dec ? ',' + dec : '');
}

export function formatDateIt(iso: string | null): string {
  if (!iso || !/^\d{4}-\d{2}-\d{2}$/.test(iso)) return '';
  const [y, m, d] = iso.split('-');
  return `${d}/${m}/${y}`;
}

/** Decimali tipici per valuta (OMR/KWD/BHD a 3). */
export function currencyDecimals(currency: string | null): number {
  return currency && ['OMR', 'KWD', 'BHD', 'JOD', 'TND'].includes(currency) ? 3 : 2;
}
