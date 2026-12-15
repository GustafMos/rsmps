// Node only. Reads the pinned NeDO checkpoint (a PyTorch .pt zip of stored float32 blobs) and writes the packed weights
// (113,574 little-endian float32, matrices transposed to [in][out]) to a .bin. The pickle inside is never read or run.
// Usage: node scripts/nedo/pt-to-bin.mjs <2026-12-05.pt> <out.bin>
import { readFileSync, writeFileSync } from 'node:fs';
import { unzipSync } from 'fflate';

const [, , input, output] = process.argv;
if (!input || !output) {
  console.error('Usage: node scripts/nedo/pt-to-bin.mjs <2026-12-05.pt> <out.bin>');
  process.exit(2);
}
// Same table as src/engine/lib/cloth/neural/pt.ts: [out, in] for a matrix, [n] for a vector, in checkpoint order.
const SHAPES = [[96, 9], [96], [96, 96], [96], [96], [96], [96, 96], [96], [96], [96], [384, 96], [384], [96, 384], [96], [96], [96], [96, 96], [96], [3, 96], [3], [96, 96], [96], [3, 96], [3]];
const want = new Map(SHAPES.map((s, i) => [`archive/data/${i}`, s.reduce((a, b) => a * b, 1) * 4]));
const files = unzipSync(new Uint8Array(readFileSync(input)), {
  filter: (f) => {
    if (!want.has(f.name)) return false;
    if (f.compression !== 0 || f.originalSize !== want.get(f.name)) throw new Error(`${f.name}: not the expected stored entry`);
    return true;
  },
});
const total = SHAPES.reduce((a, s) => a + s.reduce((x, y) => x * y, 1), 0);
const out = new Float32Array(total);
let at = 0;
SHAPES.forEach((s, i) => {
  const blob = files[`archive/data/${i}`];
  if (!blob) throw new Error(`archive/data/${i} is missing`);
  const dv = new DataView(blob.buffer, blob.byteOffset, blob.byteLength);
  if (s.length === 1) for (let k = 0; k < s[0]; k++) out[at++] = dv.getFloat32(k * 4, true);
  else {
    const [rows, cols] = s;
    for (let k = 0; k < cols; k++) for (let o = 0; o < rows; o++) out[at++] = dv.getFloat32((o * cols + k) * 4, true);
  }
});
writeFileSync(output, new Uint8Array(out.buffer));
console.log(`wrote ${total} numbers to ${output}`);
