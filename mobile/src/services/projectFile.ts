/** Esportazione/importazione dei file di progetto `.scontrini` (zip: project.json + foto/). */
import JSZip from 'jszip';
import { getProject, listReceipts, saveProject, saveReceipt } from '../db/repo';
import type { Db } from '../db/db';
import { mergeProjectFile, normalizeIncomingReceipt, type MergeSummary, type ProjectFile } from '../logic/merge';
import type { Receipt } from '../logic/types';

export interface FileIO {
  readBase64(path: string): Promise<string>;
  writeBase64(path: string, b64: string): Promise<void>;
  exists(path: string): Promise<boolean>;
  photoPath(file: string): string;
}

/** Solo il nome del file, senza cartelle né "..": impedisce di scrivere fuori da foto/. */
export function safeFileName(file: string): string {
  const base = String(file ?? '').split(/[\\/]/).pop() ?? '';
  const cleaned = base.replace(/\.\.+/g, '.').replace(/[^\w.\-]/g, '_');
  return cleaned && cleaned !== '.' ? cleaned : 'foto.jpg';
}

export function exportFileName(projectName: string): string {
  const name = projectName.trim().replace(/[\\/:*?"<>|]/g, '_');
  return `${name || 'Progetto'}.scontrini`;
}

export async function exportProject(db: Db, io: FileIO, projectId: string): Promise<string> {
  const project = await getProject(db, projectId);
  if (!project) throw new Error('Progetto non trovato');
  const receipts = await listReceipts(db, projectId, true);
  const zip = new JSZip();
  const data: ProjectFile = { formatVersion: 1, project, receipts };
  zip.file('project.json', JSON.stringify(data, null, 2));
  for (const r of receipts) {
    if (r.deleted) continue;
    const path = io.photoPath(r.file);
    if (await io.exists(path)) zip.file(`foto/${r.file}`, await io.readBase64(path), { base64: true });
  }
  return zip.generateAsync({ type: 'base64', compression: 'STORE' });
}

export async function importProject(
  db: Db,
  io: FileIO,
  zipBase64: string,
): Promise<MergeSummary & { projectId: string }> {
  let zip: JSZip;
  let incoming: ProjectFile;
  try {
    zip = await JSZip.loadAsync(zipBase64, { base64: true });
    const json = zip.file('project.json');
    if (!json) throw new Error('missing');
    incoming = JSON.parse(await json.async('string'));
    if (!incoming?.project?.id || !Array.isArray(incoming.receipts)) throw new Error('missing');
  } catch {
    throw new Error('File non valido');
  }

  // Normalizza i nomi delle foto prima di unire (il file può arrivare da chiunque)
  const originalNames = new Map<string, string>();
  incoming = {
    ...incoming,
    receipts: (incoming.receipts ?? [])
      .map((raw) => normalizeIncomingReceipt(raw, incoming.project.id))
      .filter((r): r is Receipt => r !== null)
      .map((r) => {
        originalNames.set(r.id, r.file);
        return { ...r, file: safeFileName(r.file) };
      }),
  };

  const localProject = await getProject(db, incoming.project?.id);
  const localReceipts = localProject ? await listReceipts(db, localProject.id, true) : [];
  const result = mergeProjectFile(localProject, localReceipts, incoming);

  // Prima le foto (fuori dal database), poi tutte le righe in un'unica transazione
  for (const r of result.upserts) {
    if (r.deleted) continue;
    const dest = io.photoPath(r.file);
    const entry = zip.file(`foto/${originalNames.get(r.id)}`) ?? zip.file(`foto/${r.file}`);
    if (entry && !(await io.exists(dest))) {
      await io.writeBase64(dest, await entry.async('base64'));
    }
  }
  await db.exec('BEGIN');
  try {
    await saveProject(db, result.project);
    for (const r of result.upserts) await saveReceipt(db, r);
    await db.exec('COMMIT');
  } catch (e) {
    await db.exec('ROLLBACK');
    throw e;
  }
  return { projectId: result.project.id, ...result.summary };
}
