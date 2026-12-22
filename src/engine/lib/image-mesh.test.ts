import { expect, it } from 'vitest';
import { buildImageMesh, latheRadii, meshGrid, IMAGE_MESH_MAX_CELLS, type ImageMeshOptions } from './image-mesh';
import type { ImageValue } from '../types';

const fake = (n: number) => ({ kind: 'image', texture: { n }, width: 1, height: 1, unit: 1 }) as unknown as ImageValue;
const PIC = fake(1);

/** A grid from rows of text: '#' filled, '.' empty. */
function grid(rows: string[]): { coverage: Float32Array; gw: number; gh: number } {
  const gh = rows.length;
  const gw = rows[0].length;
  const coverage = new Float32Array(gw * gh);
  rows.forEach((r, j) => [...r].forEach((c, i) => { coverage[j * gw + i] = c === '#' ? 1 : 0; }));
  return { coverage, gw, gh };
}
const opts = (rows: string[], extra: Partial<ImageMeshOptions> = {}): ImageMeshOptions => {
  const g = grid(rows);
  const long = Math.max(g.gw, g.gh);
  return {
    ...g, hx: g.gw / long, hy: g.gh / long, threshold: 0.5, mode: 'extrude', blocky: true, depth: 0.4, sides: 'edge-pixels', sideColor: [0.5, 0.5, 0.5, 1], darken: 0.6,
    backFace: 'same', backColor: [0.4, 0.4, 0.4, 1], picture: PIC, side: null, back: null, ...extra,
  };
};

/** Signed volume of the mesh (divergence theorem) and how many triangles face against their vertex normals. */
function check(m: ReturnType<typeof buildImageMesh>) {
  const P = m.positions;
  const N = m.normals;
  let vol = 0;
  let wrong = 0;
  for (let t = 0; t < m.indices.length; t += 3) {
    const [a, b, c] = [m.indices[t], m.indices[t + 1], m.indices[t + 2]];
    const p = (i: number) => [P[i * 3], P[i * 3 + 1], P[i * 3 + 2]];
    const A = p(a), B = p(b), C = p(c);
    const u = [B[0] - A[0], B[1] - A[1], B[2] - A[2]];
    const v = [C[0] - A[0], C[1] - A[1], C[2] - A[2]];
    const cr = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
    vol += (A[0] * cr[0] + A[1] * cr[1] + A[2] * cr[2]) / 6;
    // engine space (z into the screen): the cross product points against the outward normal
    const n = [0, 1, 2].map((k) => N[a * 3 + k] + N[b * 3 + k] + N[c * 3 + k]);
    if (cr[0] * n[0] + cr[1] * n[1] + cr[2] * n[2] > 0) wrong++;
  }
  return { vol, wrong };
}

const L = ['.....', '.###.', '.#.#.', '.###.', '.....'];

it('blocky extrude: closed, consistently wound, the volume of the filled cells', () => {
  const m = buildImageMesh(opts(L));
  const { vol, wrong } = check(m);
  expect(wrong).toBe(0);
  // 8 cells of (2/5)^2 each, 0.4 thick; the sign is the left-handed engine space
  expect(Math.abs(vol)).toBeCloseTo(8 * 0.4 * 0.4 * 0.4, 5);
  expect(m.groups.map((g) => g.material)).toEqual([0, 1, 2]);
});

it('bounds match the picture size and the thickness; the top of the picture is +y', () => {
  const m = buildImageMesh(opts(['..........', '.########.', '.########.', '..........'], { depth: 0.3 }));
  // picture 10 x 4 cells: the long side is 2 units, so a cell is 0.2; the bar spans cells 1..9 and rows 1..3
  expect(m.bounds.min[0]).toBeCloseTo(-1 + 0.2, 5);
  expect(m.bounds.max[0]).toBeCloseTo(1 - 0.2, 5);
  expect(m.bounds.max[1]).toBeCloseTo(0.4 - 0.2, 5);
  expect(m.bounds.min[1]).toBeCloseTo(-0.4 + 0.2, 5);
  expect(m.bounds.min[2]).toBeCloseTo(-0.15, 5);
  expect(m.bounds.max[2]).toBeCloseTo(0.15, 5);
  // the front face is at -z and faces -z
  const front = m.groups.find((g) => g.material === 0)!;
  const i0 = m.indices[front.start];
  expect(m.positions[i0 * 3 + 2]).toBeCloseTo(-0.15, 5);
  expect(m.normals[i0 * 3 + 2]).toBe(-1);
  // a bar in the top half of a picture is in the top half of the mesh
  const top = buildImageMesh(opts(['####', '....', '....', '....']));
  expect(top.bounds.min[1]).toBeGreaterThan(0.4);
});

it('a hole in the picture is a hole in the mesh (with a wall around it)', () => {
  const full = buildImageMesh(opts(['###', '###', '###']));
  const ring = buildImageMesh(opts(['###', '#.#', '###']));
  expect(Math.abs(check(ring).vol)).toBeCloseTo(Math.abs(check(full).vol) * (8 / 9), 5);
  // no face covers the middle cell: no vertex of the front face lies strictly inside the hole
  const hx = 1 / 3 * 2 / 3; void hx;
  const P = ring.positions;
  const wallIdx = ring.groups.find((g) => g.material === 2)!;
  expect(wallIdx.count).toBeGreaterThan(full.groups.find((g) => g.material === 2)!.count);
  for (let i = 0; i < ring.vertexCount; i++) {
    const inside = Math.abs(P[i * 3]) < 1 / 3 - 1e-6 && Math.abs(P[i * 3 + 1]) < 1 / 3 - 1e-6;
    expect(inside).toBe(false);
  }
});

it('smooth extrude follows the outline: a disc is a closed, well wound solid with the right size', () => {
  const n = 40;
  const rows: string[] = [];
  for (let j = 0; j < n; j++) {
    let r = '';
    for (let i = 0; i < n; i++) r += Math.hypot(i + 0.5 - n / 2, j + 0.5 - n / 2) < 15 ? '#' : '.';
    rows.push(r);
  }
  const m = buildImageMesh(opts(rows, { blocky: false, depth: 0.2 }));
  const { vol, wrong } = check(m);
  expect(wrong).toBe(0);
  const area = Math.PI * (15 / 20) ** 2; // radius 15 cells, a cell is 1/20 unit
  expect(Math.abs(vol) / 0.2).toBeGreaterThan(area * 0.97);
  expect(Math.abs(vol) / 0.2).toBeLessThan(area * 1.03);
  // far fewer triangles than one per cell
  expect(m.triangleCount).toBeLessThan(2500);
});

it('wall materials: edge pixels, darkened, one color, side image; back face variants', () => {
  const side = fake(2);
  const back = fake(3);
  const a = buildImageMesh(opts(L));
  expect(a.materials[2].texture?.image).toBe(PIC);
  expect(a.materials[2].baseColor.slice(0, 3)).toEqual([1, 1, 1]);
  expect(buildImageMesh(opts(L, { sides: 'darkened', darken: 0.5 })).materials[2].baseColor.slice(0, 3)).toEqual([0.5, 0.5, 0.5]);
  const flat = buildImageMesh(opts(L, { sides: 'colour', sideColor: [1, 0, 0, 1] })).materials[2];
  expect(flat.texture).toBeNull();
  expect(flat.baseColor.slice(0, 3)).toEqual([1, 0, 0]);
  expect(buildImageMesh(opts(L, { sides: 'image', side })).materials[2].texture?.image).toBe(side);
  expect(buildImageMesh(opts(L, { sides: 'image', side: null })).materials[2].texture).toBeNull();
  expect(buildImageMesh(opts(L, { back })).materials[1].texture?.image).toBe(back);
  expect(buildImageMesh(opts(L, { backFace: 'colour' })).materials[1].texture).toBeNull();
  // mirrored back: u runs the other way
  const same = buildImageMesh(opts(['##'], { backFace: 'same' }));
  const mirrored = buildImageMesh(opts(['##'], { backFace: 'mirrored' }));
  const backVert = (m: typeof same) => { const g = m.groups.find((x) => x.material === 1)!; const i = m.indices[g.start]; return m.uvs[i * 2]; };
  expect(backVert(same) + backVert(mirrored)).toBeCloseTo(1, 5);
});

it('lathe: the radius of every row is its farthest filled cell from the centre line, spun around the vertical axis', () => {
  const o = opts(['..#..', '.###.', '#####', '.###.', '..#..'], { mode: 'lathe', blocky: false });
  // as the picture's own lathe: the radius reaches the centre of the outermost cell, so a row whose only cell is on the axis is empty
  expect(latheRadii(o)).toEqual([0, 1, 2, 1, 0]);
  const m = buildImageMesh(o);
  // widest row: 2 cells of 0.4 = 0.8 units; x and z reach it, the height is the three rows that exist (0.4 high each)
  expect(m.bounds.max[0]).toBeCloseTo(0.8, 1);
  expect(m.bounds.min[2]).toBeCloseTo(-0.8, 1);
  expect(m.bounds.max[1]).toBeCloseTo(0.6, 5);
  expect(m.bounds.min[1]).toBeCloseTo(-0.6, 5);
  expect(check(m).wrong).toBe(0);
  // a profile that is off-centre is symmetric: the left blob counts as far as the right one would
  expect(latheRadii(opts(['#....', '...#.'], { mode: 'lathe' }))).toEqual([2, 1]);
  // blocky lathe is a stepped profile with the same reach
  const b = buildImageMesh({ ...o, blocky: true });
  expect(b.bounds.max[0]).toBeCloseTo(0.8, 1);
  expect(check(b).wrong).toBe(0);
});

it('the grid for the mesh never exceeds the cap', () => {
  expect(Math.max(...Object.values(meshGrid({ width: 1920, height: 1080 }, 0)))).toBeLessThanOrEqual(IMAGE_MESH_MAX_CELLS);
  expect(meshGrid({ width: 100, height: 50 }, 0)).toEqual({ gw: 100, gh: 50 });
  expect(meshGrid({ width: 1920, height: 1080 }, 64).gw).toBe(64);
});

it('an empty picture is an empty mesh', () => {
  expect(buildImageMesh(opts(['...', '...'])).triangleCount).toBe(0);
  expect(buildImageMesh(opts(['...', '...'], { mode: 'lathe' })).triangleCount).toBe(0);
});

// --- cut relief (`sheets`) ------------------------------------------------------------------------------------------------------
/** A full square picture with a disc of cells at depth 0.9 on 0.2. */
const sheetOpts = (extra: Partial<ImageMeshOptions> = {}, jump = 0.15): ImageMeshOptions => {
  const N = 40;
  const coverage = new Float32Array(N * N).fill(1);
  const depth = Float32Array.from(coverage, (_, i) => (Math.hypot((i % N) - 19.5, Math.floor(i / N) - 19.5) < 10 ? 0.9 : 0.2));
  return {
    coverage, gw: N, gh: N, hx: 1, hy: 1, threshold: 0.5, mode: 'extrude', blocky: false, depth: 0.2, sides: 'edge-pixels', sideColor: [0.5, 0.5, 0.5, 1], darken: 0.6,
    backFace: 'same', backColor: [0.4, 0.4, 0.4, 1], picture: PIC, side: null, back: null,
    sheets: { depth, raw: depth, relief: 0.6, reliefBoth: false, jump }, ...extra,
  };
};
/** How many separate pieces the mesh has (vertices at the same place count as one). */
function pieces(m: ReturnType<typeof buildImageMesh>): number {
  const ids = new Map<string, number>();
  const weld = Array.from({ length: m.vertexCount }, (_, v) => {
    const key = [0, 1, 2].map((k) => m.positions[v * 3 + k].toFixed(5)).join();
    if (!ids.has(key)) ids.set(key, ids.size);
    return ids.get(key)!;
  });
  const up = Array.from({ length: ids.size }, (_, i) => i);
  const find = (a: number): number => (up[a] === a ? a : (up[a] = find(up[a])));
  const used = new Set<number>();
  for (let i = 0; i < m.indices.length; i += 3) {
    const [a, b, c] = [0, 1, 2].map((k) => weld[m.indices[i + k]]);
    up[find(b)] = find(a);
    up[find(c)] = find(a);
    used.add(a).add(b).add(c);
  }
  return new Set([...used].map(find)).size;
}

it('cut relief: two separate sheets, no vertex between them, closed and wound outwards', () => {
  for (const blocky of [false, true]) {
    const m = buildImageMesh(sheetOpts({ blocky }));
    expect(pieces(m), `blocky ${blocky}`).toBe(2);
    // near sheet: z from -0.64 to -0.44; far sheet: -0.22 to -0.02
    for (let v = 0; v < m.vertexCount; v++) {
      const z = m.positions[v * 3 + 2];
      expect([-0.64, -0.44, -0.22, -0.02].some((w) => Math.abs(z - w) < 1e-5), `z ${z}`).toBe(true);
    }
    const { vol, wrong } = check(m);
    expect(wrong).toBe(0);
    expect(Math.abs(vol)).toBeCloseTo(4 * 0.2, 1); // the whole square, one thickness, wherever each sheet stands
  }
});

it('cut relief: jump size 1 joins everything into one piece; relief 0 is the flat mesh', () => {
  for (const blocky of [false, true]) expect(pieces(buildImageMesh(sheetOpts({ blocky }, 1))), `blocky ${blocky}`).toBe(1);
  const flat = buildImageMesh({ ...sheetOpts(), sheets: undefined });
  const zero = sheetOpts();
  zero.sheets!.relief = 0;
  expect(buildImageMesh(zero).positions).toEqual(flat.positions);
});
