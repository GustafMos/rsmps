import { createHash } from 'node:crypto';
import liquid3d from '../../nodes/elements/liquid-3d.node';
import { beforeAll, describe, expect, it } from 'vitest';
import { testGpu } from '../../testing';
import type { Gpu } from '../../gpu/gpu';
import type { ModelPart, ModelValue } from '../../types';
import { rainStreaks, sitOn, splitBeads } from './streaks';
import { PACK_FLOATS, RAIN_REACH, collidersFromModels, contactVelocity, packColliders, sweepShapes, type ColliderSet } from './colliders';
import { LiquidGpuRun } from './gpu-sim';
import { LiquidRun, LiquidWorld, RAIN_DROP, rainBorn, type ColliderFeed, type LiquidSpec } from './sim';

const IDENTITY = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
let gpu: Gpu;
beforeAll(async () => {
  gpu = await testGpu();
});

function modelOf(positions: number[], indices: number[]): ModelValue {
  const min = [0, 1, 2].map((a) => Math.min(...positions.filter((_, i) => i % 3 === a)));
  const max = [0, 1, 2].map((a) => Math.max(...positions.filter((_, i) => i % 3 === a)));
  const mesh = { positions: Float32Array.from(positions), indices: Uint32Array.from(indices), bounds: { min, max }, triangleCount: indices.length / 3 };
  return { kind: 'model', parts: [{ mesh, matrix: IDENTITY } as unknown as ModelPart] };
}

/** A torus lying flat: ring radius R, tube radius r. */
function torus(R: number, r: number): ModelValue {
  const nu = 48, nv = 16;
  const p: number[] = [];
  const ix: number[] = [];
  for (let i = 0; i < nu; i++)
    for (let j = 0; j < nv; j++) {
      const u = (i / nu) * Math.PI * 2, v = (j / nv) * Math.PI * 2;
      p.push((R + r * Math.cos(v)) * Math.cos(u), r * Math.sin(v), (R + r * Math.cos(v)) * Math.sin(u));
      const a = i * nv + j, b = ((i + 1) % nu) * nv + j, c = ((i + 1) % nu) * nv + ((j + 1) % nv), d = i * nv + ((j + 1) % nv);
      ix.push(a, c, b, a, d, c);
    }
  return modelOf(p, ix);
}

/** A thin L-shaped plate, `t` thick: the whole square but one quarter. */
function lPlate(t: number): ModelValue {
  const outline: [number, number][] = [[-0.8, -0.8], [0.8, -0.8], [0.8, 0], [0, 0], [0, 0.8], [-0.8, 0.8]];
  const n = outline.length;
  const p: number[] = [];
  for (const y of [t / 2, -t / 2]) for (const [x, z] of outline) p.push(x, y, z);
  const faces = [[0, 1, 2], [0, 2, 3], [0, 3, 5], [3, 4, 5]];
  const ix: number[] = [];
  for (const [a, b, c] of faces) ix.push(a, b, c, a + n, c + n, b + n);
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    ix.push(i, i + n, j, j, i + n, j + n);
  }
  return modelOf(p, ix);
}

const cube = modelOf(
  [-0.5, -0.5, -0.5, 0.5, -0.5, -0.5, 0.5, 0.5, -0.5, -0.5, 0.5, -0.5, -0.5, -0.5, 0.5, 0.5, -0.5, 0.5, 0.5, 0.5, 0.5, -0.5, 0.5, 0.5],
  [0, 2, 1, 0, 3, 2, 4, 5, 6, 4, 6, 7, 0, 1, 5, 0, 5, 4, 2, 3, 7, 2, 7, 6, 1, 2, 6, 1, 6, 5, 0, 4, 7, 0, 7, 3],
);

const SPEC: LiquidSpec = { count: 400, start: 'drop', volume: 0.1, pour: [0, 0], height: 1.6, container: 'none', boxW: 2, boxD: 2, floor: -1, gravity: 9.81, viscosity: 0.02, cohesion: 0.1, fps: 30 };
const feedOf = (set: ColliderSet): ColliderFeed => ({ get: () => set });
function cpu(spec: LiquidSpec, frames: number, set: ColliderSet): LiquidWorld {
  const w = new LiquidWorld(spec);
  for (let f = 0; f < frames; f++) w.step(set, set);
  return w;
}
/** Share of the particles under y = 0 within `r` of the axis, and of all. */
const under = (p: Float32Array, r: number) => {
  let hole = 0, low = 0;
  for (let i = 0; i < p.length; i += 3) {
    if (p[i + 1] > -0.3) continue;
    low++;
    if (Math.hypot(p[i], p[i + 2]) < r) hole++;
  }
  return { low: low / (p.length / 3), hole: hole / (p.length / 3) };
};

describe('liquid on real shapes', () => {
  it('a box-shaped mesh keeps the box collider; a torus gets a shape; past 32 parts the smallest keep boxes', () => {
    const c = collidersFromModels([cube]);
    expect([c.boxes.length, c.shapes]).toEqual([1, undefined]);
    const t = collidersFromModels([torus(0.45, 0.15)]);
    expect([t.boxes.length, t.shapes?.length]).toEqual([0, 1]);
    const twenty = collidersFromModels(Array.from({ length: 20 }, () => torus(0.45, 0.15)));
    expect([twenty.boxes.length, twenty.shapes?.length]).toEqual([0, 20]);
    expect(Math.max(...twenty.shapes![0].field.dims)).toBeLessThan(64);
    // 3 small ones among 32 big ones: the big ones get the shape
    const many = collidersFromModels([torus(0.1, 0.03), ...Array.from({ length: 32 }, () => torus(0.45, 0.15)), torus(0.1, 0.03), torus(0.1, 0.03)]);
    expect([many.boxes.length, many.shapes?.length]).toEqual([3, 32]);
    expect(many.boxes.every((x) => x.half[0] < 0.2)).toBe(true);
    expect(t.sig).not.toBe(c.sig);
    const boxes = collidersFromModels([torus(0.45, 0.15)], false); // Shape of things: Boxes (and liquids saved before it)
    expect([boxes.boxes.length, boxes.shapes]).toEqual([1, undefined]);
    expect(liquid3d.params.thingsShape).toMatchObject({ default: 'real', absent: 'box' });
  });

  it('water falls through the hole of a torus (and not through its box)', () => {
    const set = collidersFromModels([torus(0.45, 0.15)]);
    const p = cpu(SPEC, 45, set).snapshot();
    expect(under(p, 0.32).hole).toBeGreaterThan(0.5);
    const boxed = cpu(SPEC, 30, { boxes: [{ c: [0, 0, 0], ax: [1, 0, 0], ay: [0, 1, 0], az: [0, 0, 1], half: [0.6, 0.15, 0.6] }], caps: [], sig: 'b', ignored: 0 }).snapshot();
    expect(under(boxed, 0.32).hole).toBeLessThan(0.05);
  });

  it('a stretched torus gets its shape, and water falls through its hole', () => {
    const t = torus(0.45, 0.15);
    t.parts[0].matrix = [1.4, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0.8, 0, 0, 0, 0, 1];
    const set = collidersFromModels([t]);
    expect([set.boxes.length, set.shapes?.length, set.shapes![0].size]).toEqual([0, 1, 1]);
    expect(set.shapes![0].field.dims[0]).toBeGreaterThan(set.shapes![0].field.dims[2] * 1.4);
    expect(under(cpu({ ...SPEC, volume: 0.05 }, 45, set).snapshot(), 0.3).hole).toBeGreaterThan(0.5);
  });

  it('a live mesh gets a coarse field of its present shape; a run of many frames re-uses the card memory', async () => {
    const at = (f: number): ColliderSet => {
      const t = torus(0.45, 0.15 + 0.0004 * f);
      t.parts[0].mesh.liveKey = 'live';
      return collidersFromModels([t]);
    };
    const set = at(0);
    expect(set.shapes).toHaveLength(1);
    expect(Math.max(...set.shapes![0].field.dims)).toBeLessThanOrEqual(40);
    expect(at(1).shapes![0].field.key).not.toBe(set.shapes![0].field.key);
    expect(under(cpu(SPEC, 45, set).snapshot(), 0.3).hole).toBeGreaterThan(0.5);
    const run = new LiquidGpuRun({ ...SPEC, device: 'gpu' }, gpu);
    const g = await run.get(150, { get: at });
    expect(under(g, 0.4).hole).toBeGreaterThan(0.4);
    // 150 fields of about 25,000 floats came and went; room for only a few was ever taken
    expect(run.live.fieldRoom).toBeLessThan(5 * set.shapes![0].field.data.length);
    run.dispose();
  }, 100_000);

  it('a coarse live sheet still stops water', () => {
    const n = 8;
    const p: number[] = [], ix: number[] = [];
    for (let j = 0; j <= n; j++) for (let i = 0; i <= n; i++) p.push((i / n) * 2 - 1, 0.013 * Math.sin(i), (j / n) * 2 - 1);
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
      const a = j * (n + 1) + i;
      ix.push(a, a + 1, a + n + 2, a, a + n + 2, a + n + 1);
    }
    const sheet = modelOf(p, ix);
    sheet.parts[0].mesh.liveKey = 'sheet';
    const set = collidersFromModels([sheet]);
    expect(set.shapes![0].field.open).toBe(true);
    const w = cpu({ ...SPEC, volume: 0.05 }, 45, set);
    for (let i = 0; i < w.na; i++) if (Math.abs(w.x[i]) < 0.6 && Math.abs(w.z[i]) < 0.6) expect(w.y[i]).toBeGreaterThan(-0.05);
  });

  it('water does not pass through a thin plate', () => {
    const set = collidersFromModels([lPlate(0.03)]);
    expect(set.shapes).toHaveLength(1);
    const spec = { ...SPEC, pour: [-0.4, -0.4] as [number, number], height: 3.5 };
    const w = new LiquidWorld(spec);
    for (let f = 0; f < 40; f++) {
      w.step(set, set);
      for (let i = 0; i < w.na; i++) {
        // inside the plate's outline, well away from its edges: never under it
        if (w.x[i] < -0.1 && w.x[i] > -0.7 && w.z[i] < -0.1 && w.z[i] > -0.7) expect(w.y[i]).toBeGreaterThan(-0.015);
      }
    }
  });

  it('the graphics card agrees with the processor over a torus, and replays the same', async () => {
    const set = collidersFromModels([torus(0.45, 0.15)]);
    const run = new LiquidGpuRun({ ...SPEC, device: 'gpu' }, gpu);
    const g = await run.get(45, feedOf(set));
    const c = cpu(SPEC, 45, set).snapshot();
    expect(Math.abs(under(g, 0.32).hole - under(c, 0.32).hole)).toBeLessThan(0.15);
    expect(Math.abs(under(g, 0.32).low - under(c, 0.32).low)).toBeLessThan(0.15);
    await run.get(10, feedOf(set));
    expect(Array.from(await run.get(45, feedOf(set)))).toEqual(Array.from(g));
    run.dispose();
  }, 60_000);
});

describe('rain', () => {
  const RAIN: LiquidSpec = { ...SPEC, count: 300, start: 'rain', volume: 0.1, height: 1.5, boxW: 1.6, boxD: 1.2, pour: [0.2, 0] };

  it('is deterministic, still raining at the end, and takes the oldest particle again', async () => {
    const run = new LiquidRun(RAIN);
    const last = await run.get(170);
    const again = await new LiquidRun(RAIN).get(170);
    expect(Array.from(again)).toEqual(Array.from(last));
    expect(last.length).toBe(300 * 3);
    // drops that fell away come again: it is still raining, and some are high up and new, and some drops are high up and new
    let high = 0;
    let maxX = -9, minX = 9;
    for (let i = 0; i < last.length; i += 3) {
      if (last[i + 1] > 0) high++;
      maxX = Math.max(maxX, last[i]);
      minX = Math.min(minX, last[i]);
    }
    expect(high).toBeGreaterThan(5);
    expect(maxX - minX).toBeGreaterThan(1.1);
    expect(maxX).toBeLessThan(0.2 + 0.8 + 0.2);
  });

  it('the graphics card rains the same drops, and scrubbing back gives the same frames', async () => {
    const run = new LiquidGpuRun({ ...RAIN, device: 'gpu' }, gpu);
    const at100 = Array.from(await run.get(100));
    const at40 = Array.from(await run.get(40));
    expect(Array.from(await run.get(100))).toEqual(at100);
    const fresh = new LiquidGpuRun({ ...RAIN, device: 'gpu' }, gpu);
    expect(Array.from(await fresh.get(40))).toEqual(at40);
    const c = await new LiquidRun(RAIN).get(100);
    expect(c.length).toBe(at100.length);
    const meanY = (p: ArrayLike<number>) => Array.from({ length: p.length / 3 }, (_, i) => p[i * 3 + 1]).reduce((a, b) => a + b, 0) / (p.length / 3);
    expect(Math.abs(meanY(c) - meanY(at100))).toBeLessThan(0.6);
    run.dispose();
    fresh.dispose();
  }, 60_000);
});

describe('small fast drops', () => {
  const RAIN: LiquidSpec = { ...SPEC, count: 1500, start: 'rain', volume: 0, height: 2, boxW: 1.45, boxD: 1.45, pour: [-0.1, -0.1] };

  it('keep one small size whatever the amount and quality, and the streaks come after the drops', () => {
    for (const [count, flow] of [[1500, 0.2], [30000, 3]]) expect(new LiquidWorld({ ...RAIN, count, flow }).d).toBeCloseTo(RAIN_DROP * 1.45, 6);
    const w = new LiquidWorld(RAIN);
    for (let f = 0; f < 20; f++) w.step();
    expect(w.na).toBe(Math.min(w.cap, rainBorn(RAIN, w.cap, 20)));
    const cur = Float32Array.from([0, 1, 0, 1, 0, 0]);
    const args = { cur, prev: Float32Array.from([0, 1.1, 0, 1, 0, 0]), spacing: 0.016, frameSeconds: 1 / 30, bornBefore: 2, born: 2, cap: 100, birth: [0, -3, 0] as const, lowest: -1 };
    const out = rainStreaks(args);
    // the first falls at 3 units a second: a streak from it upwards (1/40 s long), not part of the surface; the second rests
    expect(Array.from(out.drops)).toEqual([1, 0, 0]);
    expect(out.streaks.length).toBe(6);
    expect(out.streaks[4] - out.streaks[1]).toBeCloseTo(3 / 40, 6);
  });

  it('rest as lone beads unless crowded into a pool', () => {
    // a 3 x 3 x 3 block (more than 9 neighbours in its middle) between two lone drops
    const block = Array.from({ length: 27 }, (_, i) => [i % 3, Math.floor(i / 3) % 3, Math.floor(i / 9)]).flat();
    const drops = Float32Array.from([50, 0, 0, ...block, -50, 0, 0]);
    const ids = Uint32Array.from({ length: 29 }, (_, i) => i * 3);
    const { beads, pool } = splitBeads(drops, ids, 1);
    expect(beads.length / 4 + pool.length / 3).toBe(drops.length / 3);
    expect(Array.from(beads.slice(0, 3))).toEqual([50, 0, 0]);
    expect(Array.from(beads.slice(-4, -1))).toEqual([-50, 0, 0]);
    // the block's middle drop is pooled
    expect(pool.join()).toContain('1,1,1');
    // a bead keeps its size when others come and go
    expect(splitBeads(drops.slice(-3), ids.slice(-1), 1).beads[3]).toBe(beads[beads.length - 1]);
    expect(splitBeads(drops, ids, 1)).toEqual({ beads, pool });
    expect(splitBeads(new Float32Array(0), new Uint32Array(0), 1).beads.length).toBe(0);
  });

  it('are held near the thing only, never at the empty edge of its distance field', () => {
    const set = collidersFromModels([lPlate(0.03)]);
    const col = new Float32Array(PACK_FLOATS);
    const [boxes, caps, shapes] = packColliders(null, set, 1, 1, col);
    const n = { boxes, caps, bodies: 0, shapes, fields: set.shapes!.map((x) => x.field) };
    const margin = 0.75 * RAIN_DROP * 1.45;
    const hit = new Float64Array(7);
    let touched = 0;
    // over the plate, and over the corner the L leaves empty
    for (const [x, z] of [[-0.4, -0.4], [0.5, 0.5]])
      for (let y = 0.016; y < 0.4; y += 0.002) {
        if (!contactVelocity(col, n, margin, x, y, z, hit, RAIN_REACH)) continue;
        touched++;
        expect(x).toBe(-0.4);
        expect(y - 0.015).toBeLessThan(RAIN_REACH * margin + 0.004);
      }
    expect(touched).toBeGreaterThan(3);
  });

  it('are drawn half sunk into what they rest on, and where they are when there is nothing', () => {
    const set = collidersFromModels([lPlate(0.03)]);
    const d = RAIN_DROP * 1.45;
    const drops = Float32Array.from([-0.4, 0.015 + 0.75 * d, -0.4, 0.5, 0.3, 0.5]);
    const out = sitOn(drops, set, d);
    expect(out[1]).toBeGreaterThan(0.01);
    expect(out[1]).toBeLessThan(0.015 + 0.4 * d);
    expect(Array.from(out.slice(3))).toEqual(Array.from(drops.slice(3)));
  });

  it('do not pass through a thin plate', () => {
    const set = collidersFromModels([lPlate(0.03)]);
    const w = new LiquidWorld(RAIN);
    for (let f = 0; f < 45; f++) {
      w.step(set, set);
      for (let i = 0; i < w.na; i++) if (w.x[i] < -0.1 && w.x[i] > -0.7 && w.z[i] < -0.1 && w.z[i] > -0.7) expect(w.y[i]).toBeGreaterThan(-0.015);
    }
  });

  it('are stopped by a 0.028 thick pipe in one long step', () => {
    const set = collidersFromModels([torus(0.45, 0.014)]);
    const col = new Float32Array(PACK_FLOATS);
    packColliders(set, set, 1, 1 / 30, col);
    const margin = 0.75 * RAIN_DROP * 1.45;
    const counts = { boxes: 0, caps: 0, bodies: 0, shapes: 1, fields: set.shapes!.map((x) => x.field) };
    for (const off of [-0.01, 0, 0.01])
      for (const from of [0.05, 0.3]) {
        const p = Float64Array.from([0.45 + off, from - 0.4, 0]);
        sweepShapes(col, counts, margin, 0.45 + off, from, 0, p);
        expect(Math.hypot(p[0] - 0.45, p[1])).toBeGreaterThan(0.014);
        if (off === 0) expect(p[1]).toBeGreaterThan(0);
      }
  });
});

describe('slanted rain', () => {
  const RAIN: LiquidSpec = { ...SPEC, count: 1500, start: 'rain', volume: 0, height: 2, boxW: 1.4, boxD: 1.4 };
  /** A thin upright plate facing the viewer (in the x y plane), y -1 .. 0.4. */
  const plate = modelOf(
    [-0.6, -1, -0.02, 0.6, -1, -0.02, 0.6, 0.4, -0.02, -0.6, 0.4, -0.02, -0.6, -1, 0.02, 0.6, -1, 0.02, 0.6, 0.4, 0.02, -0.6, 0.4, 0.02],
    [0, 2, 1, 0, 3, 2, 4, 5, 6, 4, 6, 7, 0, 1, 5, 0, 5, 4, 2, 3, 7, 2, 7, 6, 1, 2, 6, 1, 6, 5, 0, 4, 7, 0, 7, 3],
  );
  const onFace = (w: LiquidWorld) => Array.from({ length: w.na }, (_, i) => i).filter((i) => w.z[i] < -0.02 && w.z[i] > -0.08 && Math.abs(w.x[i]) < 0.55 && w.y[i] > -0.9 && w.y[i] < 0.35);

  it('keeps its lean while it falls', () => {
    const w = new LiquidWorld({ ...RAIN, slant: 30, slantDir: 90 });
    for (let f = 0; f < 20; f++) w.step();
    const v = w.velocities();
    let n = 0;
    for (let i = 0; i < w.na; i++) {
      if (v[i * 3 + 1] > -3) continue;
      n++;
      expect(Math.abs(Math.atan2(v[i * 3], -v[i * 3 + 1]) * (180 / Math.PI) - 30)).toBeLessThan(3);
    }
    expect(n).toBeGreaterThan(100);
  });

  it('beads on an upright plate and runs down it slowly', () => {
    const set = collidersFromModels([plate]);
    const w = new LiquidWorld({ ...RAIN, slant: 25 });
    for (let f = 0; f < 60; f++) w.step(set, set);
    const before = onFace(w);
    expect(before.length).toBeGreaterThan(30);
    const y = before.map((i) => w.y[i]);
    for (let f = 0; f < 15; f++) w.step(set, set);
    const moved = before.map((i, k) => (y[k] - w.y[i]) / 0.5).filter((s) => s > -0.5 && s < 1).sort((a, b) => a - b);
    const mid = moved[Math.floor(moved.length / 2)];
    expect(mid).toBeGreaterThan(0.05);
    expect(mid).toBeLessThan(0.5);
  }, 60_000);

  it('the graphics card does the same, and replays it', async () => {
    const set = collidersFromModels([plate]);
    const spec: LiquidSpec = { ...RAIN, slant: 25 };
    const run = new LiquidGpuRun({ ...spec, device: 'gpu' }, gpu);
    const g = await run.get(75, feedOf(set));
    const c = cpu(spec, 75, set);
    const face = (p: Float32Array) => {
      let n = 0;
      for (let i = 0; i < p.length; i += 3) if (p[i + 2] < -0.02 && p[i + 2] > -0.08 && Math.abs(p[i]) < 0.55 && p[i + 1] > -0.9 && p[i + 1] < 0.35) n++;
      return n;
    };
    expect(face(g) / face(c.snapshot())).toBeGreaterThan(0.6);
    expect(face(g) / face(c.snapshot())).toBeLessThan(1.6);
    await run.get(10, feedOf(set));
    expect(Array.from(await run.get(75, feedOf(set)))).toEqual(Array.from(g));
    run.dispose();
  }, 100_000);
});

describe('the other Starts', () => {
  // rain has its own rules (streaks, wind, running down): none of them may change a pour, a blob or a dam break
  it('give the same particles as before, to the byte', () => {
    const sha = (p: Float32Array) => createHash('sha1').update(Buffer.from(p.buffer, p.byteOffset, p.byteLength)).digest('hex').slice(0, 12);
    const spec: LiquidSpec = { count: 600, start: 'pour', volume: 1, pour: [0, 0], height: 1.6, container: 'box', boxW: 2, boxD: 2, floor: -1, gravity: 9.81, viscosity: 0.02, cohesion: 0.1, fps: 30 };
    const got = (['pour', 'drop', 'dam'] as const).map((start) => {
      const w = new LiquidWorld({ ...spec, start });
      for (let f = 0; f < 30; f++) w.step();
      return sha(w.snapshot());
    });
    expect(got).toEqual(['a49d92b637fb', 'cd11ca15b6b4', '6e09893744cf']);
  });
});
