/** Alias dei codici valuta restituiti dal modello (come la versione desktop). */
const CURRENCY_ALIASES: Record<string, string> = {
  RO: 'OMR', 'R.O.': 'OMR', RIAL: 'OMR', 'OMANI RIAL': 'OMR',
  '€': 'EUR', EURO: 'EUR', EUROS: 'EUR',
  $: 'USD', US$: 'USD', DOLLAR: 'USD',
  '£': 'GBP',
  DHS: 'AED', DH: 'AED', DIRHAM: 'AED',
  SR: 'SAR',
  RP: 'IDR',
};

export function normalizeCurrency(raw: string | null | undefined): string | null {
  const code = String(raw ?? '').trim().toUpperCase();
  if (!code) return null;
  return CURRENCY_ALIASES[code] ?? code;
}

/**
 * Converte un importo scritto a mano. Con sia "." sia "," il separatore decimale
 * è l'ultimo che compare; con la sola "," è decimale (anche "12,500" → 12.5,
 * caso tipico del Rial omanita a 3 decimali).
 */
export function parseAmount(raw: string | number | null | undefined): number | null {
  if (raw === null || raw === undefined) return null;
  if (typeof raw === 'number') return Number.isFinite(raw) ? raw : null;
  let s = raw.trim().replace(/\s/g, '');
  if (!s) return null;
  const lastDot = s.lastIndexOf('.');
  const lastComma = s.lastIndexOf(',');
  if (lastDot >= 0 && lastComma >= 0) {
    if (lastComma > lastDot) s = s.replace(/\./g, '').replace(',', '.');
    else s = s.replace(/,/g, '');
  } else if (lastComma >= 0) {
    s = s.replace(',', '.');
  }
  if (!/^-?\d+(\.\d+)?$/.test(s)) return null;
  return Number(s);
}

/** Tassi di riserva (1 unità → EUR), valori approssimati di fine 2026. */
export const FALLBACK_EUR_RATES: Record<string, number> = {
  EUR: 1,
  OMR: 2.39,
  USD: 0.92,
  AED: 0.25,
  SAR: 0.245,
  IDR: 0.000057,
  KZT: 0.0018,
  UZS: 0.000072,
  GBP: 1.17,
};

export function roundEur(n: number): number {
  return Math.round((n + Number.EPSILON) * 100) / 100;
}
