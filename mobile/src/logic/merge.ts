import { normalizeTags } from './tags';
/** Unione di un file di progetto (.scontrini) con l'archivio locale. */
import { normalizeCurrency, parseAmount } from './currency';
import { CATEGORIES, type Category, type Project, type Receipt, type ReceiptStatus } from './types';

export interface ProjectFile {
  formatVersion: 1;
  project: Project;
  receipts: Receipt[];
}

export interface MergeSummary {
  nuovi: number;
  aggiornati: number;
  eliminati: number;
  invariati: number;
}

export interface MergeResult {
  project: Project;
  upserts: Receipt[];
  summary: MergeSummary;
}

/** Regola: per ogni scontrino vince la versione con `updatedAt` più recente (anche le cancellazioni). */
export function mergeProjectFile(
  localProject: Project | null,
  localReceipts: Receipt[],
  incoming: ProjectFile,
): MergeResult {
  if (!incoming || incoming.formatVersion !== 1 || !incoming.project) {
    throw new Error('Formato file non supportato');
  }

  const chosen =
    localProject && localProject.updatedAt >= incoming.project.updatedAt
      ? localProject
      : { ...incoming.project, id: localProject?.id ?? incoming.project.id };
  // La cancellazione di un progetto vale solo sul dispositivo: importarlo lo rende di nuovo visibile
  const project = { ...chosen, deleted: false };

  const byId = new Map(localReceipts.map((r) => [r.id, r]));
  const summary: MergeSummary = { nuovi: 0, aggiornati: 0, eliminati: 0, invariati: 0 };
  const upserts: Receipt[] = [];

  for (const remote of incoming.receipts ?? []) {
    const candidate = { ...remote, projectId: project.id };
    const local = byId.get(remote.id);
    if (!local) {
      // una cancellazione di uno scontrino mai visto non è una novità per l'utente
      if (remote.deleted) summary.invariati++;
      else summary.nuovi++;
      upserts.push(candidate);
    } else if (remote.updatedAt > local.updatedAt) {
      if (remote.deleted && !local.deleted) summary.eliminati++;
      else summary.aggiornati++;
      upserts.push(candidate);
    } else {
      summary.invariati++;
    }
  }
  return { project, upserts, summary };
}

const STATUSES: ReceiptStatus[] = ['pending', 'waiting_rate', 'done', 'error'];
const str = (v: unknown) => (typeof v === 'string' ? v : '');
const strOrNull = (v: unknown) => (typeof v === 'string' && v.trim() ? v : null);
const numOrNull = (v: unknown) => (typeof v === 'number' || typeof v === 'string' ? parseAmount(v as any) : null);

/**
 * Rende sicuro uno scontrino letto da un file ricevuto (versioni diverse, file modificati a mano).
 * Ritorna null se manca l'identificativo. "analyzing" torna "pending" (l'analisi era su un altro dispositivo).
 */
export function normalizeIncomingReceipt(raw: any, projectId: string): Receipt | null {
  if (!raw || typeof raw !== 'object' || typeof raw.id !== 'string' || !raw.id) return null;
  const status: ReceiptStatus = STATUSES.includes(raw.status) ? raw.status : 'pending';
  const updatedAt = str(raw.updatedAt);
  return {
    id: raw.id,
    projectId,
    date: typeof raw.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(raw.date) ? raw.date : null,
    amount: numOrNull(raw.amount),
    currency: normalizeCurrency(strOrNull(raw.currency)),
    amountEur: numOrNull(raw.amountEur),
    rate: numOrNull(raw.rate),
    rateDate: strOrNull(raw.rateDate),
    rateSource: strOrNull(raw.rateSource),
    merchant: str(raw.merchant),
    place: str(raw.place),
    category: (CATEGORIES as readonly string[]).includes(raw.category) ? (raw.category as Category) : 'Altro',
    subcategory: str(raw.subcategory),
    file: str(raw.file) || 'foto.jpg',
    hash: str(raw.hash),
    status,
    error: strOrNull(raw.error),
    attempts: typeof raw.attempts === 'number' && raw.attempts >= 0 ? Math.floor(raw.attempts) : 0,
    author: str(raw.author),
    possibleDuplicateOf: strOrNull(raw.possibleDuplicateOf),
    tags: normalizeTags(raw.tags),
    createdAt: str(raw.createdAt) || updatedAt,
    updatedAt,
    deleted: raw.deleted === true,
  };
}
