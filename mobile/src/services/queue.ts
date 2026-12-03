/**
 * Coda di elaborazione degli scontrini: estrazione (GPT-4o) → tasso del giorno → EUR.
 * Gli scontrini restano in coda finché non c'è rete; nessun dialogo bloccante.
 */
import { cacheRate, cachedRate, getReceipt, listReceipts, receiptsByStatus, saveReceipt, saveReceiptIfUnchanged } from '../db/repo';
import type { Db } from '../db/db';
import { FALLBACK_EUR_RATES, roundEur } from '../logic/currency';
import { findPossibleDuplicate } from '../logic/duplicates';
import { AuthError, extractReceipt } from '../logic/extract';
import type { LlmConfig } from '../logic/llm';
import { getRateToEur, NetworkError, type RateResult } from '../logic/rates';
import type { Receipt } from '../logic/types';

export const MAX_ATTEMPTS = 3;
export const MISSING_KEY = 'Chiave mancante';

export type HttpFetch = (url: string, init?: any) => Promise<{ ok: boolean; status: number; json(): Promise<any> }>;

export interface QueueDeps {
  db: Db;
  /** Modello configurato, o null se manca la chiave/indirizzo. */
  getLlm(): Promise<LlmConfig | null>;
  readImageBase64(file: string): Promise<string>;
  extract: typeof extractReceipt;
  getRate: typeof getRateToEur;
  fetchFn: HttpFetch;
  today(): string;
  now(): string;
  onChange(): void;
}

/** La riga è cambiata (modifica o eliminazione dell'utente): la coda si ferma. */
class Conflict extends Error {
  constructor(readonly current: Receipt | null) {
    super('conflict');
  }
}

/** Salva `next` solo se la riga è ancora quella vista in `prev`. */
async function save(deps: QueueDeps, prev: Receipt, next: Receipt): Promise<Receipt> {
  let updated = { ...next, updatedAt: deps.now() };
  if (updated.updatedAt <= prev.updatedAt) updated = { ...updated, updatedAt: new Date(Date.parse(prev.updatedAt) + 1).toISOString() };
  if (!(await saveReceiptIfUnchanged(deps.db, updated, prev.updatedAt))) {
    throw new Conflict(await getReceipt(deps.db, prev.id));
  }
  deps.onChange();
  return updated;
}

export async function recoverInterrupted(deps: QueueDeps): Promise<void> {
  for (const r of await receiptsByStatus(deps.db, ['analyzing'])) {
    await save(deps, r, { ...r, status: 'pending' }).catch(() => undefined);
  }
}

async function markDuplicate(deps: QueueDeps, r: Receipt): Promise<Receipt> {
  const others = await listReceipts(deps.db, r.projectId);
  return { ...r, possibleDuplicateOf: findPossibleDuplicate(r, others)?.id ?? null };
}

/** Passo del tasso: completa lo scontrino o lo lascia in attesa della rete. */
async function convertStep(deps: QueueDeps, r: Receipt): Promise<Receipt> {
  if (r.amount === null || !r.currency) {
    return save(deps, r, await markDuplicate(deps, { ...r, amountEur: null, rate: null, rateDate: null, rateSource: null, status: 'done', error: null, attempts: 0 }));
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
        return save(deps, r, { ...r, status: 'waiting_rate', attempts, error: e.message });
      }
      if (fallback === undefined) {
        return save(deps, r, await markDuplicate(deps, { ...r, status: 'done', attempts, amountEur: null, error: `Tasso non disponibile per ${r.currency}` }));
      }
      result = { rate: fallback, rateDate: deps.today(), source: 'riserva', approximate: true };
    }
  }

  if (!result) {
    return save(deps, r, await markDuplicate(deps, {
      ...r, status: 'done', attempts: 0, amountEur: null, rate: null, rateDate: null, rateSource: null,
      error: `Tasso non disponibile per ${r.currency}`,
    }));
  }
  return save(deps, r, await markDuplicate(deps, {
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

async function run(deps: QueueDeps, fn: () => Promise<Receipt>): Promise<Receipt> {
  try {
    return await fn();
  } catch (e) {
    if (e instanceof Conflict) return e.current as Receipt;
    throw e;
  }
}

export async function processOne(deps: QueueDeps, receipt: Receipt): Promise<Receipt> {
  return run(deps, async () => {
    if (receipt.status === 'waiting_rate') return convertStep(deps, receipt);

    const llm = await deps.getLlm();
    if (!llm) return save(deps, receipt, { ...receipt, status: 'pending', error: MISSING_KEY });

    let r = await save(deps, receipt, { ...receipt, status: 'analyzing' });
    try {
      const image = await deps.readImageBase64(r.file);
      const x = await deps.extract(llm, image, deps.fetchFn);
      const analyzed = {
        ...r,
        date: x.date, amount: x.amount, currency: x.currency, merchant: x.merchant, place: x.place,
        category: x.category, subcategory: x.subcategory, attempts: 0, error: null,
      };
      r = await save(deps, r, analyzed);
    } catch (e) {
      if (e instanceof Conflict) throw e;
      if (e instanceof NetworkError) return save(deps, r, { ...r, status: 'pending', error: e.message });
      if (e instanceof AuthError) return save(deps, r, { ...r, status: 'error', error: e.message });
      const attempts = r.attempts + 1;
      const message = e instanceof Error ? e.message : String(e);
      return save(deps, r, { ...r, attempts, error: message, status: attempts >= MAX_ATTEMPTS ? 'error' : 'pending' });
    }
    return convertStep(deps, r);
  });
}

/** Ricalcola l'EUR dopo una modifica di data, importo o valuta. */
export async function recomputeEur(deps: QueueDeps, r: Receipt): Promise<Receipt> {
  return run(deps, () => convertStep(deps, { ...r, status: 'waiting_rate', attempts: 0 }));
}

/** Campi che l'utente ha cambiato nel modulo rispetto allo scontrino con cui l'aveva aperto. */
function userChanges(original: Receipt, edited: Receipt): Partial<Receipt> {
  const changes: Partial<Receipt> = {};
  for (const k of Object.keys(edited) as (keyof Receipt)[]) {
    if (k === 'updatedAt') continue;
    const same = k === 'tags' ? JSON.stringify(original.tags) === JSON.stringify(edited.tags) : original[k] === edited[k];
    if (!same) (changes as any)[k] = edited[k];
  }
  return changes;
}

const later = (wanted: string, current: string) =>
  wanted > current ? wanted : new Date(Date.parse(current) + 1).toISOString();

const MAX_SAVE_TRIES = 5;

/**
 * Salvataggio di una modifica fatta a mano. Si applicano solo i campi cambiati, sullo scontrino com'è
 * ora nel database (l'analisi può essere arrivata dopo l'apertura del modulo), con una scrittura
 * condizionata ritentata se nel frattempo qualcuno lo ha modificato.
 * - Solo tag: la coda non si ferma (se era in analisi torna in coda, perché quel risultato verrà scartato).
 * - Altri campi: i dati dell'utente vincono; se era in coda non viene più rianalizzato (resta Riprova);
 *   se cambiano data, importo o valuta l'EUR viene ricalcolato.
 */
export async function saveUserEdit(deps: QueueDeps, original: Receipt, edited: Receipt): Promise<Receipt> {
  const changes = userChanges(original, edited);
  const keys = Object.keys(changes);
  let current = (await getReceipt(deps.db, original.id)) ?? original;
  if (keys.length === 0) return current;
  const onlyTags = keys.length === 1 && keys[0] === 'tags';

  for (let i = 0; i < MAX_SAVE_TRIES; i++) {
    const merged: Receipt = { ...current, ...changes, updatedAt: later(edited.updatedAt, current.updatedAt) };
    const queued = current.status === 'pending' || current.status === 'analyzing' || current.status === 'error';
    const moneyChanged = merged.date !== current.date || merged.amount !== current.amount || merged.currency !== current.currency;
    const toSave: Receipt = onlyTags
      ? { ...merged, status: current.status === 'analyzing' ? 'pending' : current.status }
      : queued
        ? { ...merged, status: 'waiting_rate', error: null, attempts: 0 }
        : merged;
    if (await saveReceiptIfUnchanged(deps.db, toSave, current.updatedAt, true)) {
      deps.onChange();
      return !onlyTags && (queued || moneyChanged) ? recomputeEur(deps, toSave) : toSave;
    }
    const fresh = await getReceipt(deps.db, original.id);
    if (!fresh || fresh.deleted) return fresh ?? current;
    current = fresh;
  }
  throw new Error('Lo scontrino è stato modificato più volte nello stesso momento: riprova');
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
        // Senza chiave si completano comunque gli scontrini che aspettano solo il tasso.
        const statuses: Receipt['status'][] = (await deps.getLlm()) ? ['pending', 'waiting_rate'] : ['waiting_rate'];
        const todo = await receiptsByStatus(deps.db, statuses);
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
