/**
 * Reader for the NeDO checkpoint `2026-12-05.pt` (Apache-2.0, https://github.com/zhojyu/nedo, commit 7fdfb8c0).
 *
 * A PyTorch `.pt` is a zip. This one holds 24 tensors as STORED (uncompressed) little-endian float32 blobs `archive/data/0` ..
 * `archive/data/23`. The pickle (`archive/data.pkl`) is NEVER read or executed: the tensor order and shapes are the fixed table below,
 * and every entry's byte length is checked against it, so any other file is refused. (The real file is also pinned by sha256 in
 * src/io/model-catalogue.ts.)
 *
 * Output: one Float32Array of 113,574 numbers. Every matrix is transposed from PyTorch's `[out][in]` to `[in][out]`; vectors keep
 * their order. Tensors follow each other in checkpoint order (`PACKED_LAYOUT`).
 */
import { unzipSync } from 'fflate';

/** name, checkpoint shape ([out, in] for a matrix, [n] for a vector). Order = `archive/data/<index>`. */
const TENSORS: readonly (readonly [string, readonly number[]])[] = [
  ['input_encoder.0.weight', [96, 9]],
  ['input_encoder.0.bias', [96]],
  ['input_encoder.2.weight', [96, 96]],
  ['input_encoder.2.bias', [96]],
  ['blocks.0.norm1.weight', [96]],
  ['blocks.0.norm1.bias', [96]],
  ['blocks.0.projection.weight', [96, 96]],
  ['blocks.0.projection.bias', [96]],
  ['blocks.0.norm2.weight', [96]],
  ['blocks.0.norm2.bias', [96]],
  ['blocks.0.mlp.0.weight', [384, 96]],
  ['blocks.0.mlp.0.bias', [384]],
  ['blocks.0.mlp.2.weight', [96, 384]],
  ['blocks.0.mlp.2.bias', [96]],
  ['output_norm.weight', [96]],
  ['output_norm.bias', [96]],
  ['direction_head.0.weight', [96, 96]],
  ['direction_head.0.bias', [96]],
  ['direction_head.2.weight', [3, 96]],
  ['direction_head.2.bias', [3]],
  ['scale_head.0.weight', [96, 96]],
  ['scale_head.0.bias', [96]],
  ['scale_head.2.weight', [3, 96]],
  ['scale_head.2.bias', [3]],
];

export interface PackedTensor {
  name: string;
  /** Start in the packed array, in numbers (not bytes). */
  offset: number;
  /** A matrix: `rows` = inputs, `cols` = outputs, stored `[in][out]` (element (i, o) at `offset + i * cols + o`). A vector: rows = 1, cols = n. */
  rows: number;
  cols: number;
}

function buildLayout(): { layout: PackedTensor[]; total: number } {
  const layout: PackedTensor[] = [];
  let at = 0;
  for (const [name, shape] of TENSORS) {
    const t: PackedTensor = shape.length === 2 ? { name, offset: at, rows: shape[1], cols: shape[0] } : { name, offset: at, rows: 1, cols: shape[0] };
    layout.push(t);
    at += t.rows * t.cols;
  }
  return { layout, total: at };
}

const built = buildLayout();
export const PACKED_LAYOUT: readonly PackedTensor[] = built.layout;
export const PACKED_LENGTH = built.total;

export function packedTensor(name: string): PackedTensor {
  const t = PACKED_LAYOUT.find((p) => p.name === name);
  if (!t) throw new Error(`No NeDO tensor called ${name}`);
  return t;
}

const NOT_VALID = 'This is not the NeDO cloth checkpoint';

/** Read and pack a checkpoint. Throws a readable Error for anything that is not exactly the expected file layout. */
export function readNedoCheckpoint(bytes: Uint8Array): Float32Array {
  const want = new Map<string, number>();
  TENSORS.forEach(([, shape], i) => want.set(`archive/data/${i}`, shape.reduce((a, b) => a * b, 1) * 4));
  let files: Record<string, Uint8Array>;
  try {
    files = unzipSync(bytes, {
      filter: (f) => {
        if (!want.has(f.name)) return false;
        if (f.compression !== 0) throw new Error(`${NOT_VALID} (${f.name} is compressed)`);
        if (f.originalSize !== want.get(f.name)) throw new Error(`${NOT_VALID} (${f.name} has ${f.originalSize} bytes, expected ${want.get(f.name)})`);
        return true;
      },
    });
  } catch (e) {
    if (e instanceof Error && e.message.startsWith(NOT_VALID)) throw e;
    throw new Error(`${NOT_VALID} (the file is damaged or not a zip)`);
  }
  const out = new Float32Array(PACKED_LENGTH);
  TENSORS.forEach(([name], i) => {
    const blob = files[`archive/data/${i}`];
    if (!blob || blob.length !== want.get(`archive/data/${i}`)) throw new Error(`${NOT_VALID} (${name} is missing or the wrong size)`);
    const src = new DataView(blob.buffer, blob.byteOffset, blob.byteLength);
    const t = PACKED_LAYOUT[i];
    const [rows, cols] = TENSORS[i][1].length === 2 ? [TENSORS[i][1][0], TENSORS[i][1][1]] : [1, TENSORS[i][1][0]];
    // checkpoint element (o, k) of a [out=rows][in=cols] matrix sits at o * cols + k; packed [in][out] puts it at k * rows + o.
    for (let o = 0; o < rows; o++) {
      for (let k = 0; k < cols; k++) {
        const v = src.getFloat32((o * cols + k) * 4, true);
        if (!Number.isFinite(v)) throw new Error(`${NOT_VALID} (${name} holds a value that is not a number)`);
        out[t.offset + (TENSORS[i][1].length === 2 ? k * rows + o : k)] = v;
      }
    }
  });
  return out;
}
