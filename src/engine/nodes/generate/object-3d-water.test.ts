import { expect, it } from 'vitest';
import { addNode, connect, createGraph } from '../../graph';
import { harness } from '../../testing';
import type { GraphDoc, ImageValue, WaterSplash, WaterValue } from '../../types';

let shared: ReturnType<typeof harness> | null = null;
const H = () => (shared ??= harness());
const project = { width: 128, height: 96, fps: 10, duration: 4, loop: true };
type Px = { data: Uint8ClampedArray; width: number; height: number };

/** The Water the Water Surface node hands out (a calm lake: no waves, so the surface is exactly at the level). */
async function lake(splash?: WaterSplash): Promise<WaterValue> {
  const t = await H();
  const out = await t.run('water-surface', { preset: 'lake', waveHeight: 0, speed: 0 }, {}, { project });
  const w = out.water as WaterValue;
  return splash ? { ...w, splash } : w;
}
/** A red ball at height `y`, in `water` (or none). */
async function ball(y: number, water: WaterValue | null): Promise<Px> {
  const t = await H();
  const out = await t.run('object-3d', { shape: 'sphere', rotX: 0, rotY: 0, rotZ: 0, spinY: 0, baseColor: [1, 0.2, 0.2, 1], scale: 0.5, posY: y }, water ? { water: water as never } : {}, { project });
  return t.pixels(out.image as ImageValue);
}
const rowsOf = (px: Px) => {
  const rows: number[] = [];
  for (let y = 0; y < px.height; y++) for (let x = 0; x < px.width; x++) if (px.data[(y * px.width + x) * 4 + 3] > 200) { rows.push(y); break; }
  return rows;
};
const meanAt = (px: Px, y: number) => {
  let s = [0, 0, 0], n = 0;
  for (let x = 0; x < px.width; x++) { const i = (y * px.width + x) * 4; if (px.data[i + 3] > 200) { s = s.map((v, k) => v + px.data[i + k]); n++; } }
  return s.map((v) => v / Math.max(1, n));
};
const alphaSum = (px: Px) => {
  let s = 0;
  for (let i = 3; i < px.data.length; i += 4) s += px.data[i];
  return s;
};

it('the part of the object under the waterline looks under water, the part above does not', async () => {
  const w = await lake();
  const dry = await ball(-1, null);
  const wet = await ball(-1, w);
  const rows = rowsOf(dry);
  const span = rows[rows.length - 1] - rows[0];
  const top = rows[0] + Math.round(span * 0.12);
  const bot = rows[0] + Math.round(span * 0.88);
  const diff = (y: number) => meanAt(dry, y).reduce((a, v, k) => a + Math.abs(v - meanAt(wet, y)[k]), 0);
  expect(diff(bot)).toBeGreaterThan(60);
  expect(diff(top)).toBeLessThan(diff(bot) / 3);
  // the red ball turns blue-green below the line
  expect(meanAt(wet, bot)[0]).toBeLessThan(meanAt(dry, bot)[0] * 0.7);
  expect(meanAt(wet, bot)[2]).toBeGreaterThan(meanAt(dry, bot)[2]);
});

it('a ball well above the water is not changed by it', async () => {
  const w = await lake();
  const dry = await ball(2.5, null);
  const wet = await ball(2.5, w);
  expect(Array.from(wet.data)).toEqual(Array.from(dry.data));
});

it('a splash draws foam rings on the water around the object while it lasts, and nothing before or after', async () => {
  const w = await lake();
  const none = await ball(1.0, w);
  const young = await ball(1.0, await lake({ t: 0.5, strength: 1, at: [0, 0] }));
  const old = await ball(1.0, await lake({ t: 3, strength: 1, at: [0, 0] }));
  const before = await ball(1.0, await lake({ t: null, strength: 0, at: [0, 0] }));
  expect(alphaSum(young)).toBeGreaterThan(alphaSum(none) * 1.02);
  expect(Array.from(old.data)).toEqual(Array.from(none.data));
  expect(Array.from(before.data)).toEqual(Array.from(none.data));
});

it('Physics carries the water to the object: a falling ball ends up under the line, bluer than the same ball dry', async () => {
  const t = await H();
  let g: GraphDoc = createGraph('t');
  g.project = { ...g.project, ...project };
  const obj = addNode(g, t.registry, 'object-3d', { x: 0, y: 0 }, { shape: 'sphere', rotX: 0, rotY: 0, rotZ: 0, spinY: 0, baseColor: [1, 0.2, 0.2, 1], scale: 0.5 });
  g = obj.graph;
  const ph = addNode(g, t.registry, 'physics', { x: 0, y: 0 }, { bodies: [{ shape: 'sphere', size: [0.95, 1, 1], pos: [0, 1.2, 0] }], floor: 'auto' });
  g = ph.graph;
  g = connect(g, t.registry, { node: ph.node.id, port: 'motion1' }, { node: obj.node.id, port: 'xform@motion' });
  const wn = addNode(g, t.registry, 'water-surface', { x: 0, y: 0 }, { preset: 'lake', speed: 0, waveHeight: 0 });
  g = connect(wn.graph, t.registry, { node: wn.node.id, port: 'water' }, { node: ph.node.id, port: 'water' });
  const px = await t.pixels((await t.evalGraph(g, obj.node.id, { seconds: 3.5 })) as ImageValue);
  // later the ball floats, half under the level -1: its lower part is not red any more
  const rows = rowsOf(px);
  expect(rows.length).toBeGreaterThan(10);
  const bot = rows[0] + Math.round((rows[rows.length - 1] - rows[0]) * 0.85);
  const c = meanAt(px, bot);
  expect(c[2]).toBeGreaterThan(c[0]);
});

it('splash droplets and bubbles are live a few frames after the impact and gone later (a pure function of the touch time)', async () => {
  const { waterObjectUniforms, SPLASH_FX_LIFE, DROPLET_LIFE } = await import('../../lib/gen-water-object');
  const base = { kind: 'water', waves: { height: 0.3, size: 7, choppy: 0.5, windDeg: 0, speed: 1 }, phase: 0, level: -1, endless: true, half: 6, center: [0, 0], deep: [0, 0, 1], shallow: [0, 1, 1], foamColor: [1, 1, 1], clarity: 0.5, foam: 0.5 } as unknown as WaterValue;
  const at = (t: number | null, sinks = true) => waterObjectUniforms({ ...base, splash: { t, strength: 0.8, at: [0, 0], sinks } });
  expect((at(0.2).wSplash as number[])[2]).toBeCloseTo(0.2);
  expect(at(0.2).wSink).toBe(1);
  expect(DROPLET_LIFE).toBeLessThan(SPLASH_FX_LIFE);
  expect((at(SPLASH_FX_LIFE + 0.1).wSplash as number[])[2]).toBe(-1);
  expect(at(0.2, false).wSink).toBe(0);
  expect((at(null).wSplash as number[])[2]).toBe(-1);
  // same inputs, same numbers (scrubbing and export match)
  expect(at(0.5)).toEqual(at(0.5));
});
