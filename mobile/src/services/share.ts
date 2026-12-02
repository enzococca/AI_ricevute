import * as Print from 'expo-print';
import * as Sharing from 'expo-sharing';
import { File } from 'expo-file-system';
import type { Db } from '../db/db';
import { getProject, listReceipts } from '../db/repo';
import { buildWorkbookBase64 } from '../logic/excel';
import { buildReportHtml } from '../logic/pdfHtml';
import { deviceFileIO, writeCacheFile } from './fileIO';
import { exportFileName, exportProject } from './projectFile';

async function projectAndReceipts(db: Db, projectId: string) {
  const project = await getProject(db, projectId);
  if (!project) throw new Error('Progetto non trovato');
  return { project, receipts: await listReceipts(db, projectId) };
}

const baseName = (name: string) => exportFileName(name).replace(/\.scontrini$/, '');

export async function shareExcel(db: Db, projectId: string): Promise<void> {
  const { project, receipts } = await projectAndReceipts(db, projectId);
  const uri = await writeCacheFile(`${baseName(project.name)} - pagamenti.xlsx`, buildWorkbookBase64(receipts), 'base64');
  await Sharing.shareAsync(uri, {
    mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    UTI: 'org.openxmlformats.spreadsheetml.sheet',
    dialogTitle: 'Esporta Excel',
  });
}

export async function sharePdf(db: Db, projectId: string): Promise<void> {
  const { project, receipts } = await projectAndReceipts(db, projectId);
  const html = buildReportHtml(project, receipts, new Date().toISOString());
  const { uri } = await Print.printToFileAsync({ html, width: 842, height: 595 });
  const dest = new File(uri).parentDirectory;
  const named = new File(dest, `Report ${baseName(project.name)}.pdf`);
  if (named.exists) named.delete();
  await new File(uri).copy(named);
  await Sharing.shareAsync(named.uri, { mimeType: 'application/pdf', UTI: 'com.adobe.pdf', dialogTitle: 'Esporta PDF' });
}

export async function shareProjectFile(db: Db, projectId: string): Promise<void> {
  const project = await getProject(db, projectId);
  if (!project) throw new Error('Progetto non trovato');
  const zip = await exportProject(db, deviceFileIO, projectId);
  const uri = await writeCacheFile(exportFileName(project.name), zip, 'base64');
  await Sharing.shareAsync(uri, {
    mimeType: 'application/zip',
    UTI: 'com.enzococca.scontrini.project',
    dialogTitle: 'Condividi progetto',
  });
}
