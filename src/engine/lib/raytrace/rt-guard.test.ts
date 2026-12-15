import { afterEach, expect, it, vi } from 'vitest';
import { createGraph } from '../../graph';
import { harness } from '../../testing';
import type { Edge, GraphDoc, Host, ImageValue, NodeInstance } from '../../types';
import { RT_NOTE_LOST, RtGpuError, rtBlock, rtBlocked, rtGuard, rtUnblock, rtWatchLost } from './rt-guard';
import { RT_TILE_START } from './rt-layout';
import { rtPipeline, rtPipelineForget } from './rt-trace';
import { RT_KERNEL } from './rt-wgsl';

const T = { timeout: 300_000 };
const noHost: Host = { assetInfo: () => null, assetFrame: async () => null };
const base = createGraph('t');
const proj = { ...base.project, width: 64, height: 48, loop: false };
const node = (id: string, type: string, params: Record<string, unknown> = {}): NodeInstance => ({ id, type, x: 0, y: 0, params });
const wire = (n: number, from: string, to: string): Edge => ({ id: `e${n}`, from: { node: from, port: 'model' }, to: { node: to, port: 'models' } });
const doc = (raytraced: boolean): GraphDoc => ({
  ...base,
  project: proj,
  nodes: [node('b', 'object-3d', { shape: 'sphere', objectScale: 0.8, colorMode: 'override', baseColor: [0.9, 0.3, 0.2, 1] }), node('s', 'scene-3d', { raytraced, rtQuality: 'quick' })],
  edges: [wire(1, 'b', 's')],
});

afterEach(() => {
  vi.restoreAllMocks();
  rtUnblock();
});

/** The spec's default limits: what Firefox grants unless asked for more. */
const DEFAULTS = { storageBuffers: 8, sampledTextures: 16, samplers: 16, uniformBuffers: 12, storageTextures: 4, invocations: 256, workgroupStorage: 16384 };

it('the kernel stays inside the default WebGPU limits per shader stage', () => {
  const decl = RT_KERNEL.match(/@group\(0\) @binding\(\d+\) var[^;]*;/g) ?? [];
  const count = (re: RegExp) => decl.filter((d) => re.test(d)).length;
  expect(count(/var<storage/)).toBeLessThanOrEqual(DEFAULTS.storageBuffers);
  expect(count(/var<uniform>/)).toBeLessThanOrEqual(DEFAULTS.uniformBuffers);
  expect(count(/texture_storage/)).toBeLessThanOrEqual(DEFAULTS.storageTextures);
  expect(count(/: texture_(2d|2d_array|3d)</)).toBeLessThanOrEqual(DEFAULTS.sampledTextures);
  expect(count(/: sampler;/)).toBeLessThanOrEqual(DEFAULTS.samplers);
  const [x, y] = RT_KERNEL.match(/@workgroup_size\((\d+),\s*(\d+)\)/)!.slice(1).map(Number);
  expect(x * y).toBeLessThanOrEqual(DEFAULTS.invocations);
  expect(RT_KERNEL).not.toMatch(/var<workgroup>/);
  expect(RT_TILE_START).toBeLessThanOrEqual(64); // the first tile on a new card is small (watchdog)
});

it('the kernel compiles without a single GPU error on a device with default limits', async () => {
  const h = await harness([], noHost);
  const dev = h.gpu.device;
  expect(dev.limits.maxStorageBuffersPerShaderStage).toBe(8);
  expect(dev.limits.maxSampledTexturesPerShaderStage).toBe(16);
  expect(dev.limits.maxUniformBuffersPerShaderStage).toBe(12);
  const { RT_KERNEL: kernel } = await import('./rt-wgsl');
  await rtGuard(dev, () => h.gpu.facade().computePipeline('raytrace', kernel)); // throws RtGpuError on any validation error
}, T.timeout);

it('a pipeline that fails gives the plain note and the normal picture, never an exception; unticking lets it try again', async () => {
  const h = await harness([], noHost);
  const ask = async (g: GraphDoc, quality?: 'final') => {
    const res = await h.engine.evaluate({ graph: g, node: 's', port: 'image', quality });
    return { res, data: new Uint8ClampedArray((await h.pixels(res.value as ImageValue)).data) };
  };
  const same = (a: Uint8ClampedArray, b: Uint8ClampedArray) => a.length === b.length && a.every((v, i) => v === b[i]);
  const raster = (await ask(doc(false))).data;
  rtPipelineForget(h.gpu.device);
  const realAsync = h.gpu.device.createComputePipelineAsync.bind(h.gpu.device);
  const spy = vi.spyOn(h.gpu.device, 'createComputePipelineAsync').mockImplementation((d: GPUComputePipelineDescriptor) => {
    if (d.label !== 'raytrace') return realAsync(d);
    const module = h.gpu.device.createShaderModule({ code: 'this is not wgsl' });
    return realAsync({ layout: 'auto', compute: { module, entryPoint: 'main' } });
  });
  const errors: unknown[] = [];
  h.gpu.device.addEventListener?.('uncapturederror', (e) => errors.push(e));
  const bad = await ask(doc(true), 'final');
  expect(bad.res.notes?.get('s')).toMatch(/^Raytraced could not start on this graphics card: .+/);
  expect(same(bad.data, raster)).toBe(true);
  expect(rtBlocked()).toMatch(/could not start/);
  // asked again (the player does): still the normal picture and the note, and the card is not asked to build the pipeline again
  const calls = spy.mock.calls.length;
  h.engine.clear();
  const again = await ask(doc(true), 'final');
  expect(again.res.notes?.get('s')).toMatch(/could not start/);
  expect(same(again.data, raster)).toBe(true);
  expect(spy.mock.calls.length).toBe(calls);
  expect(errors).toEqual([]); // nothing reached the app's "uncaptured error -> rebuild the device" path
  // untick, repair, tick: traced again
  spy.mockRestore();
  rtPipelineForget(h.gpu.device);
  await ask(doc(false));
  expect(rtBlocked()).toBeNull();
  h.engine.clear();
  const good = await ask(doc(true), 'final');
  expect(same(good.data, raster)).toBe(false);
}, T.timeout);

it('a lost device switches raytracing off for the session (no automatic retrace) with its own note', async () => {
  let lose!: (v: unknown) => void;
  const lost = new Promise((r) => (lose = r));
  const fake = { lost, pushErrorScope: () => undefined, popErrorScope: async () => null } as unknown as GPUDevice;
  rtWatchLost(fake);
  expect(rtBlocked()).toBeNull();
  lose({ reason: 'unknown', message: 'reset' });
  await lost;
  await Promise.resolve();
  expect(rtBlocked()).toBe(RT_NOTE_LOST);
  await expect(rtGuard(fake, () => 1)).rejects.toMatchObject({ lost: true });
  // a new device after recovery is still refused until Raytraced is unticked
  rtBlock('other');
  expect(rtBlocked()).toBe(RT_NOTE_LOST);
  rtUnblock();
  expect(rtBlocked()).toBeNull();
  expect(new RtGpuError('x')).toBeInstanceOf(Error);
});

it('while blocked the 3D Scene never touches the card for raytracing', async () => {
  const h = await harness([], noHost);
  rtBlock(RT_NOTE_LOST);
  const spy = vi.spyOn(h.gpu.device, 'createComputePipelineAsync');
  const res = await h.engine.evaluate({ graph: doc(true), node: 's', port: 'image', quality: 'final' });
  expect(res.notes?.get('s')).toBe(RT_NOTE_LOST);
  expect(res.provisional).toBeUndefined();
  expect(spy).not.toHaveBeenCalled();
}, T.timeout);

it('a preview ask while the kernel is still building shows the normal picture with "preparing"; a later ask traces', async () => {
  const h = await harness([], noHost);
  rtPipelineForget(h.gpu.device);
  let release!: () => void;
  const gate = new Promise<void>((r) => (release = r));
  const realAsync = h.gpu.device.createComputePipelineAsync.bind(h.gpu.device);
  vi.spyOn(h.gpu.device, 'createComputePipelineAsync').mockImplementation(async (d: GPUComputePipelineDescriptor) => {
    await gate;
    return realAsync(d);
  });
  const ask = () => h.engine.evaluate({ graph: doc(true), node: 's', port: 'image' });
  const first = await ask();
  expect(first.provisional?.get('s')).toBe('Raytraced · preparing');
  release();
  await rtPipeline(h.gpu.facade()); // the build finishes in the background
  let res = await ask();
  for (let i = 0; i < 6 && res.provisional?.get('s') === 'Raytraced · starting'; i++) res = await ask();
  expect(res.provisional?.get('s') ?? '').not.toMatch(/preparing/);
  expect(rtBlocked()).toBeNull();
}, T.timeout);

it('a preview ask whose kernel build is refused gets the could-not-start note and the session block', async () => {
  const h = await harness([], noHost);
  rtPipelineForget(h.gpu.device);
  vi.spyOn(h.gpu.device, 'createComputePipelineAsync').mockRejectedValue(new Error('no kernel for you'));
  const ask = () => h.engine.evaluate({ graph: doc(true), node: 's', port: 'image' });
  await ask();
  await new Promise((r) => setTimeout(r, 50));
  const res = await ask();
  expect(res.notes?.get('s')).toMatch(/^Raytraced could not start on this graphics card: no kernel for you/);
  expect(rtBlocked()).toMatch(/could not start/);
}, T.timeout);
