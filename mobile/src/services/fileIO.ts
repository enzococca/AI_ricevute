import { Directory, File, Paths } from 'expo-file-system';
import type { FileIO } from './projectFile';

export function photosDir(): Directory {
  const dir = new Directory(Paths.document, 'foto');
  if (!dir.exists) dir.create({ intermediates: true });
  return dir;
}

export function photoFile(file: string): File {
  return new File(photosDir(), file);
}

export const deviceFileIO: FileIO = {
  readBase64: (path) => new File(path).base64(),
  writeBase64: async (path, b64) => {
    const f = new File(path);
    if (!f.exists) f.create({ intermediates: true });
    await f.write(b64, { encoding: 'base64' });
  },
  exists: async (path) => new File(path).exists,
  photoPath: (file) => photoFile(file).uri,
};

/** Scrive un file temporaneo in cache (per la condivisione) e ne restituisce l'URI. */
export async function writeCacheFile(name: string, content: string, encoding: 'base64' | 'utf8'): Promise<string> {
  const f = new File(Paths.cache, name);
  if (f.exists) f.delete();
  f.create();
  await f.write(content, { encoding });
  return f.uri;
}
