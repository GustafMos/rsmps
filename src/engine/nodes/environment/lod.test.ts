import { expect, it } from 'vitest';
import { harness, type Harness } from '../../testing';
import { copiesOf, detailLevels, placeholderTree, plantsOf, type Placement } from '../../lib/environment/scatter-terrain';
import type { ImageValue, ModelPart, ModelValue, TerrainValue } from '../../types';
import scatter from './scatter-terrain.node';

let shared: Promise<Harness> | null = null;
const H = () => (shared ??= harness());
const project = { width: 160, height: 160, fps: 24, duration: 4, loop: false };
const tris = (parts: readonly ModelPart[]) => parts.reduce((s, q) => s + q.mesh.triangleCount, 0);

async function growTree(params: Record<string, unknown> = {}, seconds = 1): Promise<ModelValue> {
  const t = await H();
  const out = await t.run('tree', params, {}, { project, seconds });
  return out.model as ModelValue;
}

it('Tree: its 3D Model carries a medium and a far version of every part, lighter but the same size', async () => {
  const m = await growTree({});
  expect(m.parts).toHaveLength(2);
  for (const q of m.parts) {
    expect(q.lod).toHaveLength(2);
    const [mid, far] = q.lod!;
    expect(mid.triangleCount).toBeLessThan(q.mesh.triangleCount * 0.6);
    expect(far.triangleCount).toBeLessThan(mid.triangleCount);
    // the crown keeps its size; the far trunk and branches lose only their thinnest outer twigs
    const slack = q.mesh.materials[0].alphaMode === 'mask' ? 0.6 : 2;
    for (const l of q.lod!) for (let k = 0; k < 3; k++) {
      expect(Math.abs(l.bounds.max[k] - q.mesh.bounds.max[k])).toBeLessThan(slack);
      expect(Math.abs(l.bounds.min[k] - q.mesh.bounds.min[k])).toBeLessThan(slack);
    }
    expect(far.materials[0].alphaMode).toBe(q.mesh.materials[0].alphaMode);
  }
  const full = tris(m.parts);
  const mid = m.parts.reduce((s, q) => s + q.lod![0].triangleCount, 0);
  const far = m.parts.reduce((s, q) => s + q.lod![1].triangleCount, 0);
  expect(mid).toBeLessThan(full * 0.5);
  expect(far).toBeLessThan(full * 0.2);
});

it('Tree: the lighter versions sway with the wind, and every other kind has them too', async () => {
  const a = await growTree({ wind: 5 }, 0.3);
  const b = await growTree({ wind: 5 }, 0.9);
  const lod = (m: ModelValue) => m.parts[1].lod![1].positions;
  expect(lod(a)).not.toEqual(lod(b));
  expect(lod(a)).toHaveLength(lod(b).length);
  for (const kind of ['pine', 'birch', 'ash', 'bush', 'bare']) {
    const m = await growTree({ kind });
    expect(m.parts[0].lod).toHaveLength(2);
    expect(m.parts.reduce((s, q) => s + q.lod![1].triangleCount, 0)).toBeLessThan(tris(m.parts) * 0.5);
  }
});

const plantOf = (lod?: boolean): ReturnType<typeof plantsOf> => {
  const base = placeholderTree();
  const light = { ...base.mesh, triangleCount: 2 };
  const heavy = { ...base.mesh, triangleCount: 1 };
  return plantsOf([{ parts: [{ ...base, ...(lod ? { lod: [light, heavy] } : {}) }] }]);
};
const places = (n: number): Placement[] => Array.from({ length: n }, (_, i) => ({ x: i, y: 0, z: 0, scale: 1, yaw: 0, normal: [0, 1, 0], plant: 0, tint: [1, 1, 1] }));

it('Scatter on Terrain: by copy count, Balanced is Full up to 20, Medium up to 150, then Far; Full never changes; Fast goes lighter sooner', () => {
  const plants = plantOf(true);
  const lv = (mode: 'full' | 'balanced' | 'fast', n: number) => [...new Set(detailLevels(mode, places(n), plants))];
  expect(lv('balanced', 20)).toEqual([0]);
  expect(lv('balanced', 21)).toEqual([1]);
  expect(lv('balanced', 150)).toEqual([1]);
  expect(lv('balanced', 151)).toEqual([2]);
  expect(lv('fast', 21)).toEqual([1]);
  expect(lv('fast', 61)).toEqual([2]);
  expect(lv('full', 500)).toEqual([0]);
  expect(detailLevels('balanced', places(80), plants)).toEqual(detailLevels('balanced', places(80), plants));
});

it('Scatter on Terrain: by size in the picture when the camera is known', () => {
  const plants = plantOf(true); // 1 unit tall
  const cam = (d: number) => ({ projection: 'perspective' as const, position: [0, 0, d] as const, fov: 40, orthoSize: 2, pixelsHigh: 360 });
  const at = (d: number) => detailLevels('balanced', [{ ...places(1)[0], x: 0 }], plants, cam(d))[0];
  expect(at(1.2)).toBe(0); // about 400 px
  expect(at(5)).toBe(1); // about 100 px
  expect(at(30)).toBe(2); // about 16 px
  expect(detailLevels('balanced', places(1), plants, { projection: 'orthographic', position: [0, 0, 5], fov: 30, orthoSize: 4, pixelsHigh: 360 })[0]).toBe(1);
});

it('copiesOf: picks the lighter mesh, shares it between copies, leaves no lod; models with no lod come out exactly as before', () => {
  const withLod = plantOf(true);
  const none = plantOf(false);
  const pl = places(3);
  const same = copiesOf(pl, none, 0.2, 0.15);
  expect(copiesOf(pl, none, 0.2, 0.15, [2, 1, 0])).toEqual(same);
  const out = copiesOf(pl, withLod, 0.2, 0.15, [1, 1, 0]);
  expect(out[0].mesh.triangleCount).toBe(2);
  expect(out[0].mesh).toBe(out[1].mesh);
  expect(out[2].mesh).toBe(withLod[0].parts[0].mesh);
  expect(out.every((q) => q.lod === undefined)).toBe(true);
  expect(copiesOf(pl, withLod, 0.2, 0.15)[0].mesh).toBe(withLod[0].parts[0].mesh);
});

it('Scatter on Terrain: the setting defaults to Balanced and is a plain-words dropdown', async () => {
  expect(scatter.params.detailFar).toMatchObject({ default: 'balanced', label: 'Detail far away' });
  const t = await H();
  const img = t.gpu.pass({ label: 'flat', size: { width: 64, height: 64, unit: 1 }, format: 'rgba16float', wgsl: 'fn fx(uv: vec2f, px: vec2f) -> vec4f { return vec4f(0.5, 0.0, 0.0, 0.0); }' });
  t.gpu.retain(img.texture);
  const terrain: TerrainValue = { kind: 'terrain', texture: img.texture, size: 64 };
  const tree = await growTree({});
  const run = (p: Record<string, unknown>) => t.run('scatter-terrain', { count: 60, ...p }, { terrain, models: [tree] } as never, { project: { width: 64, height: 64 }, seconds: 0 });
  const balanced = (await run({})).model as ModelValue;
  const full = (await run({ detailFar: 'full' })).model as ModelValue;
  expect(balanced.parts.length).toBe(full.parts.length);
  expect(tris(balanced.parts)).toBeLessThan(tris(full.parts) * 0.5);
  expect(full.parts[0].mesh).toBe(tree.parts[0].mesh);
  expect(balanced.parts.every((q) => q.lod === undefined)).toBe(true);
  expect(balanced.parts.map((q) => q.matrix)).toEqual(full.parts.map((q) => q.matrix));
  void ({} as ImageValue);
});
