/**
 * Decide se un URL ricevuto dal sistema è un file di progetto da importare.
 * iOS passa file:// (cartella Inbox), Android spesso content:// senza estensione.
 */
export function importRouteFor(path: string): string | null {
  const lower = path.toLowerCase();
  const isProjectFile = lower.startsWith('file://') && lower.split('?')[0].endsWith('.scontrini');
  const isAndroidShare = lower.startsWith('content://');
  return isProjectFile || isAndroidShare ? `/import?uri=${encodeURIComponent(path)}` : null;
}
