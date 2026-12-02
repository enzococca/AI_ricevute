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

/** Data scritta a mano (gg/mm/aaaa, gg-mm-aa o AAAA-MM-GG) → AAAA-MM-GG, null se non valida. */
export function parseDateInput(raw: string): string | null {
  const s = raw.trim();
  let y: number, m: number, d: number;
  let match = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
  if (match) {
    [y, m, d] = [Number(match[1]), Number(match[2]), Number(match[3])];
  } else if ((match = s.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2}|\d{4})$/))) {
    [d, m, y] = [Number(match[1]), Number(match[2]), Number(match[3])];
    if (y < 100) y += 2000;
  } else {
    return null;
  }
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== m - 1 || dt.getUTCDate() !== d) return null;
  return `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}
