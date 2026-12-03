import { randomUUID } from 'crypto';
import { migrate } from '../../db/schema';
import { getReceipt, saveReceipt } from '../../db/repo';
import { testDb } from '../../db/testDb';
import { AuthError, type Extraction } from '../../logic/extract';
import { resolveLlm } from '../../logic/llm';
import { NetworkError, type RateResult } from '../../logic/rates';
import { makeReceipt } from '../../testing/fixtures';
import { processOne, recomputeEur, recoverInterrupted, runQueue, saveUserEdit, type QueueDeps } from '../queue';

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
    getLlm: async () => resolveLlm({ provider: 'openai' }, 'sk-test'),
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

test('servizio non disponibile (es. quota Gemini) -> pending con il motivo visibile, poi riuscita -> motivo cancellato', async () => {
  const extract = jest.fn()
    .mockRejectedValueOnce(new NetworkError('Quota di Google Gemini esaurita: riprovo più tardi'))
    .mockResolvedValue(LULU);
  const { deps, pending } = await setup({ extract });
  const r1 = await processOne(deps, pending);
  expect(r1).toMatchObject({ status: 'pending', attempts: 0, error: 'Quota di Google Gemini esaurita: riprovo più tardi' });
  const r2 = await processOne(deps, r1);
  expect(r2).toMatchObject({ status: 'done', error: null });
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
  expect(await processOne(deps, pending)).toMatchObject({ status: 'error', error: 'Chiave non valida' });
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
  const { db, deps } = await setup({ getLlm: async () => null });
  await runQueue(deps);
  expect((await getReceipt(db, 'r1'))?.status).toBe('pending');
  expect(deps.extract).not.toHaveBeenCalled();
});

test('runQueue senza chiave completa comunque gli scontrini in attesa del tasso', async () => {
  const { db, deps } = await setup({ getLlm: async () => null });
  await saveReceipt(db, makeReceipt({ id: 'w1', status: 'waiting_rate', hash: 'hw', amount: 10, currency: 'OMR', date: '2024-12-16', attempts: 1 }));
  await runQueue(deps);
  expect((await getReceipt(db, 'w1'))).toMatchObject({ status: 'done', amountEur: 24.7 });
  expect((await getReceipt(db, 'r1'))?.status).toBe('pending');
  expect(deps.extract).not.toHaveBeenCalled();
});

test('in attesa del tasso: il motivo dell\'errore resta visibile', async () => {
  const { deps, pending } = await setup({ getRate: jest.fn(async () => { throw new NetworkError('Tasso non raggiungibile: timeout'); }) });
  const r = await processOne(deps, pending);
  expect(r).toMatchObject({ status: 'waiting_rate', error: 'Tasso non raggiungibile: timeout' });
});

describe('modifiche dell\'utente durante l\'analisi', () => {
  test('eliminato durante l\'analisi: resta eliminato', async () => {
    const { db, pending } = await setup();
    let deps!: QueueDeps;
    ({ deps } = await setup({
      extract: jest.fn(async () => {
        const cur = (await getReceipt(db, 'r1'))!;
        await saveReceipt(db, { ...cur, deleted: true, updatedAt: '2099-01-01T00:00:00.000Z' });
        return LULU;
      }),
    }));
    deps = { ...deps, db };
    await processOne(deps, pending);
    expect((await getReceipt(db, 'r1'))?.deleted).toBe(true);
  });

  test('modificato a mano durante l\'analisi: vincono i dati dell\'utente', async () => {
    const { db, deps: base, pending } = await setup();
    const deps: QueueDeps = {
      ...base,
      extract: jest.fn(async () => {
        const cur = (await getReceipt(db, 'r1'))!;
        await saveReceipt(db, { ...cur, merchant: 'Scritto a mano', updatedAt: '2099-01-01T00:00:00.000Z' });
        return LULU;
      }),
    };
    await processOne(deps, pending);
    expect((await getReceipt(db, 'r1'))?.merchant).toBe('Scritto a mano');
  });

  test('snapshot vecchio della coda non sovrascrive una modifica successiva', async () => {
    const { db, deps, pending } = await setup();
    await saveReceipt(db, { ...pending, deleted: true, updatedAt: '2099-01-01T00:00:00.000Z' });
    await processOne(deps, pending);
    expect((await getReceipt(db, 'r1'))?.deleted).toBe(true);
    expect(deps.extract).not.toHaveBeenCalled();
  });
});

describe('saveUserEdit', () => {
  test('cambio valuta/importo: salva e ricalcola l\'EUR', async () => {
    const { db, deps } = await setup();
    const done = await processOne(deps, (await getReceipt(db, 'r1'))!);
    const r = await saveUserEdit(deps, done, { ...done, amount: 100, updatedAt: '2026-12-03T11:00:00.000Z' });
    expect(r).toMatchObject({ amount: 100, amountEur: 246.98, status: 'done' });
    expect((await getReceipt(db, 'r1'))?.amountEur).toBe(246.98);
  });

  test('modifica testuale: salva senza ricalcolo', async () => {
    const { db, deps } = await setup();
    const done = await processOne(deps, (await getReceipt(db, 'r1'))!);
    (deps.getRate as jest.Mock).mockClear();
    await saveUserEdit(deps, done, { ...done, place: 'Seeb', updatedAt: '2026-12-03T11:00:00.000Z' });
    expect((await getReceipt(db, 'r1'))?.place).toBe('Seeb');
    expect(deps.getRate).not.toHaveBeenCalled();
  });

  test('modifica di uno scontrino in attesa: vincono i dati inseriti e non resta bloccato', async () => {
    const { db, deps, pending } = await setup();
    const r = await saveUserEdit(deps, pending, { ...pending, amount: 40, currency: 'EUR', merchant: 'Bar', updatedAt: '2026-12-03T11:00:00.000Z' });
    expect(r).toMatchObject({ status: 'done', amount: 40, merchant: 'Bar' });
    expect((await getReceipt(db, 'r1'))?.status).toBe('done');
  });
});

test('cambiare solo i tag di uno scontrino in coda non ne ferma l\'analisi', async () => {
  const { db, deps, pending } = await setup();
  const saved = await saveUserEdit(deps, pending, { ...pending, tags: ['Hotel'], updatedAt: '2026-12-03T11:00:00.000Z' });
  expect(saved).toMatchObject({ status: 'pending', tags: ['Hotel'] });
  expect(deps.getRate).not.toHaveBeenCalled();
  const done = await processOne(deps, (await getReceipt(db, 'r1'))!);
  expect(done).toMatchObject({ status: 'done', merchant: 'Lulu', tags: ['Hotel'] });
});

test('solo tag su una copia vecchia: non sovrascrive l\'analisi arrivata nel frattempo', async () => {
  const { db, deps, pending } = await setup();
  const analyzed = await processOne(deps, pending);
  const saved = await saveUserEdit(deps, pending, { ...pending, tags: ['Hotel'], updatedAt: '2026-12-03T11:00:00.000Z' });
  expect(saved).toMatchObject({ status: 'done', merchant: 'Lulu', amountEur: analyzed.amountEur, tags: ['Hotel'] });
  expect(await getReceipt(db, 'r1')).toMatchObject({ merchant: 'Lulu', tags: ['Hotel'] });
});

test('solo tag mentre è in analisi: torna in coda per essere rianalizzato', async () => {
  const { db, deps, pending } = await setup();
  const analyzing = { ...pending, status: 'analyzing' as const, updatedAt: '2026-12-03T10:30:00.000Z' };
  await saveReceipt(db, analyzing);
  const saved = await saveUserEdit(deps, analyzing, { ...analyzing, tags: ['Hotel'], updatedAt: '2026-12-03T11:00:00.000Z' });
  expect(saved).toMatchObject({ status: 'pending', tags: ['Hotel'] });
});

test('modifica di un campo da un modulo aperto prima della fine dell\'analisi: l\'analisi arrivata resta', async () => {
  const { db, deps, pending } = await setup();
  await processOne(deps, pending);
  const saved = await saveUserEdit(deps, pending, { ...pending, merchant: 'Bar X', updatedAt: '2026-12-03T11:00:00.000Z' });
  expect(saved).toMatchObject({ status: 'done', merchant: 'Bar X', amount: 12.5, amountEur: 30.87, place: 'Muscat' });
  expect(await getReceipt(db, 'r1')).toMatchObject({ merchant: 'Bar X', amountEur: 30.87 });
});

/** Db che, alla prima lettura dello scontrino, fa arrivare una scrittura concorrente (es. la coda). */
function racingDb(base: QueueDeps['db'], concurrent: () => Promise<void>): QueueDeps['db'] {
  let fired = false;
  return {
    ...base,
    all: async (sql: string, params?: any[]) => {
      const rows = await base.all(sql, params);
      if (!fired && /SELECT \* FROM receipts WHERE id = \?/.test(sql)) {
        fired = true;
        await concurrent();
      }
      return rows as any;
    },
  };
}

test('solo tag con una scrittura concorrente tra lettura e salvataggio: non si perde né l\'una né l\'altra', async () => {
  const { db, deps, pending } = await setup();
  const raced = racingDb(db, async () => {
    await saveReceipt(db, { ...pending, status: 'done', merchant: 'Lulu', amount: 12.5, updatedAt: '2026-12-03T10:59:00.000Z' });
  });
  const saved = await saveUserEdit({ ...deps, db: raced }, pending, { ...pending, tags: ['Hotel'], updatedAt: '2026-12-03T11:00:00.000Z' });
  expect(saved).toMatchObject({ merchant: 'Lulu', amount: 12.5, tags: ['Hotel'] });
  expect(await getReceipt(db, 'r1')).toMatchObject({ merchant: 'Lulu', amount: 12.5, tags: ['Hotel'] });
});
