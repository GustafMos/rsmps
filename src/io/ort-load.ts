/** Loads the onnxruntime-web files the build ships under `ort/` (vite-plugins/ort-files.ts). Small on purpose: workers import this, not depth-ai.ts. */
import { APP_DEVICE_LABEL } from '../engine/gpu/device-label';
import type { OrtLike } from './depth-ai';

/** Where the build puts the runtime files (relative to the page): see vite-plugins/ort-files.ts. */
export const ORT_DIR = 'ort/';
export const ORT_MODULE = 'ort.webgpu.min.mjs';

/**
 * `pageBase` is the page's own URL (`document.baseURI`). A worker must pass it: its own location is its script's folder, not the page's.
 */
export async function defaultLoadOrt(pageBase?: string, suffix = ''): Promise<OrtLike> {
  const base = new URL(ORT_DIR, pageBase ?? (typeof document !== 'undefined' ? document.baseURI : self.location.href)).href;
  const ort = (await import(/* @vite-ignore */ base + ORT_MODULE + suffix)) as unknown as OrtLike;
  ort.env.wasm.wasmPaths = base;
  ort.env.wasm.proxy = false; // the WebGPU provider cannot run through the proxy worker
  // Threads need cross-origin isolation (SharedArrayBuffer), which static hosts such as GitHub Pages do not give: one thread there.
  ort.env.wasm.numThreads = typeof crossOriginIsolated !== 'undefined' && crossOriginIsolated ? Math.max(1, Math.min(4, Math.floor((navigator.hardwareConcurrency || 4) / 2))) : 1;
  ort.env.logLevel = 'error';
  return ort;
}


/*
 * Running a model on the APP'S graphics device, so buffers go in and out without passing through the processor.
 *
 * What onnxruntime-web 1.31 does (proven in a headless browser, the typings say otherwise): `env.webgpu.device` can be read but setting it
 * does nothing; the `device` option of the WebGPU provider takes the device, but the session then refuses GPU buffers as inputs ("no data
 * transfer registered"). Only the runtime's OWN default device takes them. So: a second, private copy of the runtime (same files, its own
 * module and WebAssembly instance), whose request for its default device is answered with ours. It asks again every time its last session
 * has been released, so every create goes through `createOnDevice`. The shared copy that the other models use is not touched.
 *
 * And it DESTROYS its default device when that last session is released (also after a failed create), which would take the whole app's
 * graphics with it. So it never gets the device itself but a stand-in whose `destroy` does nothing (`keptDevice`).
 */
let privateCopies = 0;

/** A runtime of its own (memory is paid only when this is used). One per graphics device: after a device is replaced, take a new one. */
export function loadPrivateOrt(): Promise<OrtLike> {
  return defaultLoadOrt(undefined, `?own=${++privateCopies}`);
}

interface AdapterProto {
  requestDevice(descriptor?: GPUDeviceDescriptor): Promise<GPUDevice>;
}

const kept = new WeakMap<GPUDevice, GPUDevice>();

/** What the private runtime is handed for `device`: everything passes through, except that it cannot destroy it or take its error handler. */
export function keptDevice(device: GPUDevice): GPUDevice {
  let stand = kept.get(device);
  if (!stand) {
    stand = new Proxy(device, {
      get(target, key) {
        if (key === 'destroy') return () => undefined;
        const value = Reflect.get(target, key, target) as unknown;
        return typeof value === 'function' ? (value as (...a: unknown[]) => unknown).bind(target) : value;
      },
      // the app hears GPU errors through its own listener; a handler left behind by a released runtime must not stay on the device
      set: (target, key, value) => (key === 'onuncapturederror' ? true : Reflect.set(target, key, value, target)),
    });
    kept.set(device, stand);
  }
  return stand;
}

/**
 * Run `create` (a WebGPU session create on a private runtime) with the runtime's request for a device answered with `keptDevice(device)`. Only a
 * request that names the runtime's limits is answered so (never the app's own, told apart by its label), only once, and the browser's method is put
 * back before this returns. The caller checks `await ort.env.webgpu.device === keptDevice(device)` afterwards.
 */
export async function createOnDevice<T>(device: GPUDevice, create: () => Promise<T>, proto: AdapterProto | undefined = (globalThis as { GPUAdapter?: { prototype: AdapterProto } }).GPUAdapter?.prototype): Promise<T> {
  if (!proto) throw new Error('This browser has no GPUAdapter to take the device from.');
  const original = proto.requestDevice;
  let given = false;
  const patched = function (this: AdapterProto, descriptor?: GPUDeviceDescriptor) {
    if (!given && descriptor?.label !== APP_DEVICE_LABEL && descriptor?.requiredLimits && 'maxComputeWorkgroupsPerDimension' in descriptor.requiredLimits) {
      given = true;
      return Promise.resolve(keptDevice(device));
    }
    return original.call(this, descriptor);
  };
  proto.requestDevice = patched;
  try {
    return await create();
  } finally {
    if (proto.requestDevice === patched) proto.requestDevice = original;
  }
}
