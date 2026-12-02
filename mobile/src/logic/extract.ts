/** Estrazione dei dati di uno scontrino con GPT-4o vision (una sola chiamata). */
import { normalizeCurrency, parseAmount } from './currency';
import { NetworkError } from './rates';
import { CATEGORIES, type Category } from './types';

export interface Extraction {
  date: string | null;
  amount: number | null;
  currency: string | null;
  merchant: string;
  place: string;
  category: Category;
  subcategory: string;
}

/** Chiave OpenAI rifiutata: inutile ritentare. */
export class AuthError extends Error {
  constructor(message = 'Chiave OpenAI non valida') {
    super(message);
    this.name = 'AuthError';
  }
}

export const OPENAI_URL = 'https://api.openai.com/v1/chat/completions';

const PROMPT = `Sei un assistente che legge scontrini e ricevute fotografati.
Estrai:
- data: data dello scontrino in formato AAAA-MM-GG (null se non leggibile)
- importo: il TOTALE effettivamente pagato, come numero (null se non leggibile)
- valuta: codice ISO 4217 a 3 lettere, dedotto anche da simboli (€, $, £), dicitura (RO = OMR) o paese (null se impossibile)
- esercente: nome del negozio/locale
- luogo: città o indirizzo
- categoria: una tra Cibo e Ristorazione, Trasporti, Shopping, Servizi, Altro
- sottocategoria: descrizione breve più specifica (es. Supermercato, Taxi, Caffetteria)
Usa stringhe vuote per esercente/luogo/sottocategoria se non presenti.`;

const SCHEMA = {
  type: 'object',
  additionalProperties: false,
  properties: {
    data: { type: ['string', 'null'] },
    importo: { type: ['number', 'null'] },
    valuta: { type: ['string', 'null'] },
    esercente: { type: 'string' },
    luogo: { type: 'string' },
    categoria: { type: 'string', enum: [...CATEGORIES] },
    sottocategoria: { type: 'string' },
  },
  required: ['data', 'importo', 'valuta', 'esercente', 'luogo', 'categoria', 'sottocategoria'],
};

export function buildRequestBody(imageBase64: string): object {
  return {
    model: 'gpt-4o',
    max_tokens: 500,
    temperature: 0,
    response_format: {
      type: 'json_schema',
      json_schema: { name: 'scontrino', strict: true, schema: SCHEMA },
    },
    messages: [
      {
        role: 'user',
        content: [
          { type: 'text', text: PROMPT },
          { type: 'image_url', image_url: { url: `data:image/jpeg;base64,${imageBase64}` } },
        ],
      },
    ],
  };
}

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

function str(v: unknown): string {
  return typeof v === 'string' ? v.trim() : '';
}

export function parseExtraction(content: string): Extraction {
  const cleaned = content.trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '');
  let o: any;
  try {
    o = JSON.parse(cleaned);
  } catch {
    throw new Error('Risposta del modello non valida');
  }
  if (!o || typeof o !== 'object') throw new Error('Risposta del modello non valida');

  const date = typeof o.data === 'string' && ISO_DATE.test(o.data.trim()) ? o.data.trim() : null;
  const category = (CATEGORIES as readonly string[]).includes(o.categoria) ? (o.categoria as Category) : 'Altro';
  return {
    date,
    amount: parseAmount(o.importo),
    currency: normalizeCurrency(o.valuta),
    merchant: str(o.esercente),
    place: str(o.luogo),
    category,
    subcategory: str(o.sottocategoria),
  };
}

type HttpFetch = (url: string, init: any) => Promise<{ ok: boolean; status: number; json(): Promise<any> }>;

export async function extractReceipt(apiKey: string, imageBase64: string, fetchFn: HttpFetch): Promise<Extraction> {
  let res;
  try {
    res = await fetchFn(OPENAI_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${apiKey}` },
      body: JSON.stringify(buildRequestBody(imageBase64)),
    });
  } catch {
    throw new NetworkError();
  }

  if (res.status === 401) throw new AuthError();
  if (res.status === 429 || res.status >= 500) throw new NetworkError(`Servizio OpenAI non disponibile (${res.status})`);

  let body: any = null;
  try {
    body = await res.json();
  } catch {
    // corpo non JSON
  }
  if (!res.ok) {
    throw new Error(body?.error?.message ?? `Errore OpenAI (${res.status})`);
  }
  const content = body?.choices?.[0]?.message?.content;
  if (typeof content !== 'string') throw new Error('Risposta del modello non valida');
  return parseExtraction(content);
}
