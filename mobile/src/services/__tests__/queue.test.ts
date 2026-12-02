import { randomUUID } from 'crypto';
import { migrate } from '../../db/schema';
import { getReceipt, saveReceipt } from '../../db/repo';
import { testDb } from '../../db/testDb';
import { AuthError, type Extraction } from '../../logic/extract';
import { NetworkError, type RateResult } from '../../logic/rates';
import { makeReceipt } from '../../testing/fixtures';
import { processOne, recomputeEur, recoverInterrupted, runQueue, type QueueDeps } from '../queue';

const LULU: Extraction = {
  date: '2024-12-16', amount: 12.5, currency: 'OMR', merchant: 'Lulu', place: 'Muscat', category: 'Shopping', subcategory: 'Supermercato',
};
const RATE: RateResult = { rate: 2.4698, rateDate: '2024-12-16', source: 'currency-api', approximate: false };

async function setup(over: Partial<QueueDeps> = {}) {
  const db = testDb();
  await migrate(db, randomUUID, () => 'T0');
  let tick = 0;
  const deps: QueueDeps = {
    db,
    getApiKey: async () => 'sk-test',
    readImageBase64: async () => 'QUJD',
    extract: jest.fn(async () => LULU),
    getRate: jest.fn(async () => RATE),
    fetchFn: jest.fn() as any,
    today: () => '2026-12-03',
    now: () => `2026-12-03T10:00:${String(++tick).padStart(2, '0')}.000Z`,
    onChange: jest.fn(),
    ...over,
  };
  const pending = makeReceipt({
    id: 'r1', status: 'pending', date: null, amount: null, currency: null, amountEur: null, rate: null,
    rateDate: null, rateSource: null, merchant: '', place: '', category: 'Altro', subcategory: '',
  });
  await saveReceipt(db, pending);
  return { db, deps, pending };
}

test('flusso completo OMR: estrazione + tasso del giorno -> done', async () => {
  const { db, deps, pending } = await setup();
  const r = await processOne(deps, pending);
  expect(r).toMatchObject({ status: 'done', amountEur: 30.87, rate: 2.4698, rateSource: 'currency-api', merchant: 'Lulu', error: null });
  expect(deps.getRate).toHaveBeenCalledWith('OMR', '2024-12-16', deps.fetchFn, '2026-12-03');
  expect(await getReceipt(db, 'r1')).toMatchObject({ status: 'done', amountEur: 30.87 });
  expect(r.updatedAt > pending.updatedAt).toBe(true);
  expect(deps.onChange).toHaveBeenCalled();
});

test('offline durante l\'estrazione -> resta pending senza consumare tentativi', async () => {
  const { deps, pending } = await setup({ extract: jest.fn(async () => { throw new NetworkError(); }) });
  const r = await processOne(deps, pending);
  expect(r).toMatchObject({ status: 'pending', attempts: 0 });
});

test('offline sul tasso -> waiting_rate, poi con rete -> done (tasso dalla cache al secondo giro)', async () => {
  const getRate = jest.fn().mockRejectedValueOnce(new NetworkError()).mockResolvedValue(RATE);
  const { deps, pending } = await setup({ getRate });
  const r1 = await processOne(deps, pending);
  expect(r1.status).toBe('waiting_rate');
  const r2 = await processOne(deps, r1);
  expect(r2).toMatchObject({ status: 'done', amountEur: 30.87 });
  expect(deps.extract).toHaveBeenCalledTimes(1);
  await recomputeEur(deps, r2);
  expect(getRate).toHaveBeenCalledTimes(2); // terzo calcolo servito dalla cache
});

test('3 errori di rete sul tasso -> tasso di riserva', async () => {
  const { deps, pending } = await setup({ getRate: jest.fn(async () => { throw new NetworkError(); }) });
  let r = await processOne(deps, pending);
  r = await processOne(deps, r);
  r = await processOne(deps, r);
  expect(r).toMatchObject({ status: 'done', rate: 2.39, rateSource: 'riserva', amountEur: 29.88 });
});

test('valuta sconosciuta -> done con errore, non resta in coda', async () => {
  const { deps, pending } = await setup({
    extract: jest.fn(async () => ({ ...LULU, currency: 'XYZ' })),
    getRate: jest.fn(async () => null),
  });
  const r = await processOne(deps, pending);
  expect(r).toMatchObject({ status: 'done', amountEur: null, error: 'Tasso non disponibile per XYZ' });
});

test('foto illeggibile (importo null) -> done senza EUR e senza chiamare i tassi', async () => {
  const { deps, pending } = await setup({ extract: jest.fn(async () => ({ ...LULU, amount: null })) });
  const r = await processOne(deps, pending);
  expect(r).toMatchObject({ status: 'done', amountEur: null, error: null });
  expect(deps.getRate).not.toHaveBeenCalled();
});

test('chiave non valida -> errore senza retry', async () => {
  const { deps, pending } = await setup({ extract: jest.fn(async () => { throw new AuthError(); }) });
  expect(await processOne(deps, pending)).toMatchObject({ status: 'error', error: 'Chiave OpenAI non valida' });
});

test('altri errori: 3 tentativi poi error', async () => {
  const { deps, pending } = await setup({ extract: jest.fn(async () => { throw new Error('Risposta del modello non valida'); }) });
  let r = await processOne(deps, pending);
  expect(r).toMatchObject({ status: 'pending', attempts: 1 });
  r = await processOne(deps, r);
  r = await processOne(deps, r);
  expect(r).toMatchObject({ status: 'error', attempts: 3, error: 'Risposta del modello non valida' });
});

test('EUR: nessuna conversione via rete necessaria oltre getRate identità', async () => {
  const { deps, pending } = await setup({
    extract: jest.fn(async () => ({ ...LULU, currency: 'EUR', amount: 40 })),
    getRate: jest.fn(async () => ({ rate: 1, rateDate: '2024-12-16', source: 'identità' as const, approximate: false })),
  });
  expect(await processOne(deps, pending)).toMatchObject({ status: 'done', amountEur: 40 });
});

test('recoverInterrupted: analyzing -> pending', async () => {
  const { db, deps } = await setup();
  await saveReceipt(db, makeReceipt({ id: 'r2', status: 'analyzing' }));
  await recoverInterrupted(deps);
  expect((await getReceipt(db, 'r2'))?.status).toBe('pending');
});

test('possibile duplicato segnalato', async () => {
  const { db, deps, pending } = await setup();
  await saveReceipt(db, makeReceipt({ id: 'old', status: 'done', merchant: 'LULU' }));
  expect((await processOne(deps, pending)).possibleDuplicateOf).toBe('old');
});

test('recomputeEur dopo modifica valuta/importo', async () => {
  const { deps } = await setup();
  const edited = makeReceipt({ id: 'r1', amount: 100, currency: 'OMR', amountEur: 1 });
  expect(await recomputeEur(deps, edited)).toMatchObject({ status: 'done', amountEur: 246.98 });
});

test('runQueue elabora tutti i pending e non si sovrappone', async () => {
  const { db, deps } = await setup();
  await saveReceipt(db, makeReceipt({ id: 'r2', status: 'pending', hash: 'h2', merchant: '' }));
  await Promise.all([runQueue(deps), runQueue(deps)]);
  expect((await getReceipt(db, 'r1'))?.status).toBe('done');
  expect((await getReceipt(db, 'r2'))?.status).toBe('done');
  expect(deps.extract).toHaveBeenCalledTimes(2);
});

test('runQueue senza chiave non fa nulla', async () => {
  const { db, deps } = await setup({ getApiKey: async () => null });
  await runQueue(deps);
  expect((await getReceipt(db, 'r1'))?.status).toBe('pending');
  expect(deps.extract).not.toHaveBeenCalled();
});
