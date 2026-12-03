import { activeSorted, description, totalEur } from './excel';
import { currencyDecimals, formatDateIt, formatNumberIt } from './format';
import { tagSummary } from './tags';
import type { Project, Receipt } from './types';

const esc = (s: unknown) =>
  String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');

export function buildReportHtml(project: Project, receipts: Receipt[], generatedAt: string): string {
  const rows = activeSorted(receipts);
  const { total, missing } = totalEur(rows);
  const byCat = new Map<string, number>();
  for (const r of rows) {
    if (r.amountEur !== null) byCat.set(r.category, (byCat.get(r.category) ?? 0) + r.amountEur);
  }
  const gen = new Date(generatedAt);
  const genText = `${formatDateIt(generatedAt.slice(0, 10))} ${String(gen.getHours()).padStart(2, '0')}:${String(gen.getMinutes()).padStart(2, '0')}`;

  const body = rows
    .map(
      (r) => `<tr>
  <td>${esc(formatDateIt(r.date))}</td>
  <td class="n">${r.amount === null ? '' : esc(formatNumberIt(r.amount, currencyDecimals(r.currency)))}</td>
  <td>${esc(r.currency)}</td>
  <td class="n">${r.amountEur === null ? '' : esc(formatNumberIt(r.amountEur, 2))}</td>
  <td dir="auto">${esc(description(r))}</td>
  <td>${esc(r.category)}</td>
  <td dir="auto">${esc(r.subcategory)}</td>
  <td dir="auto">${esc(r.tags.join(', '))}</td>
  <td class="f">${esc(r.file)}</td>
</tr>`,
    )
    .join('\n');

  const cats = [...byCat.entries()]
    .sort((a, b) => b[1] - a[1])
    .map(([c, v]) => `<tr><td>${esc(c)}</td><td class="n">${esc(formatNumberIt(v, 2))} EUR</td></tr>`)
    .join('\n');

  const byTag = tagSummary(rows);
  const tagSection = byTag.length
    ? `<h2>Spese per tag</h2>
<table class="cat"><tbody>
${byTag.map((t) => `<tr><td dir="auto">${esc(t.tag)} (${t.count}${t.missing ? `, ${t.missing} senza importo` : ''})</td><td class="n">${esc(formatNumberIt(t.totalEur, 2))} EUR</td></tr>`).join('\n')}
</tbody></table>
<p>Uno scontrino con più tag è contato in ognuno.</p>`
    : '';

  return `<!DOCTYPE html>
<html lang="it"><head><meta charset="utf-8">
<style>
  @page { size: A4 landscape; margin: 12mm; }
  body { font-family: -apple-system, Roboto, "Noto Sans", "Noto Sans Arabic", sans-serif; font-size: 9pt; color: #111; }
  h1 { text-align: center; font-size: 16pt; margin: 0 0 4px; }
  .meta { text-align: right; font-size: 9pt; color: #555; margin-bottom: 8px; }
  table { width: 100%; border-collapse: collapse; }
  th, td { border: 1px solid #999; padding: 3px 4px; vertical-align: top; }
  th { background: #e6e6e6; }
  td.n { text-align: right; white-space: nowrap; }
  td.f { word-break: break-all; font-size: 8pt; }
  h2 { font-size: 12pt; margin: 16px 0 6px; page-break-after: avoid; }
  .cat { width: auto; min-width: 40%; }
</style></head><body>
<h1>Report Scontrini – ${esc(project.name)}</h1>
<div class="meta">Generato il: ${esc(genText)}</div>
<table>
<thead><tr><th>Data</th><th>Importo</th><th>Valuta</th><th>EUR</th><th>Descrizione</th><th>Categoria</th><th>Sottocategoria</th><th>Tag</th><th>File</th></tr></thead>
<tbody>
${body}
</tbody></table>
<h2>Riepilogo</h2>
<p>Totale spese: ${esc(formatNumberIt(total, 2))} EUR<br>Numero scontrini: ${rows.length}${missing ? `<br>Scontrini senza importo: ${missing}` : ''}</p>
<h2>Spese per categoria</h2>
<table class="cat"><tbody>
${cats}
</tbody></table>
${tagSection}
</body></html>`;
}
