/** Tag degli scontrini: più tag per scontrino, per raggrupparli dentro un progetto. */
import { roundEur } from './currency';
import type { Receipt } from './types';

export const MAX_TAG_LENGTH = 30;

const key = (t: string) => t.toLocaleLowerCase('it');

/** Spazi tolti e compressi, massimo 30 caratteri, doppioni senza distinzione di maiuscole (resta la prima grafia). */
export function normalizeTags(input: unknown): string[] {
  if (!Array.isArray(input)) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of input) {
    if (typeof raw !== 'string') continue;
    const t = raw.trim().replace(/\s+/g, ' ').slice(0, MAX_TAG_LENGTH).trim();
    if (!t || seen.has(key(t))) continue;
    seen.add(key(t));
    out.push(t);
  }
  return out;
}

/** Tutti i tag usati negli scontrini non eliminati, in ordine alfabetico. */
export function projectTags(receipts: Receipt[]): string[] {
  return normalizeTags(receipts.filter((r) => !r.deleted).flatMap((r) => r.tags)).sort((a, b) =>
    a.localeCompare(b, 'it', { sensitivity: 'base' }),
  );
}

export type TagFilter = { kind: 'all' } | { kind: 'none' } | { kind: 'tag'; tag: string };

/** Filtro da usare davvero: un tag sparito, o "Senza tag" quando il progetto non ha più tag, torna a "Tutti". */
export function effectiveFilter(f: TagFilter, tags: string[]): TagFilter {
  if (f.kind === 'tag' && !tags.some((t) => key(t) === key(f.tag))) return { kind: 'all' };
  if (f.kind === 'none' && tags.length === 0) return { kind: 'all' };
  return f;
}

const hasTag = (r: Receipt, tag: string) => r.tags.some((t) => key(t) === key(tag));

export function filterByTag(receipts: Receipt[], f: TagFilter): Receipt[] {
  if (f.kind === 'all') return receipts;
  if (f.kind === 'none') return receipts.filter((r) => r.tags.length === 0);
  return receipts.filter((r) => hasTag(r, f.tag));
}

export function tagSummary(receipts: Receipt[]): { tag: string; count: number; totalEur: number; missing: number }[] {
  const active = receipts.filter((r) => !r.deleted);
  return projectTags(active).map((tag) => {
    let count = 0;
    let total = 0;
    let missing = 0;
    for (const r of active) {
      if (!hasTag(r, tag)) continue;
      count++;
      if (r.amountEur === null) missing++;
      else total += r.amountEur;
    }
    return { tag, count, totalEur: roundEur(total), missing };
  });
}

/** Rinomina `from` in `to` (unendo se `to` c'è già); `to` vuoto elimina il tag. */
export function renameTagIn(tags: string[], from: string, to: string): string[] {
  const target = to.trim();
  return normalizeTags(tags.flatMap((t) => (key(t) === key(from.trim()) ? (target ? [target] : []) : [t])));
}
