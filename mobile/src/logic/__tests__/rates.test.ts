import { getRateToEur, NetworkError, rateUrls, type FetchFn } from '../rates';

type Reply = { status: number; body?: unknown } | 'network-error';

/** fetch finto: risponde in base a una funzione dell'URL e registra le chiamate. */
function fakeFetch(route: (url: string) => Reply) {
  const calls: string[] = [];
  const fn: FetchFn = async (url) => {
    calls.push(url);
    const r = route(url);
    if (r === 'network-error') throw new TypeError('Network request failed');
    return { ok: r.status >= 200 && r.status < 300, status: r.status, json: async () => r.body };
  };
  return { fn, calls };
}

const TODAY = '2026-12-03';
const omr = (date: string, eur: number) => ({ status: 200, body: { date, omr: { eur, usd: 2.6 } } });

test('rateUrls: CDN e mirror con valuta minuscola', () => {
  expect(rateUrls('OMR', '2024-12-16')).toEqual([
    'https://cdn.jsdelivr.net/npm/@fawazahmed0/currency-api@2024-12-16/v1/currencies/omr.json',
    'https://2024-12-16.currency-api.pages.dev/v1/currencies/omr.json',
  ]);
});

test('EUR non chiama la rete', async () => {
  const { fn, calls } = fakeFetch(() => ({ status: 500 }));
  expect(await getRateToEur('EUR', '2025-01-10', fn, TODAY)).toEqual({
    rate: 1, rateDate: '2025-01-10', source: 'identità', approximate: false,
  });
  expect(calls).toHaveLength(0);
});

test('data storica: tasso di quel giorno dal CDN', async () => {
  const { fn, calls } = fakeFetch(() => omr('2024-12-16', 2.4698));
  const r = await getRateToEur('OMR', '2024-12-16', fn, TODAY);
  expect(calls[0]).toBe('https://cdn.jsdelivr.net/npm/@fawazahmed0/currency-api@2024-12-16/v1/currencies/omr.json');
  expect(r).toEqual({ rate: 2.4698, rateDate: '2024-12-16', source: 'currency-api', approximate: false });
});

test('CDN in errore -> mirror', async () => {
  const { fn, calls } = fakeFetch((u) => (u.includes('jsdelivr') ? { status: 503 } : omr('2024-12-16', 2.47)));
  const r = await getRateToEur('OMR', '2024-12-16', fn, TODAY);
  expect(calls[1]).toBe('https://2024-12-16.currency-api.pages.dev/v1/currencies/omr.json');
  expect(r).toMatchObject({ rate: 2.47, source: 'currency-api-mirror', approximate: false });
});

test('data precedente allo storico -> 2024-03-06, approssimato', async () => {
  const { fn, calls } = fakeFetch(() => omr('2024-03-06', 2.38));
  const r = await getRateToEur('OMR', '2023-05-01', fn, TODAY);
  expect(calls[0]).toContain('@2024-03-06/');
  expect(r).toMatchObject({ rate: 2.38, rateDate: '2024-03-06', approximate: true });
});

test.each([[null], ['2027-01-15'], ['16/12/24']])('data %p (assente, futura o non valida) -> latest, approssimato', async (date) => {
  const { fn, calls } = fakeFetch(() => omr('2026-12-02', 2.39));
  const r = await getRateToEur('OMR', date, fn, TODAY);
  expect(calls[0]).toContain('@latest/');
  expect(r).toMatchObject({ rate: 2.39, rateDate: '2026-12-02', approximate: true });
});

test('data non ancora pubblicata (404 su CDN e mirror) -> latest', async () => {
  const { fn, calls } = fakeFetch((u) => (u.includes('latest') ? omr('2026-12-02', 2.39) : { status: 404 }));
  const r = await getRateToEur('OMR', '2026-12-03', fn, TODAY);
  expect(calls).toHaveLength(3);
  expect(r).toMatchObject({ rate: 2.39, approximate: true });
});

test('valuta sconosciuta -> null', async () => {
  const { fn } = fakeFetch(() => ({ status: 404 }));
  expect(await getRateToEur('XYZ', '2024-12-16', fn, TODAY)).toBeNull();
});

test('valuta presente ma senza tasso EUR nel JSON -> null', async () => {
  const { fn } = fakeFetch(() => ({ status: 200, body: { date: '2024-12-16', xyz: { usd: 1 } } }));
  expect(await getRateToEur('XYZ', '2024-12-16', fn, TODAY)).toBeNull();
});

test('nessuna connessione -> NetworkError', async () => {
  const { fn } = fakeFetch(() => 'network-error');
  await expect(getRateToEur('OMR', '2024-12-16', fn, TODAY)).rejects.toBeInstanceOf(NetworkError);
});

test('NetworkError riporta il motivo (errore o codice HTTP) per poterlo mostrare', async () => {
  const fn: FetchFn = jest.fn()
    .mockRejectedValueOnce(new Error('timeout'))
    .mockResolvedValueOnce({ ok: false, status: 503, json: async () => ({}) });
  await expect(getRateToEur('OMR', '2024-12-16', fn, TODAY)).rejects.toThrow(/timeout.*503|503.*timeout/);
});
