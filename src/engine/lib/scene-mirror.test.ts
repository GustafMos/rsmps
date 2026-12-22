import { expect, it } from 'vitest';
import { createGraph } from '../graph';
import { harness } from '../testing';
import { findMirror, mirroredCamera } from './scene-mirror';
import { seaDetail } from './water-mesh';
import type { CameraValue, Edge, GraphDoc, ImageValue, ModelPart, NodeInstance } from '../types';

const T = { timeout: 180_000 };
const part = (roughness: number, extra: Partial<ModelPart> = {}) => ({ material: { model: 'pbr', a: [roughness, 0, 0, 1], maps: {} }, ...extra }) as unknown as ModelPart;
const boxes = new Map<ModelPart, { min: number[]; max: number[] }>();
const at = (q: ModelPart, min: number[], max: number[]) => (boxes.set(q, { min, max }), q);
const boxOf = (q: ModelPart) => boxes.get(q)!;

it('only a flat glossy surface mirrors, the largest one, about its top (a sea about its calm level)', () => {
  const floor = at(part(0.2), [-5, -1.1, -5], [5, -1, 5]);
  const rough = at(part(0.8), [-9, -2, -9], [9, -1.9, 9]);
  const block = at(part(0.1), [-6, -3, -6], [6, 3, 6]);
  const table = at(part(0.1), [0, 0, 0], [1, 0.02, 1]);
  const m = findMirror([rough, floor, block, table], boxOf)!;
  expect(m.height).toBe(-1);
  expect([...m.members]).toEqual([floor]);
  expect(findMirror([rough, block], boxOf)).toBeNull();
  const sea = at(part(0.05, { sea: { ripples: 0, size: 1, windDeg: 0, phase: 0, cycles: 0 } }), [-20, -1.4, -20], [20, -0.6, 20]);
  expect(findMirror([sea], boxOf)!.height).toBeCloseTo(-1);
  const cam = { position: [0, 1, -4], target: [0, -1, 0], roll: 3, shift: [0.1, 0.2] } as unknown as CameraValue;
  expect(mirroredCamera(cam, -1)).toMatchObject({ position: [0, -3, -4], target: [0, -1, 0], roll: -3, shift: [0.1, -0.2] });
});

const node = (id: string, type: string, params: Record<string, unknown> = {}): NodeInstance => ({ id, type, x: 0, y: 0, params });
const wire = (n: number, from: string, fp: string, to: string, tp: string): Edge => ({ id: `e${n}`, from: { node: from, port: fp }, to: { node: to, port: tp } });

it('a red ball shows in a glossy floor with Reflections on, not with it off; saved scenes have it off', async () => {
  const t = await harness();
  const base = createGraph('t');
  const doc = (reflections: string, roughness: number): GraphDoc => ({
    ...base,
    project: { ...base.project, width: 96, height: 96, loop: false },
    nodes: [
      node('m', 'material', { model: 'plastic', baseColor: [0.05, 0.05, 0.05, 1], roughness }),
      node('f', 'object-3d', { shape: 'cube', objectScale: 1, stretchX: 6, stretchY: 0.05, stretchZ: 6, rotX: 0, rotY: 0, rotZ: 0, posY: -0.05 }),
      node('b', 'object-3d', { shape: 'sphere', objectScale: 0.8, colorMode: 'override', baseColor: [1, 0, 0, 1], posY: 0.8 }),
      node('k', 'camera', { rig: 'orbit', projection: 'perspective', fov: 40, elevation: 18, azimuth: 0, distance: 7 }),
      node('s', 'scene-3d', { ambient: 0.6, specular: 0, reflections, antialiasing: 'fast' }),
    ],
    edges: [wire(1, 'm', 'material', 'f', 'material'), wire(2, 'f', 'model', 's', 'models'), wire(3, 'b', 'model', 's', 'models'), wire(4, 'k', 'camera', 's', 'camera')],
  });
  const reddish = async (g: GraphDoc) => {
    const p = await t.pixels((await t.evalGraph(g, 's', { port: 'image' })) as ImageValue);
    let n = 0;
    for (let i = 0; i < p.data.length; i += 4) if (p.data[i] > p.data[i + 1] * 2 && p.data[i] > 40) n++;
    return n;
  };
  const off = await reddish(doc('off', 0.1));
  expect(await reddish(doc('floor', 0.1))).toBeGreaterThan(off * 1.2);
  expect(await reddish(doc('floor', 0.9))).toBe(await reddish(doc('off', 0.9)));
}, T.timeout);

it('a sea asks for ripples only when they are set, and they loop with whole cycles', () => {
  const waves = { height: 0.1, size: 2, choppy: 0.5, windDeg: 30, speed: 1 };
  expect(seaDetail({ waves, speed: 1, phase: 0 }).ripples).toBe(0);
  const d = seaDetail({ waves, ripples: 0.5, speed: 1, phase: 0 });
  expect(d.size).toBeCloseTo(0.32);
  expect(Number.isInteger(d.cycles) && d.cycles >= 1).toBe(true);
});
