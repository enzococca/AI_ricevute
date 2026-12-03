/** Estrazione dei dati di uno scontrino con un modello vision (una sola chiamata). */
import { normalizeCurrency, parseAmount } from './currency';
import { PROVIDERS, type LlmConfig } from './llm';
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

/** Chiave rifiutata dal servizio: inutile ritentare. */
export class AuthError extends Error {
  constructor(message = 'Chiave non valida') {
    super(message);
    this.name = 'AuthError';
  }
}

const PROMPT = `Sei un assistente che legge scontrini e ricevute fotografati.
Estrai:
- data: data dello scontrino in formato AAAA-MM-GG (null se non leggibile)
- importo: il TOTALE effettivamente pagato, come numero (null se non leggibile)
- valuta: codice ISO 4217 a 3 lettere, dedotto anche da simboli (€, $, £), dicitura (RO = OMR) o paese (null se impossibile)
- esercente: nome del negozio/locale
- luogo: città o indirizzo
- categoria: una tra Cibo e Ristorazione, Trasporti, Shopping, Servizi, Altro
- sottocategoria: descrizione breve più specifica (es. Supermercato, Taxi, Caffetteria)
Usa stringhe vuote per esercente/luogo/sottocategoria se non presenti.
Rispondi SOLO con un oggetto JSON con queste chiavi: data, importo, valuta, esercente, luogo, categoria, sottocategoria.`;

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

const OPENAI_DEFAULT = { model: PROVIDERS.openai.model, structured: true, provider: 'openai' };

export function buildRequestBody(
  imageBase64: string,
  cfg: Pick<LlmConfig, 'model' | 'structured' | 'provider'> = OPENAI_DEFAULT as any,
): object {
  return {
    model: cfg.model,
    // I modelli che "ragionano" (Gemini) consumano token prima della risposta.
    max_tokens: cfg.provider === 'openai' ? 500 : 4096,
    temperature: 0,
    ...(cfg.structured
      ? { response_format: { type: 'json_schema', json_schema: { name: 'scontrino', strict: true, schema: SCHEMA } } }
      : {}),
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
    // modelli senza output strutturato: JSON in mezzo al testo
    const start = cleaned.indexOf('{');
    const end = cleaned.lastIndexOf('}');
    try {
      o = start >= 0 && end > start ? JSON.parse(cleaned.slice(start, end + 1)) : null;
    } catch {
      o = null;
    }
    if (!o) throw new Error('Risposta del modello non valida');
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

/** Oltre questo tempo la richiesta si considera fallita e viene ritentata. */
export const REQUEST_TIMEOUT_MS = 90_000;

type HttpFetch = (url: string, init: any) => Promise<{ ok: boolean; status: number; json(): Promise<any> }>;

function errorMessage(body: any): string | undefined {
  const err = Array.isArray(body) ? body[0]?.error : body?.error;
  return typeof err?.message === 'string' ? err.message : undefined;
}

export async function extractReceipt(cfg: LlmConfig, imageBase64: string, fetchFn: HttpFetch): Promise<Extraction> {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (cfg.apiKey) headers.Authorization = `Bearer ${cfg.apiKey}`;
  // Senza risposta entro il limite la richiesta viene annullata: lo scontrino non resta "in analisi".
  const controller = typeof AbortController === 'function' ? new AbortController() : null;
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    controller?.abort();
  }, REQUEST_TIMEOUT_MS);
  let res;
  let body: any = null;
  try {
    try {
      res = await fetchFn(cfg.url, {
        method: 'POST',
        headers,
        body: JSON.stringify(buildRequestBody(imageBase64, cfg)),
        signal: controller?.signal,
      });
    } catch {
      throw new NetworkError(timedOut ? `${cfg.label} non ha risposto: riprovo più tardi` : `${cfg.label} non raggiungibile`);
    }

    if (res.status === 401 || res.status === 403) throw new AuthError(`Chiave ${cfg.label} non valida`);

    try {
      body = await res.json();
    } catch {
      // corpo non JSON
    }
  } finally {
    clearTimeout(timer);
  }

  if (res.status === 429 || res.status >= 500) {
    const msg = errorMessage(body) ?? '';
    if (/quota|exhausted/i.test(msg)) throw new NetworkError(`Quota di ${cfg.label} esaurita: riprovo più tardi`);
    throw new NetworkError(`Servizio ${cfg.label} non disponibile (${res.status}): riprovo più tardi`);
  }
  if (!res.ok) {
    const msg = errorMessage(body);
    if (msg && /api key/i.test(msg) && res.status === 400) throw new AuthError(`Chiave ${cfg.label} non valida`);
    throw new Error(msg ?? `Errore ${cfg.label} (${res.status})`);
  }
  const content = body?.choices?.[0]?.message?.content;
  if (typeof content !== 'string') throw new Error('Risposta del modello non valida');
  return parseExtraction(content);
}
