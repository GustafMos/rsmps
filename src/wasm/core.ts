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
  rs_cloth_step(u: number, f: number): number;
  rs_surface_part(p: number, n: number, idx: number, vcount: number, tcount: number, m: number, nm: number, wp: number, wn: number, pos: number, nrm: number, cum: number, bounds: number, totalIn: number): number;
  rs_label_max_comps(w: number, h: number): number;
  rs_label_components(rgba: number, w: number, h: number, thr: number, labelsOut: number, compsOut: number): number;
  rs_gif_bin(rgba: number, npx: number, thr: number, cnt: number, sr: number, sg: number, sb: number): void;
  rs_gif_map(rgba: number, w: number, h: number, palRgb: number, palN: number, trans: number, thr: number, dither: number, idxOut: number, targetOut: number): number;
  rs_lzw_encode(src: number, len: number, minCode: number, out: number, cap: number): number;
  rs_snappy_encode(src: number, n: number, out: number, cap: number): number;
  rs_stab_corners(d: number, w: number, h: number, cell: number, border: number, min: number, out: number): number;
  rs_stab_match(da: number, db: number, dims: number, startLevel: number, corners: number, n: number, gx: number, gy: number, scaleUp: number, out: number): number;
  rs_dxt_compress(rgba: number, width: number, height: number, fmt: number, refine: number, out: number, outLen: number): number;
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

let allocFails = false;

/**
 * Test-only: make every new allocation in the core fail the way running out of memory does (`rs_alloc` answers 0). The blocks kept so far
 * are given back first, so every kernel has to ask for memory again.
 */
export function setCoreAllocFails(on: boolean): void {
  allocFails = on;
  if (!on) return;
  const c = core;
  if (c) for (const s of slots.values()) c.rs_free(s.ptr, s.len);
  slots.clear();
}

/**
 * Throws when the core cannot give the memory (`rs_alloc` answers 0 when its memory cannot grow). Address 0 is the module's own data, so it
 * must never be handed out to be written over. Every kernel catches the throw and keeps using its JavaScript version.
 */
export function scratch(c: CoreExports, slot: string, bytes: number): number {
  const s = slots.get(slot);
  if (s && s.len >= bytes) return s.ptr;
  if (s) {
    c.rs_free(s.ptr, s.len);
    slots.delete(slot);
  }
  const len = Math.max(64, Math.ceil(bytes / 64) * 64);
  const ptr = allocFails ? 0 : c.rs_alloc(len);
  if (!ptr) throw new Error('the Rust core is out of memory');
  slots.set(slot, { ptr, len });
  return ptr;
}

type Ctor<T> = { new (buf: ArrayBuffer, off: number, len: number): T };
/** A typed view of core memory at `ptr` (made fresh, since memory growth detaches old buffers). */
export function view<T>(c: CoreExports, ctor: Ctor<T>, ptr: number, length: number): T {
  return new ctor(c.memory.buffer, ptr, length);
}
