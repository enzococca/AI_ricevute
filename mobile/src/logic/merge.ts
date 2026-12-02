/** Unione di un file di progetto (.scontrini) con l'archivio locale. */
import type { Project, Receipt } from './types';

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

  const project =
    localProject && localProject.updatedAt >= incoming.project.updatedAt
      ? localProject
      : { ...incoming.project, id: localProject?.id ?? incoming.project.id };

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
