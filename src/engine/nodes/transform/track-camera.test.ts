/**
 * Track Camera (`track-camera`). Always: stand-in, readable failures (web build / missing add-on), the whole process with a fake desktop host
 * (frames sent at the right size and spacing, the result stored, the line on the node, a camera that moves with time and carries the floor, the
 * dots over the footage), and that Adjust / Show track points never need a new track.
 * The real COLMAP run on a synthetic clip with known cameras is src/engine/lib/camera-track-e2e.test.ts (opt-in).
 */
import { describe, expect, it } from 'vitest';
import { EvalGate } from '../../../io/gate';
import { MemoryProcessLibrary, ProcessRuntime } from '../../../io/processes';
import { defineNode } from '../../define';
import { addNode, connect, createGraph } from '../../graph';
import { adjustOf, projectTrack, type TrackRecord } from '../../lib/camera-track';
import { arcModel } from '../../lib/camera-track-testutil';
import { withProcessResult } from '../../process';
import { harness } from '../../testing';
import { longClipNote, trackPlan } from './track-camera.node';
import type { CameraTrackHost, CameraValue, GraphDoc, Host, ImageValue, PointsValue } from '../../types';

/** A clip of grey frames (one per project frame). */
function clipNode(id: string, n: number, w: number, h: number) {
  return defineNode({
    id,
    title: 'clip',
    category: 'input',
    description: 'test clip',
    inputs: {},
    outputs: { image: { type: 'image' } },
    params: {},
    render(ctx) {
      const f = Math.min(n - 1, ctx.time.frame);
      const data = new Uint8ClampedArray(w * h * 4);
      for (let i = 0; i < w * h; i++) data.set([60 + (f % 5) * 3, 70, 80, 255], i * 4);
      return { image: ctx.gpu.upload(data, w, h, 1, true) };
    },
  });
}

async function setup(frames: number, fps: number, cameraTrack?: CameraTrackHost, size = { w: 160, h: 120 }) {
  const lib = new MemoryProcessLibrary();
  let rt: ProcessRuntime;
  const host: Host = { assetInfo: (id) => lib.assetInfo(id), assetFrame: (id, s) => lib.assetFrame(id, s), assetBytes: (id) => lib.assetBytes(id), processLive: (n) => rt.live(n), cameraTrack };
  const clipId = `test-clip-${Math.random().toString(36).slice(2)}`;
  const t = await harness([clipNode(clipId, frames, size.w, size.h)], host);
  lib.gpu = t.gpu;
  lib.onChange = () => t.engine.clear();
  rt = new ProcessRuntime({ engine: t.engine, gpu: t.gpu, registry: t.registry, gate: new EvalGate(t.engine), library: lib, host, encode: async (img) => new Blob([(await t.gpu.readRaw(img)) as BlobPart]) });
  let g: GraphDoc = createGraph('track');
  g = { ...g, project: { ...g.project, width: size.w, height: size.h, fps, duration: frames / fps, loop: false } };
  const c = addNode(g, t.registry, clipId);
  const s = addNode(c.graph, t.registry, 'track-camera', { x: 0, y: 0 });
  g = connect(s.graph, t.registry, { node: c.node.id, port: 'image' }, { node: s.node.id, port: 'image' });
  return { t, rt, lib, g, clip: c.node.id, node: s.node.id };
}
const withParams = (g: GraphDoc, id: string, p: Record<string, unknown>): GraphDoc => ({ ...g, nodes: g.nodes.map((n) => (n.id === id ? { ...n, params: { ...n.params, ...p } } : n)) });

/** What the desktop app would return for N frames sent: the arc model with N cameras (every frame placed). */
const fakeHost = (log: { sizes: { width: number; height: number }[]; settings?: unknown }, placed = (n: number) => n): CameraTrackHost => ({
  status: async () => ({ available: true, missing: [] }),
  track: async (req) => {
    log.settings = req.settings;
    for (let i = 0; i < req.frameCount; i++) log.sizes.push(await req.frame(i));
    req.onProgress(1, 'done');
    const { model } = arcModel(req.frameCount, { skip: (i) => i >= placed(req.frameCount) });
    return { model, report: { warnings: [] } };
  },
});

describe('Track Camera', () => {
  it('needs the desktop app; until tracked the clip passes through and says what to do', async () => {
    const { t, rt, g, node, clip } = await setup(24, 12);
    const def = t.registry.get('track-camera')!;
    expect(def.title).toBe('Track Camera');
    expect(def.category).toBe('transform');
    expect(def.requires).toEqual(['desktop']);
    expect(def.summary!(t.registry.get('track-camera')!.params as never, new Set())).toBe('Wire a clip, then press Track');
    const defaults = Object.fromEntries(Object.entries(def.params).map(([k, p]) => [k, (p as { default: unknown }).default]));
    expect(def.summary!(defaults as never, new Set(['image']))).toBe('Press Track');
    const out = await t.engine.evaluate({ graph: g, node, seconds: 0.5 });
    const src = await t.engine.evaluate({ graph: g, node: clip, seconds: 0.5 });
    expect(out.errors.size).toBe(0);
    expect(await t.diff(out.value as ImageValue, src.value as ImageValue)).toBe(0);
    const cam = await t.engine.evaluate({ graph: g, node, port: 'camera', seconds: 0.5 });
    expect(cam.value).toBeNull();
    const room = await t.engine.evaluate({ graph: g, node, port: 'points', seconds: 0.5 });
    expect(room.value).toBeNull();
    await expect(rt.run(g, node)).rejects.toThrow(/desktop app/);
  });

  it('Room points: the tracked spots as points, with Adjust applied, the same places on every frame', async () => {
    const log = { sizes: [] as { width: number; height: number }[] };
    const { t, rt, g, node } = await setup(24, 12, fakeHost(log), { w: 160, h: 120 });
    const result = await rt.run(g, node);
    const done = withProcessResult(g, t.registry, node, result);
    const at = async (gr: GraphDoc, s: number) => (await t.engine.evaluate({ graph: gr, node, port: 'points', seconds: s })).value as PointsValue;
    const p0 = await at(done, 0);
    const p1 = await at(done, 1.5);
    expect(p0.kind).toBe('points');
    expect(p0.count).toBeGreaterThan(30);
    expect(p0.count).toBeLessThanOrEqual(250);
    expect(Array.from(p1.P)).toEqual(Array.from(p0.P)); // stuck to the room
    const cd = p0.attrs.Cd.data;
    const alphas = new Set(Array.from({ length: p0.count }, (_, i) => cd[i * 4 + 3]));
    expect([...alphas].every((a) => Math.fround(a) === Math.fround(1) || Math.fround(a) === Math.fround(0.35))).toBe(true);
    expect(alphas.has(1)).toBe(true);
    // Adjust moves them: Scale 2 doubles the distance from the middle of the floor
    const scaled = await at(withParams(done, node, { scale: 2 }), 0);
    expect(scaled.P[0]).toBeCloseTo(p0.P[0] * 2, 4);
    expect(scaled.P[2]).toBeCloseTo(p0.P[2] * 2, 4);
  });

  it('hides its advanced settings in one group and keeps Adjust in another', () => {
    return harness().then((t) => {
      const def = t.registry.get('track-camera')!;
      const groupOf = (k: string) => (def.params as Record<string, { group?: string }>)[k].group;
      expect(['maxSide', 'matcher', 'rangeStart', 'rangeEnd'].map(groupOf)).toEqual(['Advanced', 'Advanced', 'Advanced', 'Advanced']);
      expect(['floorHeight', 'turn', 'scale'].map(groupOf)).toEqual(['Adjust', 'Adjust', 'Adjust']);
      expect((def.params.maxSide as { default: number }).default).toBe(1280);
      expect((def.params.showPoints as { default: boolean }).default).toBe(true);
      expect(def.guide?.seeAlso).toEqual(['splat-train', 'object-3d']);
      for (const k of ['camera track', 'match move', 'matchmove', 'solve', 'colmap', 'vfx', 'blender', 'tracker']) expect(def.keywords).toContain(k);
    });
  });

  it('a missing COLMAP is named, Brush is not asked for, and nothing is sent', async () => {
    let tracked = 0;
    const host: CameraTrackHost = { status: async () => ({ available: false, missing: ['colmap'] }), track: async () => (tracked++, { model: arcModel(3).model, report: {} }) };
    const { rt, g, node } = await setup(12, 12, host);
    await expect(rt.run(g, node)).rejects.toThrow(/Missing add-on: COLMAP\. Install it in Plugins > Official add-ons \(either build; Brush is not needed/);
    expect(tracked).toBe(0);
  });

  it('runs the process: every frame is sent at the right size, the result is stored and the line on the node reports it', async () => {
    const log = { sizes: [] as { width: number; height: number }[] } as { sizes: { width: number; height: number }[]; settings?: unknown };
    const { t, rt, g, node } = await setup(24, 12, fakeHost(log, (n) => n - 4), { w: 160, h: 120 });
    const g2 = withParams(g, node, { maxSide: 480 });
    const result = await rt.run(g2, node);
    expect(log.sizes).toHaveLength(24);
    expect(log.sizes[0]).toMatchObject({ width: 160, height: 120 }); // the clip is smaller than Max side: not enlarged
    expect(log.settings).toMatchObject({ matcher: 'auto' });
    expect(result.meta).toMatchObject({ tracked: 20, sent: 24, step: 1, missing: 1, floor: true });
    const done = withProcessResult(g2, t.registry, node, result);
    const n = done.nodes.find((x) => x.id === node)!;
    const def = t.registry.get('track-camera')!;
    const params = Object.fromEntries(Object.entries(def.params).map(([k, p]) => [k, n.params[k] ?? (p as { default: unknown }).default]));
    expect(def.summary!(params as never, new Set(['image']))).toBe('20/24 frames · 0.4 px');
  });

  it('every 2nd frame sends half the frames, from the chosen part of the clip', async () => {
    const log = { sizes: [] as { width: number; height: number }[] };
    const { t, rt, g, node } = await setup(48, 12, fakeHost(log));
    const g2 = withParams(g, node, { everyOther: true, rangeStart: 1, rangeEnd: 3 });
    const result = await rt.run(g2, node);
    expect(log.sizes).toHaveLength(12);
    expect(result.meta).toMatchObject({ sent: 12, step: 2 });
    const rec = (await (await t.engine.evaluate({ graph: withProcessResult(g2, t.registry, node, result), node, port: 'camera', seconds: 1.5 })).value) as CameraValue;
    expect(rec.kind).toBe('camera');
  });

  it('the camera output moves with time, carries the floor, and the dots land on the projected points', async () => {
    const log = { sizes: [] as { width: number; height: number }[] };
    const { t, rt, lib, g, node, clip } = await setup(24, 12, fakeHost(log), { w: 160, h: 120 });
    const result = await rt.run(g, node);
    const done = withProcessResult(g, t.registry, node, result);
    const at = async (s: number) => (await t.engine.evaluate({ graph: done, node, port: 'camera', seconds: s })).value as CameraValue;
    const c0 = await at(0);
    const c1 = await at(1.5);
    expect(c0.ground).toBe(0);
    expect(c0.kind).toBe('camera');
    expect(Math.hypot(c0.position[0] - c1.position[0], c0.position[2] - c1.position[2])).toBeGreaterThan(0.5);
    expect(c0.position[1]).toBeGreaterThan(1.2);
    // it carries the spots it solved (at most 400, plain numbers), and they are the stored points
    expect(Array.isArray(c0.known)).toBe(true);
    expect(c0.known!.length % 3).toBe(0);
    expect(c0.known!.length).toBeGreaterThan(30);
    expect(c0.known!.length).toBeLessThanOrEqual(1200);

    // the dots: drawn where the stored points project; with "Show track points" off the footage is untouched
    const off = withParams(done, node, { showPoints: false });
    const src = (await t.engine.evaluate({ graph: done, node: clip, seconds: 0.5 })).value as ImageValue;
    const plain = (await t.engine.evaluate({ graph: off, node, seconds: 0.5 })).value as ImageValue;
    expect(await t.diff(plain, src)).toBe(0);
    const shown = (await t.engine.evaluate({ graph: done, node, seconds: 0.5 })).value as ImageValue;
    expect(await t.diff(shown, src)).toBeGreaterThan(0);
    const px = await t.pixels(shown);
    const stored = JSON.parse(new TextDecoder().decode((await lib.assetBytes(result.items.track.id))!)) as TrackRecord;
    const xy = projectTrack(stored, adjustOf({}), 0.5, 160, 120);
    let hit = 0;
    let tried = 0;
    for (let i = 0; i < xy.length / 2 && tried < 60; i++) {
      const x = Math.floor(xy[i * 2]);
      const y = Math.floor(xy[i * 2 + 1]);
      if (!(x >= 3 && y >= 3 && x < 157 && y < 117)) continue;
      tried++;
      const p = px.at(x, y);
      if (p[1] > 200 && p[0] < 120) hit++; // the bright green of the dot
    }
    expect(tried).toBeGreaterThan(20);
    expect(hit / tried).toBeGreaterThan(0.8);
  });

  it('Adjust and Show track points never ask for a new track; the settings that change the frames do', async () => {
    const { t, rt, g, node } = await setup(24, 12, fakeHost({ sizes: [] }));
    const result = await rt.run(g, node);
    const done = withProcessResult(g, t.registry, node, result);
    const status = (gr: GraphDoc) => t.engine.processStatus(gr, node);
    expect(status(done)!.state).toBe('done');
    expect(status(withParams(done, node, { floorHeight: 0.5, turn: 30, scale: 2, showPoints: false }))!.state).toBe('done');
    expect(status(withParams(done, node, { everyOther: true }))!.state).toBe('stale');
    expect(status(withParams(done, node, { maxSide: 960 }))!.state).toBe('stale');
    expect(status(withParams(done, node, { rangeEnd: 1 }))!.state).toBe('stale');
  });

  it('long clips are flagged with the way out', () => {
    expect(trackPlan({ rangeStart: 0, rangeEnd: 0, everyOther: false }, 10, 30)).toMatchObject({ start: 0, end: 10, step: 1, sent: 300 });
    expect(trackPlan({ rangeStart: 2, rangeEnd: 6, everyOther: true }, 10, 30)).toMatchObject({ start: 2, end: 6, step: 2, sent: 60 });
    expect(trackPlan({ rangeStart: 0, rangeEnd: 99, everyOther: false }, 10, 30).end).toBe(10);
    expect(longClipNote(600, false)).toBeNull();
    expect(longClipNote(1200, false)).toMatch(/1200 frames is slow.*Every 2nd frame.*Use from/);
    expect(longClipNote(1200, true)).not.toMatch(/Try Every 2nd frame/);
  });
});
