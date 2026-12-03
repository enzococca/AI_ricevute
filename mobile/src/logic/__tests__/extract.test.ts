import { AuthError, buildRequestBody, extractReceipt, parseExtraction } from '../extract';
import { resolveLlm, type LlmConfig } from '../llm';
import { NetworkError } from '../rates';

const openai = (key = 'sk-test'): LlmConfig => resolveLlm({ provider: 'openai' }, key)!;
const gemini = resolveLlm({ provider: 'gemini' }, 'AIza-test')!;
const ollama = resolveLlm({ provider: 'ollama', url: '192.168.1.20' }, null)!;

const LULU =
  '{"data":"2024-12-16","importo":12.5,"valuta":"RO","esercente":"Lulu","luogo":"Muscat","categoria":"Shopping","sottocategoria":"Supermercato"}';

test('corpo richiesta: gpt-4o, json_schema strict, immagine jpeg, categorie ammesse', () => {
  const b: any = buildRequestBody('QUJD');
  expect(b.model).toBe('gpt-4o');
  expect(b.response_format.type).toBe('json_schema');
  expect(b.response_format.json_schema.strict).toBe(true);
  expect(JSON.stringify(b)).toContain('data:image/jpeg;base64,QUJD');
  expect(b.response_format.json_schema.schema.properties.categoria.enum).toEqual([
    'Cibo e Ristorazione', 'Trasporti', 'Shopping', 'Servizi', 'Altro',
  ]);
  expect(b.response_format.json_schema.schema.required).toEqual([
    'data', 'importo', 'valuta', 'esercente', 'luogo', 'categoria', 'sottocategoria',
  ]);
});

test('parse con code fence e alias valuta', () => {
  expect(parseExtraction('```json\n' + LULU + '\n```')).toEqual({
    date: '2024-12-16', amount: 12.5, currency: 'OMR', merchant: 'Lulu', place: 'Muscat',
    category: 'Shopping', subcategory: 'Supermercato',
  });
});

test('foto illeggibile: campi null non rompono', () => {
  expect(
    parseExtraction('{"data":null,"importo":null,"valuta":null,"esercente":"","luogo":"","categoria":"Altro","sottocategoria":""}'),
  ).toEqual({ date: null, amount: null, currency: null, merchant: '', place: '', category: 'Altro', subcategory: '' });
});

test('categoria sconosciuta -> Altro; data non ISO -> null; importo stringa con virgola', () => {
  const r = parseExtraction('{"data":"16/12/24","importo":"12,500","valuta":"OMR","esercente":"X","luogo":"Y","categoria":"Musei","sottocategoria":""}');
  expect(r.category).toBe('Altro');
  expect(r.date).toBeNull();
  expect(r.amount).toBe(12.5);
});

test('risposta non JSON -> errore chiaro', () => {
  expect(() => parseExtraction('Non riesco a leggere lo scontrino')).toThrow('Risposta del modello non valida');
});

function httpFetch(status: number, body: unknown) {
  const calls: { url: string; init: any }[] = [];
  const fn = async (url: string, init: any) => {
    calls.push({ url, init });
    return { ok: status >= 200 && status < 300, status, json: async () => body };
  };
  return { fn, calls };
}

test('extractReceipt: chiamata autenticata a chat/completions e parsing', async () => {
  const { fn, calls } = httpFetch(200, { choices: [{ message: { content: LULU } }] });
  const r = await extractReceipt(openai('sk-test'), 'QUJD', fn);
  expect(calls[0].url).toBe('https://api.openai.com/v1/chat/completions');
  expect(calls[0].init.headers.Authorization).toBe('Bearer sk-test');
  expect(r.currency).toBe('OMR');
});

test('401 -> AuthError', async () => {
  await expect(extractReceipt(openai('sk-bad'), 'QUJD', httpFetch(401, {}).fn)).rejects.toBeInstanceOf(AuthError);
});

test.each([429, 503])('%d -> NetworkError (si riprova)', async (status) => {
  await expect(extractReceipt(openai(), 'QUJD', httpFetch(status, {}).fn)).rejects.toBeInstanceOf(NetworkError);
});

test('429 per quota esaurita (Gemini) -> NetworkError che lo dice', async () => {
  const body = [{ error: { code: 429, message: 'You exceeded your current quota, please check your plan and billing details.', status: 'RESOURCE_EXHAUSTED' } }];
  const p = extractReceipt(gemini, 'QUJD', httpFetch(429, body).fn);
  await expect(p).rejects.toBeInstanceOf(NetworkError);
  await expect(p).rejects.toThrow('Quota di Google Gemini esaurita: riprovo più tardi');
});

test('nessuna risposta dal servizio entro il limite -> NetworkError, non resta in analisi', async () => {
  jest.useFakeTimers();
  try {
    const fn = (_url: string, init: any) => new Promise<any>((_, reject) => {
      init.signal?.addEventListener('abort', () => reject(new Error('Aborted')));
    });
    const p = extractReceipt(gemini, 'QUJD', fn);
    const check = expect(p).rejects.toThrow('Google Gemini non ha risposto');
    jest.advanceTimersByTime(120_000);
    await check;
  } finally {
    jest.useRealTimers();
  }
});

test('fetch che fallisce -> NetworkError', async () => {
  const fn = async () => { throw new TypeError('Network request failed'); };
  await expect(extractReceipt(openai(), 'QUJD', fn)).rejects.toBeInstanceOf(NetworkError);
});

test('400 con messaggio OpenAI -> errore con il messaggio', async () => {
  const { fn } = httpFetch(400, { error: { message: 'Invalid image' } });
  await expect(extractReceipt(openai(), 'QUJD', fn)).rejects.toThrow('Invalid image');
});

test('Gemini: endpoint Google, chiave Bearer, json_schema e spazio per il ragionamento', async () => {
  const { fn, calls } = httpFetch(200, { choices: [{ message: { content: LULU } }] });
  await extractReceipt(gemini, 'QUJD', fn);
  expect(calls[0].url).toBe('https://generativelanguage.googleapis.com/v1beta/openai/chat/completions');
  expect(calls[0].init.headers.Authorization).toBe('Bearer AIza-test');
  const body = JSON.parse(calls[0].init.body);
  expect(body.model).toBe('gemini-flash-lite-latest');
  expect(body.response_format.type).toBe('json_schema');
  expect(body.max_tokens).toBeGreaterThanOrEqual(4096);
});

test('Ollama: niente chiave né json_schema, il prompt chiede il JSON con le chiavi', async () => {
  const { fn, calls } = httpFetch(200, { choices: [{ message: { content: 'Ecco i dati: ' + LULU + ' Spero aiuti.' } }] });
  const r = await extractReceipt(ollama, 'QUJD', fn);
  expect(calls[0].url).toBe('http://192.168.1.20:11434/v1/chat/completions');
  expect(calls[0].init.headers.Authorization).toBeUndefined();
  const body = JSON.parse(calls[0].init.body);
  expect(body.response_format).toBeUndefined();
  expect(body.model).toBe('qwen2.5vl');
  expect(JSON.stringify(body)).toContain('sottocategoria');
  expect(r.merchant).toBe('Lulu');
});

test('403 o 400 "API key not valid" (Gemini) -> AuthError', async () => {
  await expect(extractReceipt(gemini, 'QUJD', httpFetch(403, {}).fn)).rejects.toBeInstanceOf(AuthError);
  const bad = httpFetch(400, [{ error: { code: 400, message: 'API key not valid. Please pass a valid API key.' } }]);
  await expect(extractReceipt(gemini, 'QUJD', bad.fn)).rejects.toBeInstanceOf(AuthError);
});

test('gli errori citano il fornitore scelto', async () => {
  await expect(extractReceipt(gemini, 'QUJD', httpFetch(503, {}).fn)).rejects.toThrow('Google Gemini');
});
