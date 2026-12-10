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

/** Fingerprints of typed arrays that are never changed once made (the numbers inside output values). Only `stableStringify(v, true)` uses it. */
const immutableBytes = new WeakMap<ArrayBufferView, string>();
/** Count of typed arrays actually read byte by byte (tests watch it: a big value must be read once, not every frame). */
export const bytesHashed = { arrays: 0 };

/**
 * `immutable`: the typed arrays inside are never edited in place (output values: "Values are immutable once output"), so each is
 * fingerprinted once and remembered by identity. Leave it off for node settings, which may be edited in place.
 */
export function stableStringify(v: unknown, immutable = false): string {
  if (v === null || typeof v !== 'object') return JSON.stringify(v) ?? 'null';
  if (ArrayBuffer.isView(v)) {
    if (!immutable) return bytesSig(v);
    let s = immutableBytes.get(v);
    if (s === undefined) {
      bytesHashed.arrays++;
      immutableBytes.set(v, (s = bytesSig(v)));
    }
    return s;
  }
  const j = (v as { toJSON?: () => unknown }).toJSON;
  if (typeof j === 'function') return stableStringify(j.call(v), immutable);
  if (Array.isArray(v)) return '[' + v.map((x) => stableStringify(x, immutable)).join(',') + ']';
  const o = v as Record<string, unknown>;
  let out = '';
  for (const k of Object.keys(o).sort()) {
    const x = o[k];
    if (x === undefined || typeof x === 'function') continue;
    out += (out ? ',' : '') + JSON.stringify(k) + ':' + stableStringify(x, immutable);
  }
  return '{' + out + '}';
}
