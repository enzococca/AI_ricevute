import * as Crypto from 'expo-crypto';
import { File } from 'expo-file-system';
import * as ImageManipulator from 'expo-image-manipulator';
import * as ImagePicker from 'expo-image-picker';
import type { Db } from '../db/db';
import { hashExists, saveReceipt } from '../db/repo';
import type { Receipt } from '../logic/types';
import { photoFile } from './fileIO';
import { getAuthor } from './keys';

const MAX_SIDE = 2000;

async function pick(source: 'camera' | 'library'): Promise<ImagePicker.ImagePickerAsset[]> {
  const options: ImagePicker.ImagePickerOptions = {
    mediaTypes: ['images'],
    quality: 1,
    exif: false,
    // HEIC dell'iPhone → JPEG compatibile
    preferredAssetRepresentationMode: ImagePicker.UIImagePickerPreferredAssetRepresentationMode.Compatible,
  };
  if (source === 'camera') {
    const perm = await ImagePicker.requestCameraPermissionsAsync();
    if (!perm.granted) throw new Error('Permesso fotocamera negato: abilitalo nelle Impostazioni del telefono.');
    const res = await ImagePicker.launchCameraAsync(options);
    return res.canceled ? [] : res.assets;
  }
  const res = await ImagePicker.launchImageLibraryAsync({ ...options, allowsMultipleSelection: true, selectionLimit: 20 });
  return res.canceled ? [] : res.assets;
}

export async function addPhotos(
  db: Db,
  projectId: string,
  source: 'camera' | 'library',
): Promise<{ added: number; duplicates: number }> {
  const assets = await pick(source);
  const author = await getAuthor();
  let added = 0;
  let duplicates = 0;
  for (const asset of assets) {
    const hash = await new File(asset.uri).digest('SHA-256');
    if (await hashExists(db, projectId, hash)) {
      duplicates++;
      continue;
    }
    const longest = Math.max(asset.width || 0, asset.height || 0);
    const resize =
      longest > MAX_SIDE
        ? [{ resize: asset.width >= asset.height ? { width: MAX_SIDE } : { height: MAX_SIDE } }]
        : [];
    const out = await ImageManipulator.manipulateAsync(asset.uri, resize, {
      compress: 0.8,
      format: ImageManipulator.SaveFormat.JPEG,
    });
    const id = Crypto.randomUUID();
    const fileName = `${id}.jpg`;
    await new File(out.uri).copy(photoFile(fileName));
    const now = new Date().toISOString();
    const r: Receipt = {
      id, projectId,
      date: null, amount: null, currency: null, amountEur: null, rate: null, rateDate: null, rateSource: null,
      merchant: '', place: '', category: 'Altro', subcategory: '',
      file: fileName, hash, status: 'pending', error: null, attempts: 0,
      author, possibleDuplicateOf: null, tags: [], createdAt: now, updatedAt: now, deleted: false,
    };
    await saveReceipt(db, r);
    added++;
  }
  return { added, duplicates };
}
