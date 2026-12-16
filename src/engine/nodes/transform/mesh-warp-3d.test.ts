import { describe, expect, it } from 'vitest';
import { addNode, connect, createGraph } from '../../graph';
import { harness } from '../../testing';
import { makePoints } from '../../lib/points';
import { cageToParam, restBox, restSheet } from '../../lib/warp3d';
import type { CameraValue, GraphDoc, ImageValue, MeshWarp3dHandles, ModelValue } from '../../types';

const W = 64;
const H = 64;
const make = (t: Awaited<ReturnType<typeof harness>>) => t.fromFn(W, H, (x, y) => [Math.round((x / (W - 1)) * 255), Math.round((y / (H - 1)) * 255), 80, 255]);

async function mad(t: Awaited<ReturnType<typeof harness>>, a: ImageValue, b: ImageValue): Promise<number> {
  const pa = await t.pixels(a);
  const pb = await t.pixels(b);
  let sum = 0;
  for (let i = 0; i < pa.data.length; i++) sum += Math.abs(pa.data[i] - pb.data[i]);
  return sum / pa.data.length;
}

/** A 3x3 sheet cage (picture 64 x 64 = square) with the given points changed: [col, row, [x, y, z]]. */
function sheetCage(moves: [number, number, [number, number, number]][]) {
  const c = restSheet(3, 3, 1);
  for (const [col, row, p] of moves) c.p.splice((row * 3 + col) * 3, 3, ...p);
  return cageToParam(c);
}

describe('mesh-warp-3d', () => {
  it('is registered: transform, hidden extras, guide, labels', async () => {
    const t = await harness();
    const def = t.registry.get('mesh-warp-3d')!;
    expect(def.category).toBe('transform');
    expect(def.title).toBe('Mesh Warp 3D');
    expect(def.guide!.steps.length).toBeLessThanOrEqual(4);
    expect(def.guide!.needs).toBeUndefined(); // either input will do: the summary line says what is missing
    expect(def.guide!.seeAlso).toEqual(['mesh-warp', 'scene-3d', 'corner-pin', 'camera', 'keyframes-mesh']);
    expect(def.summary!({ cols: 4, rows: 4, layers: 3, cage: [], smooth: 'smooth' } as never, new Set())).toBe('Wire a picture or a 3D model');
    expect(def.summary!({ cols: 4, rows: 4, layers: 3, cage: [], smooth: 'smooth' } as never, new Set(['image']))).toBe('Drag the points on the picture');
    expect(def.summary!({ cols: 4, rows: 4, layers: 3, cage: sheetCage([[1, 1, [0, 0, -1]]]), smooth: 'smooth' } as never, new Set(['image']))).toBe('4 × 4 sheet · smooth');
    expect(def.summary!({ cols: 4, rows: 4, layers: 3, cage: [], smooth: 'smooth' } as never, new Set(['model']))).toBe('Drag the points on the model');
    expect(def.summary!({ cols: 9, rows: 3, layers: 3, cage: restBoxParam(), smooth: 'linear' } as never, new Set(['model']))).toBe('Drag the points on the model');
  });

  it('an untouched picture comes back as the picture (mean difference tiny)', async () => {
    const t = await harness();
    const src = make(t);
    const out = (await t.run('mesh-warp-3d', {}, { image: src })).image as ImageValue;
    expect(out.width).toBe(W);
    expect(await mad(t, src, out)).toBeLessThan(1.5);
    // a wide picture too
    const wide = t.fromFn(96, 40, (x, y) => [x * 2, y * 5, 90, 255]);
    const o2 = (await t.run('mesh-warp-3d', { shading: 'unlit' }, { image: wide })).image as ImageValue;
    expect(await mad(t, wide, o2)).toBeLessThan(1.5);
  });

  it('pulling a middle point towards the camera enlarges that part', async () => {
    const t = await harness();
    const src = make(t);
    const cx = 32;
    const redAt = async (cage: unknown, x: number) => (await t.pixels((await t.run('mesh-warp-3d', { cols: 3, rows: 3, cage, smooth: 'linear' }, { image: src })).image as ImageValue)).at(x, 32)[0];
    const flat = await redAt([], cx + 8);
    const pulled = await redAt(sheetCage([[1, 1, [0, 0, -3]]]), cx + 8);
    // magnified: the pixel 8 to the right of the middle now shows a picture position nearer the middle
    expect(Math.abs(pulled - 127)).toBeLessThan(Math.abs(flat - 127) - 4);
  });

  it('a sheet folded over itself shows the nearer part (depth)', async () => {
    const t = await harness();
    const src = make(t);
    // the left edge of the picture is carried to the right and towards the camera: it lies over the right half
    const cage = sheetCage([[0, 0, [1.5, 2, -1]], [0, 1, [1.5, 0, -1]], [0, 2, [1.5, -2, -1]]]);
    const out = await t.pixels((await t.run('mesh-warp-3d', { cols: 3, rows: 3, cage, smooth: 'linear' }, { image: src })).image as ImageValue);
    // pixel 44 (right of middle): the folded left part (picture x < 0.5, red < 128) is in front of the flat right part (red > 190)
    const [r] = out.at(44, 32);
    expect(r).toBeLessThan(128);
  });

  it('the Lit shading changes the look of a folded sheet; the guides draw lines', async () => {
    const t = await harness();
    const src = make(t);
    const cage = sheetCage([[1, 1, [0, 0, -2]]]);
    const a = (await t.run('mesh-warp-3d', { cols: 3, rows: 3, cage }, { image: src })).image as ImageValue;
    const b = (await t.run('mesh-warp-3d', { cols: 3, rows: 3, cage, shading: 'lit' }, { image: src })).image as ImageValue;
    const c = (await t.run('mesh-warp-3d', { cols: 3, rows: 3, cage, guides: true }, { image: src })).image as ImageValue;
    expect(await mad(t, a, b)).toBeGreaterThan(2);
    expect(await mad(t, a, c)).toBeGreaterThan(0.5);
  });

  it('the model output of a sheet has uvs and the picture as its colour; handles carry the cage and camera', async () => {
    const t = await harness();
    const src = make(t);
    const r = await t.run('mesh-warp-3d', { cols: 3, rows: 3, cage: sheetCage([[1, 1, [0.2, 0, -1]]]) }, { image: src });
    const m = r.model as ModelValue;
    expect(m.kind).toBe('model');
    const mesh = m.parts[0].mesh;
    expect(mesh.hasUVs).toBe(true);
    expect(mesh.materials[0].texture!.image).toBe(src);
    expect(mesh.materials[0].doubleSided).toBe(true);
    const h = (r.handles as ImageValue).warp3d as MeshWarp3dHandles;
    expect(h.mode).toBe('sheet');
    expect(h.cage.p.length).toBe(27);
    expect(h.rest.p.length).toBe(27);
    expect(h.cage.p[(1 * 3 + 1) * 3 + 2]).toBe(-1);
    expect(h.camera.projection).toBe('perspective');
    expect(h.camera.position[2]).toBeLessThan(0);
    expect([h.width, h.height]).toEqual([W, H]);
  });

  it('the editing aids do not change the picture', async () => {
    const t = await harness();
    const src = make(t);
    const cage = sheetCage([[1, 1, [0, 0, -2]]]);
    const a = (await t.run('mesh-warp-3d', { cols: 3, rows: 3, cage }, { image: src })).image as ImageValue;
    const b = (await t.run('mesh-warp-3d', { cols: 3, rows: 3, cage, soft: true, softRadius: 4, softShape: 'sharp' }, { image: src })).image as ImageValue;
    expect(await mad(t, a, b)).toBe(0);
  });

  it('a Cage input of the right size replaces the cage; a wrong-size one is ignored', async () => {
    const t = await harness();
    const src = make(t);
    const rest = restSheet(3, 3, 1);
    const moved = [...rest.p];
    moved[(1 * 3 + 1) * 3 + 2] = -3;
    const good = makePoints(Float32Array.from(moved));
    const bad = makePoints(Float32Array.from(moved.slice(0, 24)));
    const base = (await t.run('mesh-warp-3d', { cols: 3, rows: 3 }, { image: src })).image as ImageValue;
    const withGood = (await t.run('mesh-warp-3d', { cols: 3, rows: 3 }, { image: src, points: good as never })).image as ImageValue;
    const withBad = (await t.run('mesh-warp-3d', { cols: 3, rows: 3 }, { image: src, points: bad as never })).image as ImageValue;
    expect(await mad(t, base, withGood)).toBeGreaterThan(1);
    expect(await mad(t, base, withBad)).toBe(0);
  });

  describe('with a 3D model', () => {
    async function withModel(params: Record<string, unknown>, camera = false) {
      const t = await harness();
      let g: GraphDoc = createGraph('t');
      g.project = { ...g.project, width: 96, height: 96, fps: 10, duration: 2, loop: true };
      const o = addNode(g, t.registry, 'object-3d', { x: 0, y: 0 }, { shape: 'cube' });
      g = o.graph;
      const w = addNode(g, t.registry, 'mesh-warp-3d', { x: 0, y: 0 }, params);
      g = connect(w.graph, t.registry, { node: o.node.id, port: 'model' }, { node: w.node.id, port: 'model' });
      if (camera) {
        const c = addNode(g, t.registry, 'camera', { x: 0, y: 0 }, {});
        g = connect(c.graph, t.registry, { node: c.node.id, port: Object.keys(t.registry.get('camera')!.outputs)[0] }, { node: w.node.id, port: 'camera' });
      }
      const input = (await t.evalGraph(g, o.node.id, { port: 'model' })) as ModelValue;
      return { t, g, id: w.node.id, input };
    }
    const out = async (x: Awaited<ReturnType<typeof withModel>>, port: string) => x.t.evalGraph(x.g, x.id, { port });

    it('an untouched model: same model out, a picture of it', async () => {
      const x = await withModel({});
      const m = (await out(x, 'model')) as ModelValue;
      expect(m).toBe(x.input);
      const img = (await out(x, 'image')) as ImageValue;
      const px = await x.t.pixels(img);
      let lit = 0;
      for (let i = 3; i < px.data.length; i += 4) if (px.data[i] > 0) lit++;
      expect(lit).toBeGreaterThan(300);
      // the picture with a cage moved by a hair (the bend path) matches the plain draw
      const hair = restBoxFor(x.input, 4, 4, 3);
      hair.p[0] += 0.0005;
      const y = await withModel({ cols: 4, rows: 4, layers: 3, cage: cageToParam(hair) });
      expect(await mad(x.t, img, (await out(y, 'image')) as ImageValue)).toBeLessThan(0.3);
    });

    it('a moved cage point changes the output positions; the input is never changed', async () => {
      const x0 = await withModel({});
      const before = Float32Array.from(x0.input.parts[0].mesh.positions);
      const cage = restBoxFor(x0.input, 3, 3, 3);
      cage.p[13 * 3] += 0.4; // the middle point of the 3 x 3 x 3 cage
      cage.p[13 * 3 + 2] -= 0.4;
      const x = await withModel({ cols: 3, rows: 3, layers: 3, smooth: 'linear', cage: cageToParam(cage) });
      const m = (await out(x, 'model')) as ModelValue;
      expect(m).not.toBe(x.input);
      const inMesh = x.input.parts[0].mesh;
      const newMesh = m.parts[0].mesh;
      expect(newMesh.positions.length).toBe(inMesh.positions.length);
      let moved = 0;
      const mt = x.input.parts[0].matrix;
      for (let i = 0; i < newMesh.positions.length; i += 3) {
        const [px, py, pz] = [inMesh.positions[i], inMesh.positions[i + 1], inMesh.positions[i + 2]];
        for (let r = 0; r < 3; r++) if (Math.abs(newMesh.positions[i + r] - (mt[r] * px + mt[4 + r] * py + mt[8 + r] * pz + mt[12 + r])) > 1e-3) moved++;
      }
      expect(moved).toBeGreaterThan(0);
      expect(newMesh.uvs).toBe(inMesh.uvs);
      expect(newMesh.materials).toBe(inMesh.materials);
      expect(Array.from(x0.input.parts[0].mesh.positions)).toEqual(Array.from(before));
      // unit normals, drawn picture differs from the plain one
      for (let i = 0; i < newMesh.normals.length; i += 3) expect(Math.hypot(newMesh.normals[i], newMesh.normals[i + 1], newMesh.normals[i + 2])).toBeCloseTo(1, 3);
      const plain = (await out(x0, 'image')) as ImageValue;
      expect(await mad(x.t, plain, (await out(x, 'image')) as ImageValue)).toBeGreaterThan(0.2);
      // a still cage costs nothing: the same bent mesh comes back
      expect(((await out(x, 'model')) as ModelValue).parts[0].mesh).toBe(newMesh);
      const h = ((await out(x, 'handles')) as ImageValue).warp3d!;
      expect(h.mode).toBe('model');
      expect(h.cage.layers).toBe(3);
    });

    it('a wired Camera is used and the picture is ignored while a model is wired', async () => {
      const x = await withModel({}, true);
      const h = ((await out(x, 'handles')) as ImageValue).warp3d!;
      expect(h.camera.kind).toBe('camera');
      expect(h.mode).toBe('model');
    });
  });
});

function restBoxParam() {
  return cageToParam(restBox([-1, -1, -1], [1, 1, 1], 3, 3, 3));
}

/** The rest cage the node builds for this model at those sizes (its scene box, grown 5%). */
function restBoxFor(model: ModelValue, cols: number, rows: number, layers: number) {
  const q = model.parts[0];
  const { min, max } = q.mesh.bounds;
  const m = q.matrix;
  const lo = [Infinity, Infinity, Infinity];
  const hi = [-Infinity, -Infinity, -Infinity];
  for (let c = 0; c < 8; c++) {
    const x = c & 1 ? max[0] : min[0], y = c & 2 ? max[1] : min[1], z = c & 4 ? max[2] : min[2];
    for (let r = 0; r < 3; r++) {
      const v = m[r] * x + m[4 + r] * y + m[8 + r] * z + m[12 + r];
      lo[r] = Math.min(lo[r], v);
      hi[r] = Math.max(hi[r], v);
    }
  }
  return restBox(lo, hi, cols, rows, layers);
}

export type { CameraValue };

describe('mesh-warp-3d fed by Mesh Keyframes with 3D cage keys', () => {
  async function keyed(extra: Record<string, unknown> = {}) {
    const t = await harness();
    let g: GraphDoc = createGraph('t');
    g.project = { ...g.project, width: W, height: H, fps: 10, duration: 2, loop: true };
    const src = addNode(g, t.registry, 'test-pattern', { x: 0, y: 0 });
    g = src.graph;
    const w = addNode(g, t.registry, 'mesh-warp-3d', { x: 300, y: 0 }, { cols: 3, rows: 3, smooth: 'linear' });
    g = connect(g = w.graph, t.registry, { node: src.node.id, port: 'image' }, { node: w.node.id, port: 'image' });
    const pulled = (z: number) => cageToParam({ ...restSheet(3, 3, 1), p: restSheet(3, 3, 1).p.map((v, i) => (i === 4 * 3 + 2 ? z : v)) });
    const k = addNode(g, t.registry, 'keyframes-mesh', { x: 0, y: 200 }, { cols: 3, rows: 3, layers: 1, keys: [{ t: 0, mesh: pulled(0) }, { t: 0.5, mesh: pulled(-3) }], ...extra });
    g = connect(k.graph, t.registry, { node: k.node.id, port: 'points' }, { node: w.node.id, port: 'points' });
    const at = (seconds: number, port = 'image') => t.evalGraph(g, w.node.id, { port, seconds });
    return { t, at };
  }

  it('half way through the key time the handles hold the halfway cage and the picture lies between the two key pictures', async () => {
    const x = await keyed({ ease: 'linear', loop: 'never' });
    const mid = ((await x.at(0.5, 'handles')) as ImageValue).warp3d!;
    expect(mid.cage.layers).toBe(1);
    expect(mid.cage.p[4 * 3 + 2]).toBeCloseTo(-1.5, 4);
    expect(mid.cage.p[0]).toBeCloseTo(restSheet(3, 3, 1).p[0], 4);
    const a = (await x.at(0)) as ImageValue;
    const m = (await x.at(0.5)) as ImageValue;
    const b = (await x.at(1)) as ImageValue;
    const ab = await mad(x.t, a, b);
    expect(ab).toBeGreaterThan(1);
    expect(await mad(x.t, a, m)).toBeLessThan(ab);
    expect(await mad(x.t, m, b)).toBeLessThan(ab);
    expect(await mad(x.t, a, m)).toBeGreaterThan(0.1);
  });

  it('loops without a jump: the end of the loop is the first key, and it flows back through the middle', async () => {
    const x = await keyed({ ease: 'linear', loop: 'project' });
    const first = ((await x.at(0, 'handles')) as ImageValue).warp3d!;
    const end = ((await x.at(2, 'handles')) as ImageValue).warp3d!;
    expect(end.cage.p).toEqual(first.cage.p);
    const back = ((await x.at(1.5, 'handles')) as ImageValue).warp3d!; // t = 0.75, halfway from the key at 0.5 back to 0
    expect(back.cage.p[4 * 3 + 2]).toBeCloseTo(-1.5, 4);
    const near = ((await x.at(1.99, 'handles')) as ImageValue).warp3d!;
    expect(Math.abs(near.cage.p[4 * 3 + 2] - first.cage.p[4 * 3 + 2])).toBeLessThan(0.1);
  });
});
