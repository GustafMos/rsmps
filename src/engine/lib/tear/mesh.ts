/**
 * Tear Apart: the torn sheet as a 3D Model (what the picture shows, and what a 3D Model wire carries) and as a Points value.
 *  - Paper: a front (the printed side, matte) and a slightly darker, off-white back. Along every edge that tearing made there is a thin
 *    white rim of paper fibres just outside the edge: a strip with a jagged outer side and a few little spikes, and the print next to a tear
 *    fades toward white (the paper under the ink). That white edge is what makes a rip read as paper and not as a clean cut.
 *  - Goo: every particle is a glossy sphere and every stretched link a tube that gets thinner as it gets longer; overlapping spheres and
 *    tubes read as one gooey body, and a stretched part becomes a few thick-to-thin strands.
 */
import type { ModelValue, PointsValue } from '../../types';
import { computeBounds, DEFAULT_MATERIAL, type ParsedModel } from '../gen-model';
import { makePoints } from '../points';
import { hash01 } from './common';
import type { GooSolver } from './goo';
import type { PaperSolver } from './paper';
import type { TearSim } from './common';

const IDENTITY = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
const mix = (a: number, b: number, t: number) => a + (b - a) * t;

/** Most strand tubes drawn. */
const MAX_TUBES = 6000;
const SIDES = 6;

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

function partOf(positions: Float32Array, normals: Float32Array, colors: Float32Array, indices: Uint32Array, shading: 'smooth' | 'flat', doubleSided = false): ModelValue['parts'][number] {
  const m = positions.length / 3;
  const c8 = new Uint8Array(m * 4);
  for (let k = 0; k < m * 4; k++) c8[k] = Math.round(Math.max(0, Math.min(1, colors[k])) * 255);
  const mesh: ParsedModel = {
    positions, normals, uvs: new Float32Array(m * 2), colors: c8, indices,
    groups: [{ start: 0, count: indices.length, material: 0 }],
    materials: [{ ...DEFAULT_MATERIAL, baseColor: [1, 1, 1, 1], doubleSided }],
    bounds: computeBounds(positions), vertexCount: m, triangleCount: indices.length / 3, hasUVs: false, hasColors: true, notes: [],
  };
  return { mesh, matrix: IDENTITY.slice(), shading, tint: { mode: 'model', color: [1, 1, 1, 1] } };
}

export interface TearLook {
  /** Goo colour when the sheet has no colours of its own. */
  gooColor: [number, number, number];
}

/** Everything one picture of the torn sheet needs. */
export function tearModel(sv: TearSim, look: TearLook): ModelValue {
  return sv.s.material === 'goo' ? gooModel(sv as GooSolver, look) : paperModel(sv as PaperSolver);
}

const FIBRE: [number, number, number] = [0.98, 0.965, 0.92];

function paperModel(sv: PaperSolver): ModelValue {
  const n = sv.n;
  const tris = sv.tris;
  if (!tris.length) return { kind: 'model', parts: [] };
  const sp = sv.sheet.spacing;
  const front = Float32Array.from(sv.x.subarray(0, n * 3));
  const col = new Float32Array(n * 4);
  const back = new Float32Array(n * 4);
  for (let i = 0; i < n; i++) {
    const t = sv.torn[i];
    // the print fades toward the white of the paper under it right at a tear
    const fade = t * (0.5 + 0.3 * hash01(i, 13));
    const lum = 0.299 * sv.pcolor[i * 4] + 0.587 * sv.pcolor[i * 4 + 1] + 0.114 * sv.pcolor[i * 4 + 2];
    for (let q = 0; q < 3; q++) {
      col[i * 4 + q] = mix(sv.pcolor[i * 4 + q], FIBRE[q], fade);
      back[i * 4 + q] = mix([0.9, 0.88, 0.82][q] * (0.84 + 0.16 * lum), FIBRE[q], t * 0.7);
    }
    col[i * 4 + 3] = 1;
    back[i * 4 + 3] = 1;
  }
  const N = vertexNormals(front, n, tris);
  const Nb = N.map((v) => -v);
  const rev = new Uint32Array(tris.length);
  for (let t = 0; t < tris.length; t += 3) { rev[t] = tris[t]; rev[t + 1] = tris[t + 2]; rev[t + 2] = tris[t + 1]; }
  const parts: ModelValue['parts'] = [
    // the sheet's triangles face the viewer by their direction (as everywhere in Points); the graphics card wants them the other way round to call them front
    partOf(front, N, col, rev, 'smooth'),
    partOf(front.slice(), Nb, back, tris, 'smooth'),
  ];
  const rim = fibreRim(sv, sp);
  if (rim) parts.push(rim);
  return { kind: 'model', parts };
}

/** The white fibre rim along every edge a tear made: a ragged strip just outside the edge, plus a few spikes. */
function fibreRim(sv: PaperSolver, sp: number): ModelValue['parts'][number] | null {
  const edges = sv.tornEdges();
  if (!edges.length) return null;
  const P: number[] = [], C: number[] = [], I: number[] = [];
  const x = sv.x;
  const vtx = (px: number, py: number, pz: number, c: number): number => {
    const k = P.length / 3;
    P.push(px, py, pz);
    C.push(FIBRE[0] * c, FIBRE[1] * c, FIBRE[2] * c, 1);
    return k;
  };
  const tri = (a: number, b: number, c: number) => I.push(a, b, c);
  for (const l of edges) {
    const a = sv.la[l], b = sv.lb[l];
    const t = sv.sA[l];
    const o = sv.tris[t * 3] === a || sv.tris[t * 3] === b ? (sv.tris[t * 3 + 1] === a || sv.tris[t * 3 + 1] === b ? 2 : 1) : 0;
    const c = sv.tris[t * 3 + o];
    const ax = x[a * 3], ay = x[a * 3 + 1], az = x[a * 3 + 2];
    const ex = x[b * 3] - ax, ey = x[b * 3 + 1] - ay, ez = x[b * 3 + 2] - az;
    const len = Math.hypot(ex, ey, ez) || 1e-9;
    // the way out of the paper across this edge: in the plane of the triangle, away from its third corner
    const cx = x[c * 3] - ax, cy = x[c * 3 + 1] - ay, cz = x[c * 3 + 2] - az;
    const along = (cx * ex + cy * ey + cz * ez) / (len * len);
    let ox = -(cx - ex * along), oy = -(cy - ey * along), oz = -(cz - ez * along);
    const ol = Math.hypot(ox, oy, oz) || 1e-9;
    ox /= ol; oy /= ol; oz /= ol;
    const wA = sp * (0.2 + 0.5 * hash01(a, 21)), wB = sp * (0.2 + 0.5 * hash01(b, 21)), wM = sp * (0.2 + 0.55 * hash01(l, 22));
    const z = -sp * 0.04;
    const mx = ax + ex / 2, my = ay + ey / 2, mz = az + ez / 2;
    const shade = 0.93 + 0.07 * hash01(l, 23);
    const pa = vtx(ax, ay, az + z, shade), pb = vtx(x[b * 3], x[b * 3 + 1], x[b * 3 + 2] + z, shade), pm = vtx(mx, my, mz + z, shade);
    // the outer side wanders along the edge a little, so it is not a straight line
    const jt = (hash01(l, 24) - 0.5) * 0.5 * sp;
    const oa = vtx(ax + ox * wA, ay + oy * wA, az + oz * wA + z, shade * 0.97);
    const ob = vtx(x[b * 3] + ox * wB, x[b * 3 + 1] + oy * wB, x[b * 3 + 2] + oz * wB + z, shade * 0.97);
    const om = vtx(mx + ox * wM + (ex / len) * jt, my + oy * wM + (ey / len) * jt, mz + oz * wM + (ez / len) * jt + z, shade * 0.97);
    tri(pa, pm, om); tri(pa, om, oa);
    tri(pm, pb, ob); tri(pm, ob, om);
    // fibres: little spikes standing out of the edge, some edges have one, a few two
    const spikes = hash01(l, 25) < 0.45 ? 1 : 0;
    for (let s = 0; s < spikes + (hash01(l, 26) < 0.12 ? 1 : 0); s++) {
      const t0 = 0.15 + 0.5 * hash01(l, 27 + s), t1 = t0 + 0.14 + 0.1 * hash01(l, 29 + s);
      const reach = sp * (0.55 + 0.9 * hash01(l, 31 + s));
      const lean = (hash01(l, 33 + s) - 0.5) * 0.9 * sp;
      const s0 = vtx(ax + ex * t0 + ox * wM * 0.6, ay + ey * t0 + oy * wM * 0.6, az + ez * t0 + oz * wM * 0.6 + z, shade);
      const s1 = vtx(ax + ex * t1 + ox * wM * 0.6, ay + ey * t1 + oy * wM * 0.6, az + ez * t1 + oz * wM * 0.6 + z, shade);
      const tp = vtx(ax + ex * (t0 + t1) / 2 + ox * (wM + reach) + (ex / len) * lean, ay + ey * (t0 + t1) / 2 + oy * (wM + reach) + (ey / len) * lean, az + ez * (t0 + t1) / 2 + oz * (wM + reach) + (ez / len) * lean + z, shade * 0.95);
      tri(s0, s1, tp);
    }
  }
  const Pf = Float32Array.from(P);
  const idx = Uint32Array.from(I);
  const N = new Float32Array(Pf.length);
  for (let i = 0; i < N.length; i += 3) N[i + 2] = -1;
  return partOf(Pf, N, Float32Array.from(C), idx, 'smooth', true);
}

/* ---------------------------------- goo ---------------------------------- */

/** A unit sphere of 42 points (an icosahedron cut once). */
const SPHERE = (() => {
  const t = (1 + Math.sqrt(5)) / 2;
  const v: number[][] = [[-1, t, 0], [1, t, 0], [-1, -t, 0], [1, -t, 0], [0, -1, t], [0, 1, t], [0, -1, -t], [0, 1, -t], [t, 0, -1], [t, 0, 1], [-t, 0, -1], [-t, 0, 1]];
  let f: number[][] = [[0, 11, 5], [0, 5, 1], [0, 1, 7], [0, 7, 10], [0, 10, 11], [1, 5, 9], [5, 11, 4], [11, 10, 2], [10, 7, 6], [7, 1, 8], [3, 9, 4], [3, 4, 2], [3, 2, 6], [3, 6, 8], [3, 8, 9], [4, 9, 5], [2, 4, 11], [6, 2, 10], [8, 6, 7], [9, 8, 1]];
  const cache = new Map<string, number>();
  const mid = (a: number, b: number) => {
    const k = a < b ? `${a}_${b}` : `${b}_${a}`;
    let i = cache.get(k);
    if (i === undefined) { i = v.length; v.push([(v[a][0] + v[b][0]) / 2, (v[a][1] + v[b][1]) / 2, (v[a][2] + v[b][2]) / 2]); cache.set(k, i); }
    return i;
  };
  const g: number[][] = [];
  for (const [a, b, c] of f) { const ab = mid(a, b), bc = mid(b, c), ca = mid(c, a); g.push([a, ab, ca], [b, bc, ab], [c, ca, bc], [ab, bc, ca]); }
  f = g;
  const pos = v.map((p) => { const l = Math.hypot(p[0], p[1], p[2]); return [p[0] / l, p[1] / l, p[2] / l]; });
  return { pos, tris: f };
})();

function gooModel(sv: GooSolver, look: TearLook): ModelValue {
  const { sheet: sh, n } = sv;
  void look;
  const { stretch } = sv.stats();
  const sp = sh.spacing;
  const R0 = sp * 0.82;
  const radius = new Float32Array(n);
  for (let i = 0; i < n; i++) radius[i] = R0 * Math.max(0.3, Math.min(1, 1 / Math.pow(Math.max(1, stretch[i]), 0.9)));
  // which particles are buried (every neighbour still there and nothing stretched): their sphere cannot be seen
  const deg = new Uint16Array(n), deg0 = new Uint16Array(n);
  for (let l = 0; l < sv.L; l++) {
    deg0[sv.la[l]]++; deg0[sv.lb[l]]++;
    if (!sv.broken[l]) { deg[sv.la[l]]++; deg[sv.lb[l]]++; }
  }
  const parts: ModelValue['parts'] = [];
  const nv = SPHERE.pos.length, nt = SPHERE.tris.length;
  const drawn: number[] = [];
  for (let i = 0; i < n; i++) {
    if (!sh.present[i]) continue;
    if (deg0[i] >= 14 && deg[i] === deg0[i] && stretch[i] < 1.25) continue;
    drawn.push(i);
  }
  const m = drawn.length;
  const P = new Float32Array(m * nv * 3), NN = new Float32Array(m * nv * 3), C = new Float32Array(m * nv * 4), I = new Uint32Array(m * nt * 3);
  drawn.forEach((i, k) => {
    for (let q = 0; q < nv; q++) {
      const p = SPHERE.pos[q];
      const o = (k * nv + q) * 3;
      P[o] = sv.x[i * 3] + p[0] * radius[i];
      P[o + 1] = sv.x[i * 3 + 1] + p[1] * radius[i];
      P[o + 2] = sv.x[i * 3 + 2] + p[2] * radius[i];
      NN[o] = p[0]; NN[o + 1] = p[1]; NN[o + 2] = p[2];
      const c = (k * nv + q) * 4;
      // a little lighter on top, so a body reads as round even with flat light
      const lift = 0.92 + 0.1 * p[1];
      C[c] = sh.color[i * 4] * lift; C[c + 1] = sh.color[i * 4 + 1] * lift; C[c + 2] = sh.color[i * 4 + 2] * lift; C[c + 3] = 1;
    }
    for (let q = 0; q < nt; q++) {
      const f = SPHERE.tris[q];
      // outward means a triangle wound the way the sheet faces its viewer; the graphics card wants the opposite
      I[(k * nt + q) * 3] = k * nv + f[0]; I[(k * nt + q) * 3 + 1] = k * nv + f[2]; I[(k * nt + q) * 3 + 2] = k * nv + f[1];
    }
  });
  if (m) parts.push(partOf(P, NN, C, I, 'smooth'));
  // tubes where two spheres no longer touch
  const tubes: number[] = [];
  for (let l = 0; l < sv.L && tubes.length < MAX_TUBES; l++) {
    if (sv.broken[l]) continue;
    const a = sv.la[l], b = sv.lb[l];
    const len = Math.hypot(sv.x[a * 3] - sv.x[b * 3], sv.x[a * 3 + 1] - sv.x[b * 3 + 1], sv.x[a * 3 + 2] - sv.x[b * 3 + 2]);
    if (len > 0.9 * (radius[a] + radius[b]) && len > sv.rest0[l] * 1.7) tubes.push(l);
  }
  if (tubes.length) {
    const T = tubes.length;
    const TP = new Float32Array(T * 2 * SIDES * 3), TN = new Float32Array(T * 2 * SIDES * 3), TC = new Float32Array(T * 2 * SIDES * 4), TI = new Uint32Array(T * SIDES * 6);
    let vi = 0, ii = 0;
    for (const l of tubes) {
      const a = sv.la[l], b = sv.lb[l];
      let dx = sv.x[b * 3] - sv.x[a * 3], dy = sv.x[b * 3 + 1] - sv.x[a * 3 + 1], dz = sv.x[b * 3 + 2] - sv.x[a * 3 + 2];
      const len = Math.hypot(dx, dy, dz) || 1e-9;
      dx /= len; dy /= len; dz /= len;
      let ux = dy, uy = -dx, uz = 0;
      if (Math.hypot(ux, uy) < 1e-3) { ux = 0; uy = dz; uz = -dy; }
      const ul = Math.hypot(ux, uy, uz) || 1;
      ux /= ul; uy /= ul; uz /= ul;
      const vx = dy * uz - dz * uy, vy = dz * ux - dx * uz, vz = dx * uy - dy * ux;
      // volume stays: a strand that is twice as long is about 0.7 as thick
      const rt = Math.max(0.12 * R0, Math.min(0.85 * R0, R0 * Math.sqrt(sv.rest0[l] / len)));
      const base0 = vi;
      for (let end = 0; end < 2; end++) {
        const k = end ? b : a;
        const r = Math.min(rt * (end ? 1 : 1), radius[k]);
        for (let s = 0; s < SIDES; s++) {
          const ang = (s / SIDES) * Math.PI * 2;
          const cx = Math.cos(ang), cy = Math.sin(ang);
          const nx = ux * cx + vx * cy, ny = uy * cx + vy * cy, nz = uz * cx + vz * cy;
          TP[vi * 3] = sv.x[k * 3] + nx * r; TP[vi * 3 + 1] = sv.x[k * 3 + 1] + ny * r; TP[vi * 3 + 2] = sv.x[k * 3 + 2] + nz * r;
          TN[vi * 3] = nx; TN[vi * 3 + 1] = ny; TN[vi * 3 + 2] = nz;
          for (let q = 0; q < 3; q++) TC[vi * 4 + q] = sh.color[k * 4 + q] * 0.97;
          TC[vi * 4 + 3] = 1;
          vi++;
        }
      }
      for (let s = 0; s < SIDES; s++) {
        const s2 = (s + 1) % SIDES;
        const a0 = base0 + s, a1 = base0 + s2, b0 = base0 + SIDES + s, b1 = base0 + SIDES + s2;
        TI[ii++] = a0; TI[ii++] = b0; TI[ii++] = a1;
        TI[ii++] = a1; TI[ii++] = b0; TI[ii++] = b1;
      }
    }
    parts.push(partOf(TP.subarray(0, vi * 3).slice(), TN.subarray(0, vi * 3).slice(), TC.subarray(0, vi * 4).slice(), TI.subarray(0, ii).slice(), 'smooth', true));
  }
  return { kind: 'model', parts };
}

/** The moved points: the triangles that are whole (Paper: all of them, a tear splits points instead), colours, and how torn / stretched each point is. */
export function tearPoints(sv: TearSim): PointsValue {
  const { sheet: sh } = sv;
  const n = sv.n;
  const { torn, stretch } = sv.stats();
  const paper = sv.s.material === 'paper';
  const color = paper ? (sv as PaperSolver).pcolor : sh.color;
  const tris = paper ? (sv as PaperSolver).tris : null;
  // leave out points that take no part (a picture's clear pixels)
  const used = new Uint8Array(n);
  if (tris) for (let t = 0; t < tris.length; t++) used[tris[t]] = 1;
  else for (let i = 0; i < n; i++) used[i] = sh.present[i] ? 1 : 0;
  const map = new Int32Array(n).fill(-1);
  let m = 0;
  for (let i = 0; i < n; i++) if (used[i]) map[i] = m++;
  const P = new Float32Array(m * 3), Cd = new Float32Array(m * 4), T = new Float32Array(m), S = new Float32Array(m);
  for (let i = 0; i < n; i++) {
    const k = map[i];
    if (k < 0) continue;
    P.set(sv.x.subarray(i * 3, i * 3 + 3), k * 3);
    Cd.set(color.subarray(i * 4, i * 4 + 4), k * 4);
    T[k] = torn[i]; S[k] = stretch[i];
  }
  const attrs = { Cd: { size: 4 as const, data: Cd }, torn: { size: 1 as const, data: T }, stretch: { size: 1 as const, data: S } };
  if (!tris) return makePoints(P, attrs);
  const out = new Uint32Array(tris.length);
  for (let t = 0; t < tris.length; t++) out[t] = map[tris[t]];
  return makePoints(P, attrs, out.length ? { tris: out } : {});
}
