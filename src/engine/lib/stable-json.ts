/**
 * JSON with object keys sorted (deep) and undefined members dropped. Cache keys are built from this, never from plain
 * JSON.stringify: two param objects that are deep-equal but were built in a different key order (a loaded project file, a plugin,
 * an object spread) must give the same key, otherwise the cache silently misses.
 */
/** A typed array (or DataView) as its length plus a 64-bit hash of its bytes: a mesh holds hundreds of thousands of numbers and printing them all took seconds. */
function bytesSig(v: ArrayBufferView): string {
  const b = new Uint8Array(v.buffer, v.byteOffset, v.byteLength);
  let h1 = 0xdeadbeef;
  let h2 = 0x41c6ce57;
  for (let i = 0; i < b.length; i++) {
    h1 = Math.imul(h1 ^ b[i], 2654435761);
    h2 = Math.imul(h2 ^ b[i], 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return `<${v.constructor.name}:${b.length}:${(h2 >>> 0).toString(36)}${(h1 >>> 0).toString(36)}>`;
}

export function stableStringify(v: unknown): string {
  if (v === null || typeof v !== 'object') return JSON.stringify(v) ?? 'null';
  if (ArrayBuffer.isView(v)) return bytesSig(v);
  const j = (v as { toJSON?: () => unknown }).toJSON;
  if (typeof j === 'function') return stableStringify(j.call(v));
  if (Array.isArray(v)) return '[' + v.map((x) => stableStringify(x)).join(',') + ']';
  const o = v as Record<string, unknown>;
  let out = '';
  for (const k of Object.keys(o).sort()) {
    const x = o[k];
    if (x === undefined || typeof x === 'function') continue;
    out += (out ? ',' : '') + JSON.stringify(k) + ':' + stableStringify(x);
  }
  return '{' + out + '}';
}
