/**
 * Saving and restoring what a Neural cloth stepper carries from one frame to the next, so a long "Cache simulation" job that was cut short
 * (the card was lost, the app was closed) goes on from its last save and gives the same frames as a run that was never stopped.
 * Format: 4 bytes header length, the header as JSON (`arrays` lists the byte length of each array), then the arrays one after another.
 */
type Typed = Float32Array | Float64Array;

export function packSnapshot(header: Record<string, unknown>, arrays: Typed[]): Uint8Array {
  const head = new TextEncoder().encode(JSON.stringify({ ...header, arrays: arrays.map((a) => a.byteLength) }));
  const out = new Uint8Array(4 + head.length + arrays.reduce((s, a) => s + a.byteLength, 0));
  new DataView(out.buffer).setUint32(0, head.length, true);
  out.set(head, 4);
  let at = 4 + head.length;
  for (const a of arrays) {
    out.set(new Uint8Array(a.buffer, a.byteOffset, a.byteLength), at);
    at += a.byteLength;
  }
  return out;
}

export function unpackSnapshot(data: Uint8Array): { header: Record<string, unknown>; bytes: Uint8Array[] } {
  const n = new DataView(data.buffer, data.byteOffset, data.byteLength).getUint32(0, true);
  const header = JSON.parse(new TextDecoder().decode(data.subarray(4, 4 + n))) as Record<string, unknown> & { arrays: number[] };
  const bytes: Uint8Array[] = [];
  let at = 4 + n;
  for (const len of header.arrays) {
    bytes.push(data.slice(at, at + len)); // a copy: aligned for a typed view
    at += len;
  }
  return { header, bytes };
}

export const f32 = (b: Uint8Array): Float32Array<ArrayBuffer> => new Float32Array(b.buffer as ArrayBuffer, b.byteOffset, b.byteLength / 4);
export const f64 = (b: Uint8Array): Float64Array<ArrayBuffer> => new Float64Array(b.buffer as ArrayBuffer, b.byteOffset, b.byteLength / 8);
