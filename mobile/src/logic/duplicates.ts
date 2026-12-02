import type { Receipt } from './types';

const norm = (s: string) => s.trim().toLowerCase();

/** Stesso giorno, stesso importo (±0,005) e stesso esercente: probabile doppione. */
export function findPossibleDuplicate(r: Receipt, others: Receipt[]): Receipt | null {
  if (r.date === null || r.amount === null || !norm(r.merchant)) return null;
  return (
    others.find(
      (o) =>
        o.id !== r.id &&
        !o.deleted &&
        o.date === r.date &&
        o.amount !== null &&
        Math.abs(o.amount - (r.amount as number)) <= 0.005 &&
        norm(o.merchant) === norm(r.merchant),
    ) ?? null
  );
}
