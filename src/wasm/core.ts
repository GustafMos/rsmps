/**
 * The Rust core (see docs/RUST.md): CPU kernels compiled to WebAssembly. Loaded on first use, synchronously, from the text
 * in rsmps-core.wasm.ts, so it works the same on the page, in a web worker, in Node and in Electron. When WebAssembly (or its
 * SIMD part) is missing, or anything goes wrong, `coreAvailable()` is false and every kernel keeps using its JavaScript version.
 */
import { CORE_WASM_BASE64 } from './rsmps-core.wasm';

export const CORE_ABI_VERSION = 1;

export interface CoreExports {
  memory: WebAssembly.Memory;
  rs_alloc(len: number): number;
  rs_free(ptr: number, len: number): void;
  rs_abi_version(): number;
  rs_crowd_advance(base: number, n: number, cols: number, rows: number, k: number, damp: number, push: number, pushing: number, maxS: number): void;
  rs_surface_part(p: number, n: number, idx: number, vcount: number, tcount: number, m: number, nm: number, wp: number, wn: number, pos: number, nrm: number, cum: number, bounds: number, totalIn: number): number;
  rs_label_max_comps(w: number, h: number): number;
  rs_label_components(rgba: number, w: number, h: number, thr: number, labelsOut: number, compsOut: number): number;
}

let core: CoreExports | null | undefined;
let enabled = true;

function decodeBase64(text: string): Uint8Array {
  if (typeof atob === 'function') {
    const bin = atob(text);
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  }
  return new Uint8Array(Buffer.from(text, 'base64'));
}

function load(): CoreExports | null {
  if (core !== undefined) return core;
  core = null;
  try {
    if (typeof WebAssembly === 'undefined') return null;
    const bytes = decodeBase64(CORE_WASM_BASE64);
    const instance = new WebAssembly.Instance(new WebAssembly.Module(bytes as BufferSource), {});
    const ex = instance.exports as unknown as CoreExports;
    if (typeof ex.rs_abi_version !== 'function' || ex.rs_abi_version() !== CORE_ABI_VERSION) return null;
    core = ex;
  } catch {
    core = null;
  }
  return core;
}

/** The core, or null when it is switched off or cannot run here. */
export function getCore(): CoreExports | null {
  return enabled ? load() : null;
}

export function coreAvailable(): boolean {
  return getCore() !== null;
}

/** Test-only: force every kernel onto its JavaScript version (false) or back to the core (true). */
export function setCoreEnabled(on: boolean): void {
  enabled = on;
}

/**
 * Scratch memory inside the core: one block per slot, kept between calls and only regrown when a call needs more, so a kernel
 * that runs every frame allocates nothing in steady state. `memory.buffer` is replaced whenever the core's memory grows, so
 * views must be made fresh after the last alloc of a call (use `view`).
 */
const slots = new Map<string, { ptr: number; len: number }>();

export function scratch(c: CoreExports, slot: string, bytes: number): number {
  const s = slots.get(slot);
  if (s && s.len >= bytes) return s.ptr;
  if (s) c.rs_free(s.ptr, s.len);
  const len = Math.max(64, Math.ceil(bytes / 64) * 64);
  const ptr = c.rs_alloc(len);
  slots.set(slot, { ptr, len });
  return ptr;
}

type Ctor<T> = { new (buf: ArrayBuffer, off: number, len: number): T };
/** A typed view of core memory at `ptr` (made fresh, since memory growth detaches old buffers). */
export function view<T>(c: CoreExports, ctor: Ctor<T>, ptr: number, length: number): T {
  return new ctor(c.memory.buffer, ptr, length);
}
