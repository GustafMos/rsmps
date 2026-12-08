/** Loads the onnxruntime-web files the build ships under `ort/` (vite-plugins/ort-files.ts). Small on purpose: workers import this, not depth-ai.ts. */
import type { OrtLike } from './depth-ai';

/** Where the build puts the runtime files (relative to the page): see vite-plugins/ort-files.ts. */
export const ORT_DIR = 'ort/';
export const ORT_MODULE = 'ort.webgpu.min.mjs';

/**
 * `pageBase` is the page's own URL (`document.baseURI`). A worker must pass it: its own location is its script's folder, not the page's.
 */
export async function defaultLoadOrt(pageBase?: string): Promise<OrtLike> {
  const base = new URL(ORT_DIR, pageBase ?? (typeof document !== 'undefined' ? document.baseURI : self.location.href)).href;
  const ort = (await import(/* @vite-ignore */ base + ORT_MODULE)) as unknown as OrtLike;
  ort.env.wasm.wasmPaths = base;
  ort.env.wasm.proxy = false; // the WebGPU provider cannot run through the proxy worker
  // Threads need cross-origin isolation (SharedArrayBuffer), which static hosts such as GitHub Pages do not give: one thread there.
  ort.env.wasm.numThreads = typeof crossOriginIsolated !== 'undefined' && crossOriginIsolated ? Math.max(1, Math.min(4, Math.floor((navigator.hardwareConcurrency || 4) / 2))) : 1;
  ort.env.logLevel = 'error';
  return ort;
}

