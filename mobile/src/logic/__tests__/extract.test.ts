import { AuthError, buildRequestBody, extractReceipt, parseExtraction } from '../extract';
import { NetworkError } from '../rates';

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
  const r = await extractReceipt('sk-test', 'QUJD', fn);
  expect(calls[0].url).toBe('https://api.openai.com/v1/chat/completions');
  expect(calls[0].init.headers.Authorization).toBe('Bearer sk-test');
  expect(r.currency).toBe('OMR');
});

test('401 -> AuthError', async () => {
  await expect(extractReceipt('sk-bad', 'QUJD', httpFetch(401, {}).fn)).rejects.toBeInstanceOf(AuthError);
});

test.each([429, 503])('%d -> NetworkError (si riprova)', async (status) => {
  await expect(extractReceipt('sk', 'QUJD', httpFetch(status, {}).fn)).rejects.toBeInstanceOf(NetworkError);
});

test('fetch che fallisce -> NetworkError', async () => {
  const fn = async () => { throw new TypeError('Network request failed'); };
  await expect(extractReceipt('sk', 'QUJD', fn)).rejects.toBeInstanceOf(NetworkError);
});

test('400 con messaggio OpenAI -> errore con il messaggio', async () => {
  const { fn } = httpFetch(400, { error: { message: 'Invalid image' } });
  await expect(extractReceipt('sk', 'QUJD', fn)).rejects.toThrow('Invalid image');
});
