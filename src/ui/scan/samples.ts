/** Sample photos of printed sheets (public/samples/scan, made by scripts/screenshots/scan-samples.mjs): a tumbling torus, 12 frames. */
export const SCAN_SAMPLES = ['samples/scan/sheet-1.jpg'];

/** Fetch the bundled sample photos from the app's own folder (next to the page), as files "Choose photos…" could have picked. */
export async function loadScanSamples(base: string = document.baseURI, get: typeof fetch = fetch): Promise<File[]> {
  return Promise.all(
    SCAN_SAMPLES.map(async (path) => {
      const res = await get(new URL(path, base).href);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const blob = await res.blob();
      // a host that answers a missing file with its start page must not reach the scanner
      if (!blob.type.startsWith('image/')) throw new Error('not a picture');
      return new File([blob], path.slice(path.lastIndexOf('/') + 1), { type: blob.type });
    }),
  );
}
