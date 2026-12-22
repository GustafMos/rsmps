import { detectMarkers } from '../../engine/lib/marker-detect';
import { wallMatch } from '../../engine/lib/wall-code';
import { photoToGrey, screensFromPhoto, type Detection, type PhotoResult, type WallScreen } from '../../engine/lib/wall-layout';

/** Decode a photo file to pixels (the photo stays in memory only until the codes are read; it is never stored in the project). */
async function decode(file: Blob): Promise<ImageData> {
  const bmp = await createImageBitmap(file);
  try {
    // large camera photos are scaled while decoding: the detector wants about 1600 px on the long side
    const k = Math.min(1, 2400 / Math.max(bmp.width, bmp.height));
    const w = Math.max(1, Math.round(bmp.width * k));
    const h = Math.max(1, Math.round(bmp.height * k));
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    const g = c.getContext('2d', { willReadFrequently: true });
    if (!g) throw new Error('This browser cannot read pictures.');
    g.drawImage(bmp, 0, 0, w, h);
    return g.getImageData(0, 0, w, h);
  } finally {
    bmp.close();
  }
}

/** The wall codes in a photo (corners in the photo's pixels). */
export async function readWallPhoto(file: Blob): Promise<Detection[]> {
  const img = await decode(file);
  const { grey, width, height } = photoToGrey(img, 1600);
  return detectMarkers(grey, width, height, { match: wallMatch, allowMirror: false }).map((d) => ({ code: d.id, corners: d.corners }));
}

export async function calibrateFromPhoto(file: Blob, existing: readonly WallScreen[], aspect: number): Promise<PhotoResult> {
  return screensFromPhoto(await readWallPhoto(file), existing, { aspect });
}
