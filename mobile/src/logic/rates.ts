/**
 * Tassi di cambio storici verso EUR (fawazahmed0/currency-api: gratuito, senza chiave).
 * Lo storico giornaliero parte dal 2024-03-06.
 */

export type FetchFn = (
  url: string,
) => Promise<{ ok: boolean; status: number; json(): Promise<any> }>;

export interface RateResult {
  rate: number;
  rateDate: string;
  source: 'currency-api' | 'currency-api-mirror' | 'riserva' | 'identità';
  approximate: boolean;
}

/** Nessuna risposta utilizzabile per problemi di rete: l'operazione va ritentata. */
export class NetworkError extends Error {
  constructor(message = 'Connessione non disponibile') {
    super(message);
    this.name = 'NetworkError';
  }
}

export const HISTORY_START = '2024-03-06';
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

export function rateUrls(currency: string, date: string): string[] {
  const cur = currency.toLowerCase();
  return [
    `https://cdn.jsdelivr.net/npm/@fawazahmed0/currency-api@${date}/v1/currencies/${cur}.json`,
    `https://${date}.currency-api.pages.dev/v1/currencies/${cur}.json`,
  ];
}

type Attempt =
  | { kind: 'ok'; rate: number | null; date: string | null; source: RateResult['source'] }
  | { kind: 'not-found' }
  | { kind: 'failed'; reasons: string[] };

async function fetchDay(currency: string, date: string, fetchFn: FetchFn): Promise<Attempt> {
  const sources: RateResult['source'][] = ['currency-api', 'currency-api-mirror'];
  const urls = rateUrls(currency, date);
  let notFound = 0;
  const reasons: string[] = [];
  for (let i = 0; i < urls.length; i++) {
    try {
      const res = await fetchFn(urls[i]);
      if (res.status === 404) {
        notFound++;
        continue;
      }
      if (!res.ok) {
        reasons.push(`HTTP ${res.status}`);
        continue;
      }
      const body = await res.json();
      const eur = body?.[currency.toLowerCase()]?.eur;
      const rate = typeof eur === 'number' && eur > 0 ? eur : null;
      return { kind: 'ok', rate, date: typeof body?.date === 'string' ? body.date : null, source: sources[i] };
    } catch (e) {
      // errore di rete: prova la fonte successiva
      reasons.push(e instanceof Error ? e.message : String(e));
    }
  }
  return notFound === urls.length ? { kind: 'not-found' } : { kind: 'failed', reasons };
}

/**
 * Tasso 1 `currency` → EUR alla data dello scontrino.
 * Ritorna null se la valuta non è conosciuta; lancia NetworkError se non si
 * raggiunge nessuna fonte.
 */
export async function getRateToEur(
  currency: string,
  date: string | null,
  fetchFn: FetchFn,
  today: string,
): Promise<RateResult | null> {
  const cur = currency.trim().toUpperCase();
  const validDate = date && ISO_DATE.test(date) ? date : null;

  if (cur === 'EUR') {
    return { rate: 1, rateDate: validDate ?? today, source: 'identità', approximate: false };
  }

  let queryDate: string;
  let approximate = false;
  if (!validDate || validDate > today) {
    queryDate = 'latest';
    approximate = true;
  } else if (validDate < HISTORY_START) {
    queryDate = HISTORY_START;
    approximate = true;
  } else {
    queryDate = validDate;
  }

  let attempt = await fetchDay(cur, queryDate, fetchFn);
  if (attempt.kind === 'not-found' && queryDate !== 'latest') {
    // Giorno non ancora pubblicato (o valuta assente): ripiega sull'ultimo disponibile
    approximate = true;
    queryDate = 'latest';
    attempt = await fetchDay(cur, queryDate, fetchFn);
  }

  if (attempt.kind === 'failed') throw new NetworkError(`Tasso non raggiungibile: ${attempt.reasons.join('; ')}`);
  if (attempt.kind === 'not-found' || attempt.rate === null) return null;

  const rateDate = queryDate === 'latest' ? attempt.date ?? today : queryDate;
  return { rate: attempt.rate, rateDate, source: attempt.source, approximate };
}
