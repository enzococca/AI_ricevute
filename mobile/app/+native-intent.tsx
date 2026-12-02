import { importRouteFor } from '../src/logic/links';

/** Instrada i file .scontrini aperti da Mail/WhatsApp/File verso l'importazione. */
export function redirectSystemPath({ path }: { path: string; initial: boolean }): string {
  return importRouteFor(path) ?? path;
}
