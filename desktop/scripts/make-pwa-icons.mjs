// Generates the web-app / Android icons into public/icons/ from desktop/icon-source.png (same trim and margin approach as make-icons.mjs):
//   icon-192.png, icon-512.png   transparent, ~8 % margin (any purpose)
//   maskable-512.png             dark #0d0f14 square, logo inside the central 60 % (Android may crop to a circle or squircle)
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const outDir = join(root, 'public', 'icons');
mkdirSync(outDir, { recursive: true });
const source = join(root, 'desktop', 'icon-source.png');
const clear = { r: 0, g: 0, b: 0, alpha: 0 };

/** The art cropped to its visible bounding box (soft halo kept). */
async function trimmed(minAlpha = 6) {
  const { data, info } = await sharp(source).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const { width: w, height: h } = info;
  let x0 = w, y0 = h, x1 = -1, y1 = -1;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (data[(y * w + x) * 4 + 3] >= minAlpha) {
        if (x < x0) x0 = x;
        if (x > x1) x1 = x;
        if (y < y0) y0 = y;
        if (y > y1) y1 = y;
      }
    }
  }
  return sharp(data, { raw: { width: w, height: h, channels: 4 } }).extract({ left: x0, top: y0, width: x1 - x0 + 1, height: y1 - y0 + 1 }).png().toBuffer();
}

const art = await trimmed();
async function place(size, fraction) {
  const inner = Math.round(size * fraction);
  const fitted = await sharp(art).resize(inner, inner, { fit: 'contain', background: clear, kernel: 'lanczos3' }).png().toBuffer();
  const pad = size - inner;
  return sharp(fitted).extend({ top: Math.floor(pad / 2), bottom: Math.ceil(pad / 2), left: Math.floor(pad / 2), right: Math.ceil(pad / 2), background: clear }).png().toBuffer();
}

writeFileSync(join(outDir, 'icon-512.png'), await place(512, 0.84));
writeFileSync(join(outDir, 'icon-192.png'), await place(192, 0.84));
const logo = await place(512, 0.6);
writeFileSync(join(outDir, 'maskable-512.png'), await sharp({ create: { width: 512, height: 512, channels: 4, background: '#0d0f14' } }).composite([{ input: logo }]).png().toBuffer());
console.log(`icons written to ${outDir}`);
