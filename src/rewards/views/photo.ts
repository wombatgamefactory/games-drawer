// Borrowing pictures from the photos service, and telling whether they can really be shown.
import type { LoadedPhoto, PhotosService } from '../../contracts/services';
import { PHOTO_ID } from '../../photos/format';
import { WORDS } from '../engine/words';
import type { RewardsApp } from '../service';

/**
 * What to say in place of a picture that can't be shown. A family photo on a device that hasn't had the
 * code, after bringing back a copy, say, is not "on its way": the player has something to do.
 */
export const missingText = (app: Pick<RewardsApp, 'photos'>, id: string): string =>
  app.photos.source === 'starter' && PHOTO_ID.test(id) ? WORDS.needsCode : WORDS.unavailable;

export function probe(src: string): Promise<boolean> {
  return new Promise((resolve) => {
    const image = new Image();
    image.onload = () => resolve(image.naturalWidth > 0);
    image.onerror = () => resolve(false);
    image.src = src;
  });
}

/** The picture, or null if it can't be shown just now. Call `release` on it when it has gone. */
export async function borrow(photos: PhotosService, id: string): Promise<LoadedPhoto | null> {
  let photo: LoadedPhoto | null = null;
  try {
    photo = await photos.load(id);
    if (photo && !(await Promise.race([probe(photo.src), new Promise<false>((resolve) => window.setTimeout(() => resolve(false), 8000))]))) {
      photo.release();
      photo = null;
    }
  } catch {
    photo = null;
  }
  return photo;
}
