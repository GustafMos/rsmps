import { expect, it } from 'vitest';
import { harness, type Harness } from '../../testing';
import { readHeights } from '../../lib/terrain-testutil';
import { placeholderTree, placementMatrix, plantsOf } from '../../lib/environment/scatter-terrain';
import { gridFrom, landHeight, landOf } from '../../lib/environment/terrain-mesh';
import type { ImageValue, ModelPart, ModelValue, TerrainValue } from '../../types';

let shared: Promise<Harness> | null = null;
const H = () => (shared ??= harness());

async function makeTerrain(kind: 'cone' | 'flat' | 'ramp', size = 128): Promise<TerrainValue> {
  const t = await H();
  const body = { cone: 'let d = length(uv - vec2f(0.5)); h = pow(max(0.0, 1.0 - d / 0.44), 1.3);', flat: 'h = 0.5;', ramp: 'h = uv.x;' }[kind];
  const img: ImageValue = t.gpu.pass({
    label: 'test terrain',
    size: { width: size, height: size, unit: 1 },
    format: 'rgba16float',
    wgsl: `fn fx(uv: vec2f, px: vec2f) -> vec4f { var h = 0.0; ${body} return vec4f(h, 0.0, 0.0, 0.0); }`,
  });
  t.gpu.retain(img.texture);
  return { kind: 'terrain', texture: img.texture, size };
}
const run = async (type: string, params: Record<string, unknown>, inputs: Record<string, unknown>, project = { width: 96, height: 96 }) => {
  const t = await H();
  return t.run(type, params, inputs as never, { project, seconds: 0 });
};
const px = async (img: unknown) => (await H()).pixels(img as ImageValue);

it('Terrain to 3D Model: a real mesh that lines up with Terrain 3D (size, height, base)', async () => {
  const t = await H();
  const cone = await makeTerrain('cone', 128);
  const out = await run('terrain-model', { detail: '64' }, { terrain: cone });
  const m = out.model as ModelValue;
  expect(m.kind).toBe('model');
  const mesh = m.parts[0].mesh;
  expect(mesh.vertexCount).toBe(65 * 65);
  expect(mesh.triangleCount).toBe(2 * 64 * 64);
  expect(mesh.bounds.min[0]).toBeCloseTo(-3, 4);
  expect(mesh.bounds.max[2]).toBeCloseTo(3, 4);
  expect(mesh.bounds.min[1]).toBeCloseTo(-1.5, 2); // the lowest ground at Terrain 3D's base
  const heights = await readHeights(t, cone);
  expect(mesh.bounds.max[1]).toBeCloseTo(-1.5 + 1.5 * heights.max, 1);
  // the middle vertex is the peak
  const mid = (32 * 65 + 32) * 3;
  expect(mesh.positions[mid + 1]).toBeGreaterThan(-0.2);
  // the picture: land seen from outside
  const p = await px(out.image);
  let solid = 0;
  for (let i = 3; i < p.data.length; i += 4) if (p.data[i] > 200) solid++;
  expect(solid).toBeGreaterThan(800);
});

it('Terrain to 3D Model: a wired picture is draped (a part material), Height scales the land', async () => {
  const t = await H();
  const cone = await makeTerrain('cone', 128);
  const red = t.solid(16, 16, [230, 20, 20, 255]);
  const out = await run('terrain-model', { detail: '64' }, { terrain: cone, color: red });
  const part = (out.model as ModelValue).parts[0];
  expect(part.material?.maps.colorMap).toBeTruthy();
  const p = await px(out.image);
  let reddish = 0;
  for (let i = 0; i < p.data.length; i += 4) if (p.data[i] > 50 && p.data[i] > p.data[i + 1] * 3) reddish++;
  expect(reddish).toBeGreaterThan(400);
  const tall = await run('terrain-model', { detail: '64', height: 3 }, { terrain: cone });
  expect((tall.model as ModelValue).parts[0].mesh.bounds.max[1] - -1.5).toBeGreaterThan(2 * ((out.model as ModelValue).parts[0].mesh.bounds.max[1] + 1.5) * 0.9);
});

it('Scatter on Terrain: stand-in trees stand on the land at Terrain 3D\'s heights; one wire out; pictured', async () => {
  const t = await H();
  const flat = await makeTerrain('flat', 64);
  const out = await run('scatter-terrain', { count: 40, sink: 0, lean: 0 }, { terrain: flat });
  const m = out.model as ModelValue;
  expect(m.parts.length).toBe(40);
  // every foot is on the ground (-1.5 + 0.5 * 1.5 = -0.75)
  for (const part of m.parts) {
    const y = part.matrix[5] * part.mesh.bounds.min[1] + part.matrix[13];
    expect(y).toBeCloseTo(-0.75, 2);
  }
  expect(m.parts[0].mesh).toBe(m.parts[1].mesh);
  const p = await px(out.image);
  let green = 0;
  for (let i = 0; i < p.data.length; i += 4) if (p.data[i + 1] > p.data[i] * 1.3 && p.data[i + 1] > p.data[i + 2] * 1.3 && p.data[i + 3] > 200) green++;
  expect(green).toBeGreaterThan(200);
  // deterministic
  const again = await run('scatter-terrain', { count: 40, sink: 0, lean: 0 }, { terrain: flat });
  expect((again.model as ModelValue).parts.map((q) => q.matrix)).toEqual(m.parts.map((q) => q.matrix));
});

it('Scatter on Terrain: the Where mask keeps copies to the white part; models wired are planted, variants picked', async () => {
  const t = await H();
  const flat = await makeTerrain('flat', 64);
  const mask = t.maskFn(64, 64, (x) => (x >= 32 ? 1 : 0));
  t.gpu.retain(mask.texture);
  const tree = placeholderTree();
  const wire: ModelValue = { kind: 'model', parts: [{ ...tree, variant: 0 }, { ...tree, variant: 1 }] };
  const out = await run('scatter-terrain', { count: 60, sink: 0 }, { terrain: flat, mask, models: [wire] });
  const m = out.model as ModelValue;
  expect(m.parts.length).toBe(60);
  for (const part of m.parts) expect(part.matrix[12]).toBeGreaterThan(-0.5);
  expect(m.parts.every((q) => q.variant === undefined)).toBe(true);
});

const treeAt = (x: number, z: number, scale: number): ModelPart[] => {
  const grid = gridFrom(2, [0, 0, 0, 0]);
  void grid;
  const plants = plantsOf([{ parts: [placeholderTree()] }]);
  return plants[0].parts.map((q) => ({ ...q, matrix: placementMatrix({ x, y: 0, z, scale, yaw: 0, normal: [0, 1, 0], plant: 0, tint: [1, 1, 1] }, plants[0], 0) }));
};

it('Terrain 3D: nothing wired in 3D Models = the same picture as before; a model stands in the land and hides behind hills', async () => {
  const t = await H();
  const cone = await makeTerrain('cone', 128);
  const base = { shadows: false, haze: 0, turn: 0, tilt: 12 };
  const plain = await run('terrain-3d', base, { terrain: cone }, { width: 160, height: 120 });
  const empty = await run('terrain-3d', base, { terrain: cone, models: [{ kind: 'model', parts: [] }] }, { width: 160, height: 120 });
  expect(await t.diff(plain.image as never, empty.image as never)).toBe(0);

  const land = landOf({ width: 6, height: 1.5, moveX: 0, moveY: 0, moveZ: 0 });
  const heights = await readHeights(t, cone);
  void heights;
  const grid = gridFrom(2, [0, 0, 0, 0]);
  void grid;
  // a tree on the near edge (flat ground, z = -2.8) and the same tree right behind the peak (z = +0.9)
  const groundY = async (x: number, z: number) => {
    const n = 128;
    const h = new Float32Array(n * n);
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
      const u = (i + 0.5) / n, v = (j + 0.5) / n;
      h[j * n + i] = Math.pow(Math.max(0, 1 - Math.hypot(u - 0.5, v - 0.5) / 0.44), 1.3);
    }
    return landHeight(gridFrom(n, h), land, x, z);
  };
  const place = async (x: number, z: number, sc = 1.1): Promise<ModelValue> => {
    const y = await groundY(x, z);
    return { kind: 'model', parts: treeAt(x, z, sc).map((q) => ({ ...q, matrix: q.matrix.map((v, i) => (i === 13 ? v + y : v)) })) };
  };
  const front = await run('terrain-3d', base, { terrain: cone, models: [await place(-1.9, -2.7)] }, { width: 160, height: 120 });
  const behind = await run('terrain-3d', base, { terrain: cone, models: [await place(0, 0.9, 0.5)] }, { width: 160, height: 120 });
  const changed = async (a: unknown) => {
    const pa = await px(plain.image);
    const pb = await px(a);
    let n = 0;
    for (let i = 0; i < pa.data.length; i += 4) if (Math.abs(pa.data[i] - pb.data[i]) + Math.abs(pa.data[i + 1] - pb.data[i + 1]) + Math.abs(pa.data[i + 2] - pb.data[i + 2]) > 40) n++;
    return n;
  };
  const nFront = await changed(front.image);
  const nBehind = await changed(behind.image);
  expect(nFront).toBeGreaterThan(40);
  expect(nBehind).toBeLessThan(nFront * 0.25);
});
