/**
 * Tear Apart: the torn sheet as a 3D Model (what the picture shows, and what a 3D Model wire carries) and as a Points value.
 *  - Paper: a front (the printed side, matte) and a slightly darker back, both single-sided so they never fight; where the paper is torn the
 *    colour turns to light, uneven fibres and the edge is nudged a little, so a rip does not look like a clean cut.
 *  - Goo: a glossy skin with thickness (a front and a back, a little apart), thinner where it is stretched, and thin tubes for the strands
 *    that are left when the skin opens up; a strand gets thinner as it gets longer.
 */
import type { ModelValue, PointsValue } from '../../types';
import { computeBounds, DEFAULT_MATERIAL, type ParsedModel } from '../gen-model';
import { makePoints } from '../points';
import { hash01, type TearSolver } from './solver';

const IDENTITY = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
const smooth = (a: number, b: number, v: number) => {
  const t = Math.max(0, Math.min(1, (v - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
const mix = (a: number, b: number, t: number) => a + (b - a) * t;

/** Most strand tubes drawn (the thickest ones first). */
const MAX_STRANDS = 3000;
const SIDES = 5;

function vertexNormals(P: ArrayLike<number>, n: number, tris: Uint32Array): Float32Array {
  const N = new Float32Array(n * 3);
  for (let t = 0; t < tris.length; t += 3) {
    const a = tris[t], b = tris[t + 1], c = tris[t + 2];
    const ux = P[b * 3] - P[a * 3], uy = P[b * 3 + 1] - P[a * 3 + 1], uz = P[b * 3 + 2] - P[a * 3 + 2];
    const vx = P[c * 3] - P[a * 3], vy = P[c * 3 + 1] - P[a * 3 + 1], vz = P[c * 3 + 2] - P[a * 3 + 2];
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    for (const k of [a, b, c]) { N[k * 3] += nx; N[k * 3 + 1] += ny; N[k * 3 + 2] += nz; }
  }
  for (let i = 0; i < n; i++) {
    const l = Math.hypot(N[i * 3], N[i * 3 + 1], N[i * 3 + 2]);
    if (l > 1e-12) { N[i * 3] /= l; N[i * 3 + 1] /= l; N[i * 3 + 2] /= l; }
    else { N[i * 3] = 0; N[i * 3 + 1] = 0; N[i * 3 + 2] = -1; }
  }
  return N;
}

function partOf(positions: Float32Array, normals: Float32Array, colors: Float32Array, indices: Uint32Array, shading: 'smooth' | 'flat'): ModelValue['parts'][number] {
  const m = positions.length / 3;
  const c8 = new Uint8Array(m * 4);
  for (let k = 0; k < m * 4; k++) c8[k] = Math.round(Math.max(0, Math.min(1, colors[k])) * 255);
  const mesh: ParsedModel = {
    positions, normals, uvs: new Float32Array(m * 2), colors: c8, indices,
    groups: [{ start: 0, count: indices.length, material: 0 }],
    materials: [{ ...DEFAULT_MATERIAL, baseColor: [1, 1, 1, 1], doubleSided: false }],
    bounds: computeBounds(positions), vertexCount: m, triangleCount: indices.length / 3, hasUVs: false, hasColors: true, notes: [],
  };
  return { mesh, matrix: IDENTITY.slice(), shading, tint: { mode: 'model', color: [1, 1, 1, 1] } };
}

export interface TearLook {
  /** Goo colour when the sheet has no colours of its own. */
  gooColor: [number, number, number];
}

/** Everything one picture of the torn sheet needs. */
export function tearModel(sv: TearSolver, look: TearLook): ModelValue {
  return sv.s.material === 'goo' ? gooModel(sv, look) : paperModel(sv);
}

function paperModel(sv: TearSolver): ModelValue {
  const { sheet: sh, n } = sv;
  const alive = sv.aliveTris();
  if (!alive.length) return { kind: 'model', parts: [] };
  const { torn } = sv.stats();
  const front = new Float32Array(n * 3);
  const col = new Float32Array(n * 4);
  const back = new Float32Array(n * 4);
  const sp = sh.spacing;
  for (let i = 0; i < n; i++) {
    const t = torn[i];
    // the torn edge is nudged sideways a little, differently for every point
    const j = t > 0 ? 0.28 * sp * Math.min(1, t * 2) : 0;
    front[i * 3] = sv.x[i * 3] + (hash01(i, 11) - 0.5) * 2 * j;
    front[i * 3 + 1] = sv.x[i * 3 + 1] + (hash01(i, 12) - 0.5) * 2 * j;
    front[i * 3 + 2] = sv.x[i * 3 + 2];
    // fibres: light, uneven, strongest right on the torn edge
    const fibre = smooth(0.08, 0.5, t) * (0.65 + 0.35 * hash01(i, 13));
    const shade = 0.9 + 0.1 * hash01(i, 14);
    for (let q = 0; q < 3; q++) {
      const c = sh.color[i * 4 + q];
      col[i * 4 + q] = mix(c, [0.98, 0.96, 0.9][q] * shade, fibre);
      const lum = 0.299 * sh.color[i * 4] + 0.587 * sh.color[i * 4 + 1] + 0.114 * sh.color[i * 4 + 2];
      const bk = [0.9, 0.88, 0.82][q] * (0.82 + 0.18 * lum);
      back[i * 4 + q] = mix(bk, [0.97, 0.95, 0.9][q], fibre * 0.8);
    }
    col[i * 4 + 3] = 1;
    back[i * 4 + 3] = 1;
  }
  const N = vertexNormals(front, n, alive);
  const Nb = N.map((v) => -v);
  const rev = new Uint32Array(alive.length);
  for (let t = 0; t < alive.length; t += 3) { rev[t] = alive[t]; rev[t + 1] = alive[t + 2]; rev[t + 2] = alive[t + 1]; }
  return {
    kind: 'model',
    parts: [
      // the sheet's triangles face the viewer by their direction (as everywhere in Points); the graphics card wants them the other way round to call them front
      partOf(front, N, col, rev, 'smooth'),
      partOf(front.slice(), Nb, back, alive, 'smooth'),
    ],
  };
}

function gooModel(sv: TearSolver, look: TearLook): ModelValue {
  const { sheet: sh, n } = sv;
  const alive = sv.aliveTris();
  const { stretch, torn } = sv.stats();
  const parts: ModelValue['parts'] = [];
  const thick0 = Math.max(0.02, sh.spacing * 2.6);
  const base = (i: number, q: number): number => {
    const c = sh.color[i * 4 + q];
    return c;
  };
  void look;
  if (alive.length) {
    const N = vertexNormals(sv.x, n, alive);
    const top = new Float32Array(n * 3), bot = new Float32Array(n * 3);
    const col = new Float32Array(n * 4);
    for (let i = 0; i < n; i++) {
      // thinner where it is stretched (the same amount of slime over a bigger area)
      const th = thick0 / Math.sqrt(Math.max(1, stretch[i])) * (1 - 0.5 * Math.min(1, torn[i]));
      for (let q = 0; q < 3; q++) {
        top[i * 3 + q] = sv.x[i * 3 + q] + N[i * 3 + q] * th * 0.5;
        bot[i * 3 + q] = sv.x[i * 3 + q] - N[i * 3 + q] * th * 0.5;
        col[i * 4 + q] = base(i, q) * (0.86 + 0.14 * Math.min(1, th / thick0));
      }
      col[i * 4 + 3] = 1;
    }
    const rev = new Uint32Array(alive.length);
    for (let t = 0; t < alive.length; t += 3) { rev[t] = alive[t]; rev[t + 1] = alive[t + 2]; rev[t + 2] = alive[t + 1]; }
    parts.push(partOf(top, N, col, rev, 'smooth'));
    parts.push(partOf(bot, N.map((v) => -v), col.map((v, k) => (k % 4 === 3 ? v : v * 0.8)), alive, 'smooth'));
  }
  const strands = sv.strandLinks();
  if (strands.length) {
    // the thickest first when there are too many
    const ranked = strands.map((l) => [l, sv.elongation(l)] as const).sort((a, b) => a[1] - b[1] || a[0] - b[0]).slice(0, MAX_STRANDS);
    const m = ranked.length;
    const P = new Float32Array(m * 2 * SIDES * 3), NN = new Float32Array(m * 2 * SIDES * 3), C = new Float32Array(m * 2 * SIDES * 4);
    const idx = new Uint32Array(m * SIDES * 6);
    let vi = 0, ii = 0;
    for (const [l, e] of ranked) {
      const a = sv.la[l], b = sv.lb[l];
      const ax = sv.x[a * 3], ay = sv.x[a * 3 + 1], az = sv.x[a * 3 + 2];
      let dx = sv.x[b * 3] - ax, dy = sv.x[b * 3 + 1] - ay, dz = sv.x[b * 3 + 2] - az;
      const len = Math.hypot(dx, dy, dz) || 1e-9;
      dx /= len; dy /= len; dz /= len;
      // two directions across the strand
      let ux = dy, uy = -dx, uz = 0;
      if (Math.hypot(ux, uy) < 1e-3) { ux = 0; uy = dz; uz = -dy; }
      const ul = Math.hypot(ux, uy, uz) || 1;
      ux /= ul; uy /= ul; uz /= ul;
      const vx = dy * uz - dz * uy, vy = dz * ux - dx * uz, vz = dx * uy - dy * ux;
      // a strand thins as it stretches (the same slime in a longer thread), and sags into drops where it is near the end of its stretch
      const r = (thick0 * 0.5) / Math.sqrt(Math.max(1, e));
      const base0 = vi;
      for (let end = 0; end < 2; end++) {
        const k = end ? b : a;
        for (let s = 0; s < SIDES; s++) {
          const ang = (s / SIDES) * Math.PI * 2;
          const cx = Math.cos(ang), cy = Math.sin(ang);
          const nx = ux * cx + vx * cy, ny = uy * cx + vy * cy, nz = uz * cx + vz * cy;
          P[vi * 3] = sv.x[k * 3] + nx * r;
          P[vi * 3 + 1] = sv.x[k * 3 + 1] + ny * r;
          P[vi * 3 + 2] = sv.x[k * 3 + 2] + nz * r;
          NN[vi * 3] = nx; NN[vi * 3 + 1] = ny; NN[vi * 3 + 2] = nz;
          for (let q = 0; q < 3; q++) C[vi * 4 + q] = base(k, q) * 0.95;
          C[vi * 4 + 3] = 1;
          vi++;
        }
      }
      for (let s = 0; s < SIDES; s++) {
        const s2 = (s + 1) % SIDES;
        const a0 = base0 + s, a1 = base0 + s2, b0 = base0 + SIDES + s, b1 = base0 + SIDES + s2;
        idx[ii++] = a0; idx[ii++] = b0; idx[ii++] = a1;
        idx[ii++] = a1; idx[ii++] = b0; idx[ii++] = b1;
      }
    }
    const part = partOf(P.subarray(0, vi * 3).slice(), NN.subarray(0, vi * 3).slice(), C.subarray(0, vi * 4).slice(), idx.subarray(0, ii).slice(), 'smooth');
    // tubes are seen from the outside only if their winding matches; draw them double-sided so none vanish
    part.mesh.materials[0] = { ...part.mesh.materials[0], doubleSided: true };
    parts.push(part);
  }
  return { kind: 'model', parts };
}

/** The moved points: the triangles that are still whole, colours, and how torn / stretched each point is. */
export function tearPoints(sv: TearSolver): PointsValue {
  const { sheet: sh, n } = sv;
  const { torn, stretch } = sv.stats();
  const P = Float32Array.from(sv.x);
  const Cd = Float32Array.from(sh.color);
  const tris = sv.aliveTris();
  return makePoints(P, { Cd: { size: 4, data: Cd }, torn: { size: 1, data: torn }, stretch: { size: 1, data: stretch } }, tris.length ? { tris } : {});
}
