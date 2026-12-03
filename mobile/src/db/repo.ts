import type { RateResult } from '../logic/rates';
import { normalizeTags, renameTagIn } from '../logic/tags';
import type { Category, Project, Receipt, ReceiptStatus } from '../logic/types';
import type { Db } from './db';

type Row = Record<string, any>;

const toProject = (r: Row): Project => ({
  id: r.id, name: r.name, createdAt: r.created_at, updatedAt: r.updated_at, deleted: !!r.deleted,
});

function parseTags(raw: unknown): string[] {
  try {
    return normalizeTags(typeof raw === 'string' ? JSON.parse(raw) : []);
  } catch {
    return [];
  }
}

const toReceipt = (r: Row): Receipt => ({
  id: r.id, projectId: r.project_id,
  date: r.date ?? null, amount: r.amount ?? null, currency: r.currency ?? null,
  amountEur: r.amount_eur ?? null, rate: r.rate ?? null, rateDate: r.rate_date ?? null, rateSource: r.rate_source ?? null,
  merchant: r.merchant, place: r.place, category: r.category as Category, subcategory: r.subcategory,
  file: r.file, hash: r.hash, status: r.status as ReceiptStatus, error: r.error ?? null, attempts: r.attempts,
  author: r.author, possibleDuplicateOf: r.possible_duplicate_of ?? null, tags: parseTags(r.tags),
  createdAt: r.created_at, updatedAt: r.updated_at, deleted: !!r.deleted,
});

export async function listProjects(db: Db): Promise<(Project & { totalEur: number; count: number })[]> {
  const rows = await db.all<Row>(`
    SELECT p.*,
      COALESCE((SELECT ROUND(SUM(amount_eur), 2) FROM receipts r WHERE r.project_id = p.id AND r.deleted = 0), 0) AS total_eur,
      (SELECT COUNT(*) FROM receipts r WHERE r.project_id = p.id AND r.deleted = 0) AS count
    FROM projects p WHERE p.deleted = 0 ORDER BY p.updated_at DESC`);
  return rows.map((r) => ({ ...toProject(r), totalEur: r.total_eur, count: r.count }));
}

export async function getProject(db: Db, id: string): Promise<Project | null> {
  const rows = await db.all<Row>('SELECT * FROM projects WHERE id = ?', [id]);
  return rows[0] ? toProject(rows[0]) : null;
}

export async function saveProject(db: Db, p: Project): Promise<void> {
  await db.run(
    `INSERT INTO projects (id, name, created_at, updated_at, deleted) VALUES (?, ?, ?, ?, ?)
     ON CONFLICT(id) DO UPDATE SET name = excluded.name, updated_at = excluded.updated_at, deleted = excluded.deleted`,
    [p.id, p.name, p.createdAt, p.updatedAt, p.deleted ? 1 : 0],
  );
}

export async function listReceipts(db: Db, projectId: string, includeDeleted = false): Promise<Receipt[]> {
  const rows = await db.all<Row>(
    `SELECT * FROM receipts WHERE project_id = ? ${includeDeleted ? '' : 'AND deleted = 0'}
     ORDER BY COALESCE(date, '9999') DESC, created_at DESC`,
    [projectId],
  );
  return rows.map(toReceipt);
}

export async function getReceipt(db: Db, id: string): Promise<Receipt | null> {
  const rows = await db.all<Row>('SELECT * FROM receipts WHERE id = ?', [id]);
  return rows[0] ? toReceipt(rows[0]) : null;
}

const RECEIPT_COLUMNS = [
  'id', 'project_id', 'date', 'amount', 'currency', 'amount_eur', 'rate', 'rate_date', 'rate_source',
  'merchant', 'place', 'category', 'subcategory', 'file', 'hash', 'status', 'error', 'attempts',
  'author', 'possible_duplicate_of', 'created_at', 'updated_at', 'deleted', 'tags',
];

export async function saveReceipt(db: Db, r: Receipt): Promise<void> {
  const values = [
    r.id, r.projectId, r.date, r.amount, r.currency, r.amountEur, r.rate, r.rateDate, r.rateSource,
    r.merchant, r.place, r.category, r.subcategory, r.file, r.hash, r.status, r.error, r.attempts,
    r.author, r.possibleDuplicateOf, r.createdAt, r.updatedAt, r.deleted ? 1 : 0, JSON.stringify(normalizeTags(r.tags)),
  ];
  const updates = RECEIPT_COLUMNS.slice(1).map((c) => `${c} = excluded.${c}`).join(', ');
  await db.run(
    `INSERT INTO receipts (${RECEIPT_COLUMNS.join(', ')}) VALUES (${RECEIPT_COLUMNS.map(() => '?').join(', ')})
     ON CONFLICT(id) DO UPDATE SET ${updates}`,
    values,
  );
}

/**
 * Scrive `r` solo se la riga ha ancora `expectedUpdatedAt` e non è eliminata
 * (concorrenza ottimistica tra coda e modifiche dell'utente). Ritorna true se ha scritto.
 */
/**
 * Scrittura condizionata: riesce solo se la riga ha ancora `expectedUpdatedAt`. La coda non tocca i tag
 * (`withTags` falso), le modifiche dell'utente sì.
 */
export async function saveReceiptIfUnchanged(db: Db, r: Receipt, expectedUpdatedAt: string, withTags = false): Promise<boolean> {
  const values = [
    r.date, r.amount, r.currency, r.amountEur, r.rate, r.rateDate, r.rateSource,
    r.merchant, r.place, r.category, r.subcategory, r.status, r.error, r.attempts,
    r.possibleDuplicateOf, r.updatedAt, ...(withTags ? [JSON.stringify(normalizeTags(r.tags))] : []),
  ];
  await db.run(
    `UPDATE receipts SET date = ?, amount = ?, currency = ?, amount_eur = ?, rate = ?, rate_date = ?, rate_source = ?,
       merchant = ?, place = ?, category = ?, subcategory = ?, status = ?, error = ?, attempts = ?,
       possible_duplicate_of = ?, updated_at = ?${withTags ? ', tags = ?' : ''}
     WHERE id = ? AND updated_at = ? AND deleted = 0`,
    [...values, r.id, expectedUpdatedAt],
  );
  const rows = await db.all<Row>('SELECT updated_at FROM receipts WHERE id = ?', [r.id]);
  return rows[0]?.updated_at === r.updatedAt;
}

export async function receiptsByStatus(db: Db, statuses: ReceiptStatus[]): Promise<Receipt[]> {
  if (statuses.length === 0) return [];
  const rows = await db.all<Row>(
    `SELECT * FROM receipts WHERE deleted = 0 AND status IN (${statuses.map(() => '?').join(', ')}) ORDER BY created_at`,
    statuses,
  );
  return rows.map(toReceipt);
}

export async function hashExists(db: Db, projectId: string, hash: string): Promise<boolean> {
  const rows = await db.all<Row>('SELECT 1 FROM receipts WHERE project_id = ? AND hash = ? AND deleted = 0 LIMIT 1', [
    projectId, hash,
  ]);
  return rows.length > 0;
}

export async function cachedRate(db: Db, currency: string, date: string): Promise<RateResult | null> {
  const rows = await db.all<Row>('SELECT * FROM rates WHERE currency = ? AND date = ?', [currency, date]);
  if (!rows[0]) return null;
  return { rate: rows[0].rate, rateDate: rows[0].rate_date, source: rows[0].source, approximate: !!rows[0].approximate };
}

export async function cacheRate(db: Db, currency: string, date: string, r: RateResult): Promise<void> {
  await db.run(
    `INSERT OR REPLACE INTO rates (currency, date, rate, rate_date, source, approximate) VALUES (?, ?, ?, ?, ?, ?)`,
    [currency, date, r.rate, r.rateDate, r.source, r.approximate ? 1 : 0],
  );
}

/**
 * Rinomina (o elimina, con `to` vuoto) un tag in tutti gli scontrini attivi del progetto. Ritorna quanti ne ha cambiati.
 * Ogni riga viene riletta subito prima di scriverla; uno scontrino in analisi torna in coda, perché il salvataggio
 * dell'analisi in corso verrà scartato come modifica concorrente. Chi chiama deve far ripartire la coda.
 */
export async function renameTagInProject(db: Db, projectId: string, from: string, to: string, now: string): Promise<number> {
  let changed = 0;
  for (const { id } of await listReceipts(db, projectId)) {
    // scrittura condizionata, ritentata se la coda o un altro salvataggio arriva in mezzo
    for (let i = 0; i < 5; i++) {
      const current = await getReceipt(db, id);
      if (!current || current.deleted) break;
      const tags = renameTagIn(current.tags, from, to);
      if (JSON.stringify(tags) === JSON.stringify(current.tags)) break;
      const next: Receipt = {
        ...current,
        tags,
        status: current.status === 'analyzing' ? 'pending' : current.status,
        updatedAt: now > current.updatedAt ? now : new Date(Date.parse(current.updatedAt) + 1).toISOString(),
      };
      if (await saveReceiptIfUnchanged(db, next, current.updatedAt, true)) {
        changed++;
        break;
      }
    }
  }
  return changed;
}
