/**
 * 3D Scan, "Make 3D": the node's own process (the same COLMAP + Brush job Splat from Video runs, lib/splat-train-job.ts) with a fake
 * desktop host. The slideshow before it has run and the 3D scene after; the plain sentence when this is not the desktop app; the room
 * defaults (refine cameras on).
 */
import { describe, expect, it } from 'vitest';
import { EvalGate } from '../../../io/gate';
import { MemoryProcessLibrary, ProcessRuntime } from '../../../io/processes';
import { addNode, createGraph } from '../../graph';
import { ARC_CAMERA_TXT, ARC_COLMAP } from '../../lib/colmap-fixture';
import { lookAtQuat } from '../../lib/scan-coverage';
import { emptyScan, type ScanData } from '../../lib/scan-data';
import { finishCloud } from '../../lib/splat-cloud';
import { writeSplatPly } from '../../lib/splat-ply';
import { withProcessResult } from '../../process';
import { harness } from '../../testing';
import type { CameraValue, GraphDoc, Host, ImageValue, SplatTrainHost, SplatTrainOutput } from '../../types';
import node3d from './scan-3d.node';

function fakeOutput(): SplatTrainOutput {
  const cam = ARC_CAMERA_TXT.split(' ');
  const cloud = finishCloud(
    {
      count: 200,
      positions: Float32Array.from({ length: 600 }, (_, i) => Math.sin(i * 12.9898) * 1.5),
      scales: new Float32Array(600).fill(0.08),
      rotations: Float32Array.from({ length: 800 }, (_, i) => (i % 4 === 0 ? 1 : 0)),
      colors: Float32Array.from({ length: 600 }, (_, i) => 0.3 + 0.5 * Math.abs(Math.sin(i))),
      opacity: new Float32Array(200).fill(0.9),
      sh1: null,
    },
    'ply',
  );
  return {
    ply: writeSplatPly(cloud),
    model: {
      cameras: [{ id: 1, model: cam[1], width: +cam[2], height: +cam[3], params: cam.slice(4).map(Number) }],
      images: ARC_COLMAP.slice(0, 5).map(([, qw, qx, qy, qz, tx, ty, tz], i) => ({ name: `frame_${String(i).padStart(4, '0')}.jpg`, q: [qw, qx, qy, qz], t: [tx, ty, tz], cameraId: 1 })),
      points: [0, 0, 0, 0.5, 0, 0, 0, 0.5, 0.2],
      stats: { cameras: 5, points: 3, parallax: 1.5 },
    },
    report: { registered: 5 },
  };
}

const scanOf = (mode?: 'room'): ScanData => ({
  ...emptyScan(),
  ...(mode ? { mode } : {}),
  shots: [[0, 1.4, 0], [0.1, 1.4, 0], [1.4, 1.4, 0.2], [1.5, 1.4, 0.3], [0.7, 1.4, -1.2]].map((pos, i) => ({ asset: `a${i}`, t: i, pos: pos as [number, number, number], quat: lookAtQuat(pos as [number, number, number], [pos[0], pos[1], pos[2] - 3]), w: 16, h: 16, fx: 20, fy: 20, cx: 8, cy: 8, sharp: 0.9 })),
});

async function setup(splatTrain?: SplatTrainHost) {
  const lib = new MemoryProcessLibrary();
  let rt: ProcessRuntime;
  const host: Host = {
    assetInfo: (id) => (id.startsWith('a') ? { id, name: id, kind: 'image', width: 16, height: 16, duration: 0, fps: 0, hasAudio: false } : lib.assetInfo(id)),
    assetFrame: (id, s) => lib.assetFrame(id, s),
    assetBytes: (id) => lib.assetBytes(id),
    processLive: (n) => rt.live(n),
    splatTrain,
  };
  const t = await harness([], host);
  lib.gpu = t.gpu;
  lib.onChange = () => t.engine.clear();
  // the photos of the scan: solid blue (so the slideshow is easy to tell from the 3D scene)
  host.assetFrame = async (id, s) => {
    if (!id.startsWith('a')) return lib.assetFrame(id, s);
    const img = t.solid(16, 16, [0, 0, 255, 255]);
    return { texture: img.texture, width: 16, height: 16 };
  };
  rt = new ProcessRuntime({ engine: t.engine, gpu: t.gpu, registry: t.registry, gate: new EvalGate(t.engine), library: lib, host, encode: async (img) => new Blob([(await t.gpu.readRaw(img)) as BlobPart]) });
  const s = addNode(createGraph('scan3d'), t.registry, 'scan-3d', { x: 0, y: 0 });
  const withParams = (params: Record<string, unknown>): GraphDoc => ({ ...s.graph, nodes: s.graph.nodes.map((n) => (n.id === s.node.id ? { ...n, params: { ...n.params, ...params } } : n)) });
  return { t, rt, host, node: s.node.id, withParams };
}

const okHost = (seen: { settings?: Record<string, unknown>; sent: number }): SplatTrainHost => ({
  status: async () => ({ available: true, missing: [] }),
  train: async (req) => {
    seen.settings = req.settings as unknown as Record<string, unknown>;
    for (let i = 0; i < req.frameCount; i++) {
      await req.frame(i);
      seen.sent++;
    }
    req.onProgress(1, 'done');
    return fakeOutput();
  },
});

describe('3D Scan: Make 3D', () => {
  it('has its own process, loads without the desktop app, and keeps the Shots output', () => {
    expect(node3d.process?.title).toBe('Make 3D');
    expect(node3d.requires).toBeUndefined();
    expect(node3d.inputs).toHaveProperty('camera');
    expect(node3d.outputs).toHaveProperty('shots');
    expect(node3d.optionalOutputs).toEqual(['depth', 'camera']);
    expect(node3d.guide!.steps.join(' ')).not.toMatch(/wire a Splat from Video/i);
    expect(node3d.guide!.steps.join(' ')).toMatch(/Make 3D/);
    expect(node3d.keywords).toEqual(expect.arrayContaining(['splat', 'gaussian', '3d model', 'make 3d']));
  });

  it('on a phone or the web it says plainly where to make the 3D model', async () => {
    const { rt, node, withParams } = await setup(undefined);
    await expect(rt.run(withParams({ scan: scanOf() }), node)).rejects.toThrow(/Making the 3D model runs in the RSMPS desktop app on a computer\. Send this scan to it with Scan with a linked phone, or press Save scan for a computer and open the file there with Load scan file\./);
  });

  it('fewer than 3 photos: scan first', async () => {
    const seen = { sent: 0 };
    const { rt, node, withParams } = await setup(okHost(seen));
    const two = { ...scanOf(), shots: scanOf().shots.slice(0, 2) };
    await expect(rt.run(withParams({ scan: two }), node)).rejects.toThrow(/Scan first/);
    await expect(rt.run(withParams({ scan: null }), node)).rejects.toThrow(/Scan first/);
    expect(seen.sent).toBe(0);
  });

  it('runs the scan job with the phone positions: stores a splat and a solve; the picture is the slideshow before and the 3D scene after', async () => {
    const seen = { sent: 0, settings: undefined as Record<string, unknown> | undefined };
    const { t, rt, node, withParams } = await setup(okHost(seen));
    const g = withParams({ scan: scanOf() });
    const before = await t.engine.evaluate({ graph: g, node, seconds: 0 });
    expect(before.errors.size).toBe(0);
    expect((await t.pixels(before.value as ImageValue)).at(8, 8).slice(0, 3).join(',')).toBe('0,0,255'); // the slideshow
    const result = await rt.run(g, node);
    expect(seen.settings).toMatchObject({ input: 'scan', scene: 'object', refine: false, quality: 'normal' });
    expect(seen.sent).toBe(5);
    expect(Object.keys(result.items).sort()).toEqual(['solve', 'splat']);
    expect(result.meta).toMatchObject({ splats: 200, registered: 5, frames: 5 });
    const done = withProcessResult(g, t.registry, node, result);
    const img = await t.engine.evaluate({ graph: done, node, seconds: 0 });
    expect(img.errors.size).toBe(0);
    const px = await t.pixels(img.value as ImageValue);
    let covered = 0;
    for (let i = 3; i < px.data.length; i += 4) covered += px.data[i] > 0 ? 1 : 0;
    expect(covered).toBeGreaterThan(20); // splats on a clear background, not the blue photo
    expect(px.at(8, 8).slice(0, 3).join(',')).not.toBe('0,0,255');
    expect((await t.engine.evaluate({ graph: done, node, port: 'shots', seconds: 0 })).value).toBe(5);
    const cam = (await t.engine.evaluate({ graph: done, node, port: 'camera', seconds: 0 })).value as CameraValue;
    expect(cam.kind).toBe('camera');
  });

  it('changing the scan or the quality makes the result stale; changing the look does not', async () => {
    const seen = { sent: 0 };
    const { t, rt, node, withParams } = await setup(okHost(seen));
    const g = withParams({ scan: scanOf() });
    const done = withProcessResult(g, t.registry, node, await rt.run(g, node));
    const state = (gr: GraphDoc) => rt.status(gr, node)!.state;
    expect(state(done)).toBe('done');
    const patch = (p: Record<string, unknown>): GraphDoc => ({ ...done, nodes: done.nodes.map((n) => (n.id === node ? { ...n, params: { ...n.params, ...p } } : n)) });
    expect(state(patch({ splatSize: 2, posX: 1 }))).toBe('done');
    expect(state(patch({ trainQuality: 'high' }))).toBe('stale');
    expect(state(patch({ scan: { ...scanOf(), shots: scanOf().shots.slice(0, 4) } }))).toBe('stale');
    // stale: back to the slideshow
    const img = await t.engine.evaluate({ graph: patch({ trainQuality: 'draft' }), node, seconds: 0 });
    expect((await t.pixels(img.value as ImageValue)).at(8, 8).slice(0, 3).join(',')).toBe('0,0,255');
  });

  it('a room scan refines the cameras by default (unless the user chose), an object does not', async () => {
    const seen = { sent: 0, settings: undefined as Record<string, unknown> | undefined };
    const { rt, node, withParams } = await setup(okHost(seen));
    await rt.run(withParams({ scan: scanOf('room') }), node);
    expect(seen.settings).toMatchObject({ input: 'scan', scene: 'room', refine: true });
    await rt.run(withParams({ scan: scanOf('room'), refine: 'off' }), node);
    expect(seen.settings).toMatchObject({ scene: 'room', refine: false });
    await rt.run(withParams({ scan: scanOf(), refine: 'on' }), node);
    expect(seen.settings).toMatchObject({ scene: 'object', refine: true });
    await rt.run(withParams({ scan: scanOf() }), node);
    expect(seen.settings).toMatchObject({ scene: 'object', refine: false });
  });

  it('the summary says what the node is doing or missing', () => {
    const sum = (p: Record<string, unknown>) => node3d.summary!({ show: 'slideshow', photo: 1, trainQuality: 'normal', refine: 'auto', ...p } as never, new Set());
    expect(sum({ scan: null })).toBe('Scan in the inspector');
    expect(sum({ scan: { ...scanOf(), shots: scanOf().shots.slice(0, 2) } })).toBe('2 photos · scan first');
    expect(sum({ scan: scanOf() })).toBe('5 photos · press Make 3D');
    expect(sum({ scan: scanOf('room') })).toMatch(/^room · \d of 3 spots · press Make 3D$/);
    const sig = node3d.process!.signature({ scan: scanOf(), trainQuality: 'normal', refine: 'auto' } as never, {});
    expect(sum({ scan: scanOf(), __process: { signature: sig } })).toBe('5 photos · 3D ready');
    expect(sum({ scan: scanOf(), trainQuality: 'high', __process: { signature: sig } })).toBe('5 photos · scan changed · press Make 3D again');
  });
});
