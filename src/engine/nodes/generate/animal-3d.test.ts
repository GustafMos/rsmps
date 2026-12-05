import { expect, it } from 'vitest';
import { harness } from '../../testing';
import { AP } from '../../lib/animal-retarget';
import type { AnimalOne, AnimalValue } from '../../types';

let shared: ReturnType<typeof harness> | null = null;
const H = () => (shared ??= harness());
const project = { width: 160, height: 120, fps: 10, duration: 2, loop: false };

function cat(): AnimalOne {
  const pts: [number, number][] = Array.from({ length: 17 }, () => [0.5, 0.5]);
  const set = (i: number, x: number, y: number) => (pts[i] = [x, y]);
  set(AP.lEye, 0.78, 0.3); set(AP.rEye, 0.79, 0.3); set(AP.nose, 0.85, 0.34); set(AP.neck, 0.72, 0.32); set(AP.tail, 0.2, 0.35);
  set(AP.lSh, 0.66, 0.4); set(AP.lEl, 0.66, 0.6); set(AP.lFp, 0.67, 0.8); set(AP.rSh, 0.68, 0.4); set(AP.rEl, 0.8, 0.5); set(AP.rFp, 0.9, 0.7);
  set(AP.lHip, 0.26, 0.4); set(AP.lKnee, 0.26, 0.6); set(AP.lBp, 0.27, 0.8); set(AP.rHip, 0.28, 0.4); set(AP.rKnee, 0.28, 0.6); set(AP.rBp, 0.29, 0.8);
  return { points: pts, scores: pts.map(() => 0.9), box: [0.1, 0.2, 0.9, 0.85], score: 0.9, aspect: 4 / 3 };
}
const wire = (a: AnimalOne[]): AnimalValue => ({ kind: 'animal', animals: a });

async function render(params: Record<string, unknown>, inputs: Record<string, unknown> = {}, seconds = 0) {
  const t = await H();
  const out = await t.run('animal-3d', { shading: 'unlit', ...params }, inputs as never, { project, seconds });
  return t.pixels(out.image as never);
}
const filled = (px: { data: Uint8ClampedArray }) => {
  let n = 0;
  for (let i = 3; i < px.data.length; i += 4) if (px.data[i] > 128) n++;
  return n;
};
const diff = (a: Uint8ClampedArray, b: Uint8ClampedArray) => {
  let n = 0;
  for (let i = 0; i < a.length; i += 4) if (Math.abs(a[i] - b[i]) + Math.abs(a[i + 1] - b[i + 1]) + Math.abs(a[i + 2] - b[i + 2]) > 40) n++;
  return n;
};

it('is registered as a generate node with an animal input and image + model outputs', async () => {
  const t = await H();
  const def = t.registry.get('animal-3d')!;
  expect(def.category).toBe('generate');
  expect(def.inputs.animal.type).toBe('animal');
  expect(Object.keys(def.outputs)).toEqual(['image', 'model']);
  const pose = t.registry.get('animal-pose')!;
  expect(Object.keys(pose.outputs)[0]).toBe('animal');
  expect(pose.outputs.animal.type).toBe('animal');
  expect(pose.outputs.regions.type).toBe('regions');
  expect(def.summary?.({ kind: 'cat', which: 1 } as never, new Set())).toMatch(/^Cat, walking\. Wire Animal pose/);
  expect(def.summary?.({ kind: 'dog', which: 2 } as never, new Set(['animal']))).toBe('Dog, copying animal 2');
});

it('shows an animal at once with nothing wired, and it walks by itself over time', async () => {
  const a = await render({}, {}, 0);
  const b = await render({}, {}, 0.3);
  expect(filled(a)).toBeGreaterThan(800);
  expect(diff(a.data, b.data)).toBeGreaterThan(10);
  const again = await render({}, {}, 0);
  expect(diff(a.data, again.data)).toBe(0); // the same moment gives the same picture
});

it('copies a wired animal pose, and a cat and a dog look different', async () => {
  const rest = await render({}, { animal: wire([]) });
  const raised = await render({}, { animal: wire([cat()]) });
  expect(diff(rest.data, raised.data)).toBeGreaterThan(20);
  const dog = await render({ kind: 'dog' }, { animal: wire([]) });
  expect(diff(rest.data, dog.data)).toBeGreaterThan(50);
  // time does not matter once a pose is wired
  const later = await render({}, { animal: wire([cat()]) }, 0.7);
  expect(diff(raised.data, later.data)).toBe(0);
});

it('gives a 3D Model when asked', async () => {
  const t = await H();
  const out = await t.run('animal-3d', {}, {}, { project, wants: ['model'] } as never);
  expect((out.model as { parts: unknown[] }).parts.length).toBe(1);
});
