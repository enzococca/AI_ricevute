/**
 * Coda di elaborazione degli scontrini: estrazione (GPT-4o) → tasso del giorno → EUR.
 * Gli scontrini restano in coda finché non c'è rete; nessun dialogo bloccante.
 */
import { cacheRate, cachedRate, listReceipts, receiptsByStatus, saveReceipt } from '../db/repo';
import type { Db } from '../db/db';
import { FALLBACK_EUR_RATES, roundEur } from '../logic/currency';
import { findPossibleDuplicate } from '../logic/duplicates';
import { AuthError, extractReceipt } from '../logic/extract';
import { getRateToEur, NetworkError, type RateResult } from '../logic/rates';
import type { Receipt } from '../logic/types';

export const MAX_ATTEMPTS = 3;

export type HttpFetch = (url: string, init?: any) => Promise<{ ok: boolean; status: number; json(): Promise<any> }>;

export interface QueueDeps {
  db: Db;
  getApiKey(): Promise<string | null>;
  readImageBase64(file: string): Promise<string>;
  extract: typeof extractReceipt;
  getRate: typeof getRateToEur;
  fetchFn: HttpFetch;
  today(): string;
  now(): string;
  onChange(): void;
}

async function save(deps: QueueDeps, r: Receipt): Promise<Receipt> {
  const updated = { ...r, updatedAt: deps.now() };
  await saveReceipt(deps.db, updated);
  deps.onChange();
  return updated;
}

export async function recoverInterrupted(deps: QueueDeps): Promise<void> {
  for (const r of await receiptsByStatus(deps.db, ['analyzing'])) {
    await save(deps, { ...r, status: 'pending' });
  }
}

async function markDuplicate(deps: QueueDeps, r: Receipt): Promise<Receipt> {
  const others = await listReceipts(deps.db, r.projectId);
  return { ...r, possibleDuplicateOf: findPossibleDuplicate(r, others)?.id ?? null };
}

/** Passo del tasso: completa lo scontrino o lo lascia in attesa della rete. */
async function convert(deps: QueueDeps, r: Receipt): Promise<Receipt> {
  if (r.amount === null || !r.currency) {
    return save(deps, await markDuplicate(deps, { ...r, amountEur: null, rate: null, rateDate: null, rateSource: null, status: 'done', error: null, attempts: 0 }));
  }

  const cacheKey = r.date ?? `latest:${deps.today()}`;
  let result: RateResult | null = await cachedRate(deps.db, r.currency, cacheKey);
  if (!result) {
    try {
      result = await deps.getRate(r.currency, r.date, deps.fetchFn, deps.today());
      if (result) await cacheRate(deps.db, r.currency, cacheKey, result);
    } catch (e) {
      if (!(e instanceof NetworkError)) throw e;
      const attempts = r.attempts + 1;
      const fallback = FALLBACK_EUR_RATES[r.currency];
      if (attempts < MAX_ATTEMPTS) {
        return save(deps, { ...r, status: 'waiting_rate', attempts, error: null });
      }
      if (fallback === undefined) {
        return save(deps, await markDuplicate(deps, { ...r, status: 'done', attempts, amountEur: null, error: `Tasso non disponibile per ${r.currency}` }));
      }
      result = { rate: fallback, rateDate: deps.today(), source: 'riserva', approximate: true };
    }
  }

  if (!result) {
    return save(deps, await markDuplicate(deps, {
      ...r, status: 'done', attempts: 0, amountEur: null, rate: null, rateDate: null, rateSource: null,
      error: `Tasso non disponibile per ${r.currency}`,
    }));
  }
  return save(deps, await markDuplicate(deps, {
    ...r,
    status: 'done',
    attempts: 0,
    error: null,
    rate: result.rate,
    rateDate: result.rateDate,
    rateSource: result.source,
    amountEur: roundEur(r.amount * result.rate),
  }));
}

export async function processOne(deps: QueueDeps, receipt: Receipt): Promise<Receipt> {
  if (receipt.status === 'waiting_rate') return convert(deps, receipt);

  const apiKey = await deps.getApiKey();
  if (!apiKey) return save(deps, { ...receipt, status: 'pending', error: 'Chiave OpenAI mancante' });

  let r = await save(deps, { ...receipt, status: 'analyzing' });
  try {
    const image = await deps.readImageBase64(r.file);
    const x = await deps.extract(apiKey, image, deps.fetchFn);
    r = {
      ...r,
      date: x.date, amount: x.amount, currency: x.currency, merchant: x.merchant, place: x.place,
      category: x.category, subcategory: x.subcategory, attempts: 0, error: null,
    };
  } catch (e) {
    if (e instanceof NetworkError) return save(deps, { ...r, status: 'pending' });
    if (e instanceof AuthError) return save(deps, { ...r, status: 'error', error: e.message });
    const attempts = r.attempts + 1;
    const message = e instanceof Error ? e.message : String(e);
    return save(deps, { ...r, attempts, error: message, status: attempts >= MAX_ATTEMPTS ? 'error' : 'pending' });
  }
  return convert(deps, r);
}

/** Ricalcola l'EUR dopo una modifica di data, importo o valuta. */
export async function recomputeEur(deps: QueueDeps, r: Receipt): Promise<Receipt> {
  return convert(deps, { ...r, status: 'waiting_rate', attempts: 0 });
}

const running = new WeakMap<Db, { promise: Promise<void>; again: boolean }>();

export async function runQueue(deps: QueueDeps, concurrency = 2): Promise<void> {
  const current = running.get(deps.db);
  if (current) {
    current.again = true;
    return current.promise;
  }
  const state = { promise: Promise.resolve(), again: true };
  state.promise = (async () => {
    try {
      while (state.again) {
        state.again = false;
        if (!(await deps.getApiKey())) return;
        const todo = await receiptsByStatus(deps.db, ['pending', 'waiting_rate']);
        let index = 0;
        const worker = async () => {
          while (index < todo.length) {
            const r = todo[index++];
            try {
              await processOne(deps, r);
            } catch {
              // errore imprevisto su uno scontrino: non blocca gli altri
            }
          }
        };
        await Promise.all(Array.from({ length: Math.max(1, concurrency) }, worker));
      }
    } finally {
      running.delete(deps.db);
    }
  })();
  running.set(deps.db, state);
  return state.promise;
}
