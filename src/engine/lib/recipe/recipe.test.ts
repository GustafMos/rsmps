import { beforeAll, describe, expect, it } from 'vitest';
import { MESH_OPS } from '../mesh-tools';
import { checkMesh, isClosed, volume } from '../mesh-tools.testing';
import { faceNormal, startMesh, type EditMesh } from '../mesh-edit';
import { EXAMPLES, buildRecipe, loadBooleans, recipeReference, runRecipe } from './index';
import { detailed } from './detail';
import { handEdited, modelerShape } from './node';
import { RecipeError } from './parse';
import { SHAPES, SOLID_OPS, recipeMeshOps } from './run';
import { rimEdges, sharpEdges, sideFaces } from './select';

const mesh = (text: string) => runRecipe(text).mesh;
const bounds = (m: EditMesh) => [0, 1, 2].map((a) => {
  const c = m.v.filter((_, i) => i % 3 === a);
  return [Math.min(...c), Math.max(...c)];
});
const sizeOf = (text: string) => bounds(mesh(text)).map(([a, b]) => +(b - a).toFixed(3));
const errorOf = (text: string): RecipeError => {
  try {
    runRecipe(text);
  } catch (e) {
    if (e instanceof RecipeError) return e;
    throw e;
  }
  throw new Error(`no error for ${text}`);
};

beforeAll(() => loadBooleans());

describe('shapes', () => {
  it.each<[string, number, number[]]>([
    ['box 2 3 4', 6, [2, 3, 4]],
    ['cyl 1 2', 34, [2, 2, 2]],
    ['cyl 1 2 8', 10, [2, 2, 2]],
    ['cone 1 0 2 8', 9, [2, 2, 2]],
    ['cone 1 0.5 2 8', 10, [2, 2, 2]],
    ['sphere 1', 128, [2, 2, 2]],
    ['torus 2 0.5 16 8', 128, [5, 1, 5]],
    ['tube 1 0.25 2 16', 64, [2, 2, 2]],
    ['slab (rect 4 2) 1', 6, [4, 2, 1]],
    ['slab (ellipse 4 2 12) 1', 14, [4, 2, 1]],
    ['slab (rrect 4 2 0.5) 1', 30, [4, 2, 1]],
    ['slab (poly 0,0 2,0 2,1 1,1 1,2 0,2) 1', 8, [2, 2, 1]],
    ['slab (arc 1 0 180 8) 1', 11, [2, 1, 1]],
    ['lathe (rect 1 2 | at 2 0) 16', 64, [5, 2, 5]],
    ['pipe 0.1 (path 0,0,0 0,2,0) 8', 10, [0.2, 2, 0.2]],
  ])('%s has %i faces, is closed and looks outward', (text, faces, size) => {
    const m = mesh(text);
    expect(m.f.length).toBe(faces);
    sizeOf(text).forEach((s, i) => expect(s).toBeCloseTo(size[i], 2));
    checkMesh(m);
    expect(isClosed(m)).toBe(true);
    expect(volume(m)).toBeGreaterThan(0);
  });

  it('bends a pipe and closes a loop', () => {
    const bent = mesh('pipe 0.1 (path 0,0,0 0,2,0 2,2,0 round=0.5) 8');
    expect(isClosed(bent)).toBe(true);
    expect(bent.f.length).toBeGreaterThan(40);
    const loop = mesh('pipe 0.1 (path 0,0,0 2,0,0 2,2,0 0,2,0 0,0,0) 8');
    expect(isClosed(loop)).toBe(true);
    expect(volume(loop)).toBeGreaterThan(0);
    expect(errorOf('pipe 0.1 (path 0,0,0 1,0,0 0,0,0)').message).toMatch(/doubles back/);
  });
});

describe('numbers and names', () => {
  it('computes, and reads "5 -3" as two numbers', () => {
    expect(sizeOf('w = 2\nbox w*2 (w + 1) w-1')).toEqual([4, 3, 1]);
    expect(bounds(mesh('box 1 1 1 | at 5 -3 2 - 1'))[1]).toEqual([-3.5, -2.5]);
    expect(bounds(mesh('h=4\nbox 1 1 1 | at -h/2 0 0'))[0]).toEqual([-2.5, -1.5]);
  });
  it('takes defined outlines and solids, continued lines and comments', () => {
    const m = mesh('# a part\no = rect 2 1\nknob = box 1 1 1 | at 0 2 0\nslab o 1  # plate\n  | join (knob)');
    expect(isClosed(m)).toBe(true);
    expect(volume(m)).toBeCloseTo(3, 4);
  });
});

describe('selectors', () => {
  const cube = () => mesh('box 2 2 2');
  it('each side picks one face of a box, front being -z', () => {
    const want = { top: [0, 1, 0], bottom: [0, -1, 0], left: [-1, 0, 0], right: [1, 0, 0], front: [0, 0, -1], back: [0, 0, 1] };
    for (const [side, n] of Object.entries(want)) {
      const fs = sideFaces(cube(), side);
      expect(fs.length).toBe(1);
      faceNormal(cube(), fs[0]).forEach((x, i) => expect(x).toBeCloseTo(n[i]));
    }
    expect(sharpEdges(cube()).length).toBe(12);
    expect(rimEdges(cube()).length).toBe(0);
  });
  it('drives the mesh tools', () => {
    expect(mesh('box 2 2 2 | delete top').f.length).toBe(5);
    expect(mesh('box 2 2 2 | delete top+bottom').f.length).toBe(4);
    expect(mesh('box 2 2 2 | delete near 0 1 0 0.1').f.length).toBe(5);
    expect(mesh('box 2 2 2 | delete top | fill rim').f.length).toBe(6);
    expect(mesh('box 2 2 2 | bevel sharp 0.2').f.length).toBe(26);
    expect(mesh('box 2 2 2 | bevel edges:top 0.2').f.length).toBeGreaterThan(6);
    expect(sizeOf('box 2 2 2 | extrude top 3')).toEqual([2, 5, 2]);
    expect(volume(mesh('box 2 2 2 | inset top 0.5 | extrude last 1'))).toBeCloseTo(9, 4);
  });
  it('uses lengths in recipe units, not the editor slider limits', () => {
    expect(volume(mesh('box 100 100 100 | bevel sharp 8'))).toBeLessThan(1e6 - 1000);
    expect(sizeOf('box 100 100 100 | extrude top 80')).toEqual([100, 180, 100]);
  });
  it('says when a selector picks nothing or the wrong thing', () => {
    expect(errorOf('box 1 1 1 | delete near 9 9 9 1').message).toMatch(/picks nothing/);
    expect(errorOf('box 1 1 1 | extrude sharp 1').message).toMatch(/needs faces/);
    expect(errorOf('box 1 1 1 | extrude tpo 1').message).toMatch(/did you mean "top"/);
    expect(errorOf('box 1 1 1 | extrude 1').message).toMatch(/needs a selector/);
    expect(errorOf('box 1 1 1 | extrude last 1').message).toMatch(/no such step/);
  });
});

describe('placing', () => {
  it('mirrors a part to the other side, and welds one on the plane', () => {
    const two = mesh('box 2 2 2 | at 3 0 0 | mirror x');
    expect(two.f.length).toBe(12);
    expect(bounds(two)[0]).toEqual([-4, 4]);
    expect(volume(two)).toBeCloseTo(16, 4);
    const one = mesh('box 1 1 1 | at 0.5 0 0 | mirror x');
    expect(one.f.length).toBe(10);
    expect(isClosed(one)).toBe(true);
    const centred = mesh('box 2 1 1 | mirror x');
    expect(isClosed(centred)).toBe(true);
    expect(volume(centred)).toBeCloseTo(2, 4);
  });
  it('turns, sizes and copies', () => {
    expect(sizeOf('box 1 2 3 | rot 90 0 0')).toEqual([1, 3, 2]);
    expect(sizeOf('box 1 2 3 | scale 2')).toEqual([2, 4, 6]);
    expect(volume(mesh('box 1 1 1 | scale -1 1 1'))).toBeCloseTo(1, 5);
    const row = mesh('box 1 1 1 | array 4 2 0 0');
    expect(row.f.length).toBe(24);
    expect(bounds(row)[0]).toEqual([-0.5, 6.5]);
  });
  it('smooths and shades', () => {
    expect(runRecipe('box 1 1 1').shading).toBe('flat');
    expect(runRecipe('box 1 1 1 | soft').shading).toBe('soft');
    const s = runRecipe('box 1 1 1 | smooth 2');
    expect(s.shading).toBe('soft');
    expect(s.mesh.f.length).toBe(96);
    expect(runRecipe('box 1 1 1 | smooth 2 | flat').shading).toBe('flat');
  });
});

describe('booleans', () => {
  it('box minus cylinder is closed, with flat faces merged back and the volume of the maths', () => {
    const m = mesh('box 2 2 2 | cut (cyl 0.5 3 128)');
    expect(isClosed(m)).toBe(true);
    const want = 8 - Math.PI * 0.25 * 2;
    expect(volume(m)).toBeGreaterThan(want * 0.99);
    expect(volume(m)).toBeLessThan(want * 1.01);
    expect(m.f.length).toBeLessThan(128 + 12);
  });
  it('join and common have exact volumes on boxes', () => {
    expect(volume(mesh('box 2 2 2 | join (box 2 2 2 | at 1 0 0)'))).toBeCloseTo(12, 4);
    expect(mesh('box 2 2 2 | join (box 2 2 2 | at 1 0 0)').f.length).toBe(6);
    expect(volume(mesh('box 2 2 2 | common (box 2 2 2 | at 1 0 0)'))).toBeCloseTo(4, 4);
  });
  it('bevels what a cut leaves', () => {
    const m = mesh('slab (rrect 56 48 10) 6 | cut (slab (ellipse 48 40) 8) | bevel sharp 0.8 2');
    checkMesh(m);
    expect(isClosed(m)).toBe(true);
  });
  it('refuses open shapes and empty results', () => {
    expect(errorOf('box 1 1 1 | delete top | cut (box 1 1 1)').message).toMatch(/closed/);
    expect(errorOf('box 1 1 1 | cut (box 2 2 2)').message).toMatch(/leaves nothing/);
  });
  it('loads by itself from buildRecipe', async () => {
    await expect(buildRecipe(EXAMPLES[0].text)).resolves.toBeTruthy();
  });
});

describe('errors say where and what', () => {
  it.each<[string, number, number, RegExp]>([
    ['bxo 1 1 1', 1, 1, /unknown word "bxo"/],
    ['box 1 1', 1, 1, /box takes: box w h d/],
    ['box 1 1 1 |\n  bevl sharp', 2, 3, /unknown word "bevl"; did you mean "bevel"/],
    ['box 1 1 0', 1, 9, /d must be more than 0/],
    ['box 1 1 q', 1, 9, /unknown name "q"/],
    ['cyl 1 2 2.5', 1, 9, /whole number/],
    ['box 1 1 1 | inset top 2', 1, 23, /from 0 to 0.95/],
    ['box 1 1 1 |', 1, 12, /missing after/],
    ['box 1 1 (1', 1, 11, /expected "\)"/],
    ['box 1 1 1 @', 1, 11, /unexpected character/],
    ['box 1 1 1\nbox 2 2 2', 2, 1, /one shape line/],
    ['rect 1 1', 1, 1, /must make a solid/],
    ['w = 1', 1, 1, /no shape line/],
    ['box = 2\nbox 1 1 1', 1, 1, /word of the language/],
    ['slab (poly 0,0 2,2 2,0 0,2) 1', 1, 7, /crosses itself|no area/],
    ['box 1 1 1 | select-loop sharp', 1, 13, /only changes what is picked/],
    ['box 1 1 1 | bevel sharp 2', 1, 13, /wider than the shape/],
  ])('%j', (text, line, column, message) => {
    const e = errorOf(text);
    expect(e.message).toMatch(message);
    expect([e.line, e.column]).toEqual([line, column]);
  });
});

describe('limits', () => {
  it('stops hostile recipes quickly', () => {
    const t = Date.now();
    expect(errorOf('#\n'.repeat(201)).message).toMatch(/more than 200 lines/);
    expect(errorOf(`box 1 1 1 #${'x'.repeat(20_001)}`).message).toMatch(/longer than/);
    expect(errorOf(`box ${'('.repeat(40)}1${')'.repeat(40)} 1 1`).message).toMatch(/nested/);
    expect(errorOf(`box 1 1 ${'-'.repeat(5000)}1`).message).toMatch(/nested/);
    expect(errorOf('box 1 1 1 | array 1000 1 0 0 | array 1000 0 1 0').message).toMatch(/faces/);
    expect(errorOf('torus 2 1 256 64 | smooth 3').message).toMatch(/faces|work/);
    expect(errorOf(`a = sphere 1 128\n${Array.from({ length: 100 }, (_, i) => `b${i} = a | at 1 0 0 | at 1 0 0 | at 1 0 0 | at 1 0 0`).join('\n')}\nbox 1 1 1`).message).toMatch(/work/);
    expect(errorOf(`box 1 1 1${' | subdivide all'.repeat(9)}`).message).toMatch(/faces|work/);
    expect(errorOf('box 1e9 1 1').message).toMatch(/within/);
    expect(errorOf('box 1/0 1 1').message).toMatch(/division by zero/);
    expect(Date.now() - t).toBeLessThan(30_000);
  });
});

it('is deterministic: the same text gives the same bytes, rounded to 1e-5', () => {
  const text = 'slab (rrect 56 48 10) 6 | cut (slab (ellipse 48 40) 8) | bevel sharp 0.8 2 | rot 0 17 0';
  const a = JSON.stringify(mesh(text));
  expect(JSON.stringify(mesh(text))).toBe(a);
  for (const x of mesh(text).v) expect(Math.abs(x * 1e5 - Math.round(x * 1e5))).toBeLessThan(1e-6);
});

it('the reference names every shape, step and tool, is small, and its examples run', async () => {
  const ref = recipeReference();
  for (const s of SHAPES) expect(ref).toContain(`${s.word} `);
  for (const o of SOLID_OPS) expect(ref).toContain(`${o.word} ${o.params}`.trim());
  for (const o of MESH_OPS.filter((o) => o.group !== 'select')) expect(ref).toContain(`${o.id} `);
  expect(recipeMeshOps().length).toBeGreaterThan(10);
  expect(ref.length / 4).toBeLessThan(1250); // (the building kit is about 200 of it)
  for (const e of EXAMPLES) expect(isClosed((await buildRecipe(e.text)).mesh)).toBe(true);
});

describe('subd and crease', () => {
  const size = (m: { v: number[] }, a: number) => Math.max(...m.v.filter((_, i) => i % 3 === a)) - Math.min(...m.v.filter((_, i) => i % 3 === a));
  it('keeps a box its size with tightly rounded edges, thanks to the support loops', () => {
    const r = runRecipe('box 100 100 100 | subd 3');
    expect(r.shading).toBe('soft');
    for (const a of [0, 1, 2]) expect(size(r.mesh, a)).toBeGreaterThan(98);
    expect(Math.max(...Array.from({ length: r.mesh.v.length / 3 }, (_, i) => Math.hypot(r.mesh.v[i * 3], r.mesh.v[i * 3 + 1], r.mesh.v[i * 3 + 2])))).toBeLessThan(86);
  });
  it('rounds everything with crease=180', () => {
    expect(size(runRecipe('box 100 100 100 | subd 3 crease=180').mesh, 0)).toBeLessThan(90);
  });
  it('leaves a tube closed and full height', () => {
    const r = runRecipe('tube 40 4 90 16 | subd 2');
    expect(size(r.mesh, 1)).toBeGreaterThan(89);
    const use = new Map<string, number>();
    for (const f of r.mesh.f) f.forEach((a, k) => { const b = f[(k + 1) % f.length]; const key = a < b ? `${a}-${b}` : `${b}-${a}`; use.set(key, (use.get(key) ?? 0) + 1); });
    expect([...use.values()].every((n) => n === 2)).toBe(true);
  });
  it('creases edges, and says why it cannot subdivide a cut shape', async () => {
    expect(Object.keys(runRecipe('box 1 1 1 | crease 1').mesh.c ?? {})).toHaveLength(12);
    await expect(buildRecipe('box 2 2 2 | cut (cyl 0.5 3) | subd 2')).rejects.toThrow(/clean cage/);
  });
});

describe('round enough, and flowing pipes', () => {
  it('writes counts that were left out, from the size in the picture, and leaves given ones alone', async () => {
    expect(await detailed('tube 41 4 95 | add (cyl 41 5 6)', 5)).toBe('tube sides=52 41 4 95 | add (cyl 41 5 6)');
    expect(await detailed('cyl 1 2', 2)).toBe('cyl 1 2');
    expect(await detailed('cyl 100 2', 50)).toContain('sides=192');
    const many = await detailed('sphere 5', 4, true);
    expect(runRecipe(many).mesh.f.length).toBeLessThanOrEqual(runRecipe('sphere 5').mesh.f.length);
  });
  it('smooth=1 makes one curve through the points', () => {
    const sharp = runRecipe('pipe 1 (path 0,0,0 10,10,0 20,0,0 round=0)').mesh;
    const flow = runRecipe('pipe 1 (path 0,0,0 10,10,0 20,0,0) smooth=1').mesh;
    expect(flow.f.length).toBeGreaterThan(sharp.f.length * 4);
  });
});

describe('soft joins', () => {
  beforeAll(loadBooleans);
  const closed = (m: EditMesh) => {
    const use = new Map<string, number>();
    for (const f of m.f) f.forEach((a, k) => { const b = f[(k + 1) % f.length]; const key = a < b ? `${a}-${b}` : `${b}-${a}`; use.set(key, (use.get(key) ?? 0) + 1); });
    return [...use.values()].every((n) => n === 2);
  };
  it('fills the seam of a join, rounds the rim of a cut, and stays closed without spikes', () => {
    for (const [op, sign] of [['join', 1], ['cut', -1], ['common', -1]] as const) {
      const hard = mesh(`box 4 1 4 | ${op} (cyl 1 2 32 | at 0 0.8 0)`);
      const soft = mesh(`box 4 1 4 | ${op} (cyl 1 2 32 | at 0 0.8 0) soft=0.25`);
      expect(closed(soft)).toBe(true);
      expect(Math.sign(volume(soft) - volume(hard))).toBe(sign);
      expect(Math.abs(volume(soft) - volume(hard))).toBeLessThan(0.3);
      for (let a = 0; a < 3; a++) {
        const [s, h] = [soft, hard].map((m) => m.v.filter((_, i) => i % 3 === a));
        expect(Math.max(...s)).toBeLessThanOrEqual(Math.max(...h) + 0.02);
        expect(Math.min(...s)).toBeGreaterThanOrEqual(Math.min(...h) - 0.02);
      }
    }
  });
});

it('a project file written with its keys in another order still shows the recipe; a hand edit still wins', () => {
  const { v, f } = startMesh('cube');
  const recipe = 'cyl 1 2 12';
  for (const cube of [{ v, f }, { f, v }, { c: {}, f, v }]) {
    expect(handEdited(cube)).toBe(false);
    expect(modelerShape({ mesh: JSON.parse(JSON.stringify(cube)), startShape: 'recipe', recipe }).fromRecipe).toBe(true);
  }
  const moved = [...v];
  moved[4] += 0.001;
  const turned = [...f.slice(1), f[0]];
  for (const edited of [{ v: moved, f }, { v, f: turned }, { v, f, c: { '0_1': 1 } }, { v, f: f.slice(1) }, {}]) expect(handEdited(edited)).toBe(true);
  expect(handEdited(null)).toBe(false);
});
