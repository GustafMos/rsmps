/**
 * Tear Apart: the torn sheet as a 3D Model (what the picture shows, and what a 3D Model wire carries) and as a Points value.
 *  - Paper: a front (the printed side, matte) and a slightly darker, off-white back. Along every edge that tearing made there is a thin
 *    white rim of paper fibres just outside the edge: a strip with a jagged outer side and a few little spikes, and the print next to a tear
 *    fades toward white (the paper under the ink). That white edge is what makes a rip read as paper and not as a clean cut.
 *  - Goo: one smooth glossy surface built from the particles and the stretched links (an implicit surface, see goo-surface.ts), so the
 *    slime reads as one gooey body, and a stretched part thins to threads.
 */
import type { ModelValue, PointsValue } from '../../types';
import { computeBounds, DEFAULT_MATERIAL, type ParsedModel } from '../gen-model';
import { makePoints } from '../points';
import { hash01 } from './common';
import type { GooSolver } from './goo';
import { gooSurface } from './goo-surface';
import type { FibreSolver } from './fibre';
import type { PaperSolver } from './paper';
import type { TearSim } from './common';

const IDENTITY = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
const mix = (a: number, b: number, t: number) => a + (b - a) * t;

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

function partOf(positions: Float32Array, normals: Float32Array, colors: Float32Array, indices: Uint32Array, shading: 'smooth' | 'flat' | 'unlit', doubleSided = false): ModelValue['parts'][number] {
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

const FIBRE: [number, number, number] = [0.97, 0.96, 0.93];
/** Stringy: the pale pink of a torn edge, and the darker back of the slab. */
const MEAT_PALE: [number, number, number] = [0.88, 0.58, 0.56];
const MEAT_BACK: [number, number, number] = [0.5, 0.12, 0.13];

function paperModel(sv: PaperSolver): ModelValue {
  const stringy = sv.s.material === 'stringy';
  const n = sv.n;
  const tris = sv.tris;
  if (!tris.length) return { kind: 'model', parts: [] };
  const sp = sv.sheet.spacing;
  const open = sv.slitOpen();
  const front = Float32Array.from(sv.x.subarray(0, n * 3));
  const col = new Float32Array(n * 4);
  const back = new Float32Array(n * 4);
  for (let i = 0; i < n; i++) {
    let t = sv.torn[i];
    if (sv.slitPoint[sv.origOf[i]]) t *= open;
    // the print fades toward the white of the paper under it right at a tear
    const fade = stringy ? t * (0.3 + 0.25 * hash01(i, 13)) : t * (0.5 + 0.3 * hash01(i, 13));
    const lum = 0.299 * sv.pcolor[i * 4] + 0.587 * sv.pcolor[i * 4 + 1] + 0.114 * sv.pcolor[i * 4 + 2];
    for (let q = 0; q < 3; q++) {
      col[i * 4 + q] = mix(sv.pcolor[i * 4 + q], stringy ? MEAT_PALE[q] : FIBRE[q], fade);
      back[i * 4 + q] = stringy ? mix(MEAT_BACK[q] * (0.8 + 0.4 * lum), MEAT_PALE[q], t * 0.5) : mix([0.9, 0.88, 0.82][q] * (0.84 + 0.16 * lum), FIBRE[q], t * 0.7);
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
  if (stringy) {
    const strands = strandRibbons(sv as unknown as FibreSolver);
    if (strands) parts.push(strands);
  } else {
    const rim = fibreRim(sv, sp);
    if (rim) parts.push(rim);
  }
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
  const open = sv.slitOpen();
  for (const l of edges) {
    const k = sv.slitLink[l] ? open : 1;
    if (k <= 0) continue;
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
    const wA = k * sp * (0.1 + 0.25 * hash01(a, 21)), wB = k * sp * (0.1 + 0.25 * hash01(b, 21)), wM = k * sp * (0.1 + 0.28 * hash01(l, 22));
    const z = -sp * 0.04;
    const mx = ax + ex / 2, my = ay + ey / 2, mz = az + ez / 2;
    const shade = 0.93 + 0.07 * hash01(l, 23);
    const pa = vtx(ax, ay, az + z, shade), pb = vtx(x[b * 3], x[b * 3 + 1], x[b * 3 + 2] + z, shade), pm = vtx(mx, my, mz + z, shade);
    // the outer side wanders along the edge a little, so it is not a straight line
    const jt = (hash01(l, 24) - 0.5) * 0.25 * sp;
    const oa = vtx(ax + ox * wA, ay + oy * wA, az + oz * wA + z, shade * 0.97);
    const ob = vtx(x[b * 3] + ox * wB, x[b * 3 + 1] + oy * wB, x[b * 3 + 2] + oz * wB + z, shade * 0.97);
    const om = vtx(mx + ox * wM + (ex / len) * jt, my + oy * wM + (ey / len) * jt, mz + oz * wM + (ez / len) * jt + z, shade * 0.97);
    tri(pa, pm, om); tri(pa, om, oa);
    tri(pm, pb, ob); tri(pm, ob, om);
    // fibres: little spikes standing out of the edge, some edges have one, a few two
    const spikes = hash01(l, 25) < 0.3 ? 1 : 0;
    for (let s = 0; s < spikes; s++) {
      const t0 = 0.15 + 0.5 * hash01(l, 27 + s), t1 = t0 + 0.14 + 0.1 * hash01(l, 29 + s);
      const reach = k * sp * (0.3 + 0.5 * hash01(l, 31 + s));
      const lean = (hash01(l, 33 + s) - 0.5) * 0.9 * sp;
      const s0 = vtx(ax + ex * t0 + ox * wM * 0.6, ay + ey * t0 + oy * wM * 0.6, az + ez * t0 + oz * wM * 0.6 + z, shade);
      const s1 = vtx(ax + ex * t1 + ox * wM * 0.6, ay + ey * t1 + oy * wM * 0.6, az + ez * t1 + oz * wM * 0.6 + z, shade);
      const tp = vtx(ax + ex * (t0 + t1) / 2 + ox * (wM + reach) + (ex / len) * lean, ay + ey * (t0 + t1) / 2 + oy * (wM + reach) + (ey / len) * lean, az + ez * (t0 + t1) / 2 + oz * (wM + reach) + (ez / len) * lean + z, shade * 0.95);
      tri(s0, s1, tp);
    }
  }
  const Pf = Float32Array.from(P);
  // every rim triangle is drawn both ways round and left unlit: the fibres are a plain near-white, not shaded grey, whichever way they lie
  const both: number[] = [];
  for (let t = 0; t < I.length; t += 3) both.push(I[t], I[t + 1], I[t + 2], I[t], I[t + 2], I[t + 1]);
  const idx = Uint32Array.from(both);
  const N = new Float32Array(Pf.length);
  for (let i = 0; i < N.length; i += 3) N[i + 2] = -1;
  return partOf(Pf, N, Float32Array.from(C), idx, 'unlit', false);
}

/**
 * The strands of Stringy as ribbons that face the camera, through the chain points (smoothed): thick at the roots (a little peak where a
 * strand takes hold), thin in the middle, and thinner the more the strand is stretched. Three vertices across, the middle lit and the edges
 * darker, so a strand reads round, not as flat tape. A strand thicker than a few times the median is drawn as two to four thinner ribbons
 * fanned out from spread roots (a cord that unravels). Each takes the colour of the sheet at its root, lightened, with its own tone (plus or
 * minus a seventh) and a few pale sinews. Unlit (never glossy).
 */
const WIDTH_CAP = 4;
function strandRibbons(sv: FibreSolver): ModelValue['parts'][number] | null {
  const P: number[] = [], C: number[] = [], I: number[] = [];
  const pc = (sv as unknown as PaperSolver).pcolor;
  const light = (c: number) => c + (1 - c) * 0.3;
  const med = sv.thicknessMedian;
  const spline = (pts: Float32Array): number[] => {
    const m = pts.length / 3, out: number[] = [];
    const at = (k: number, c: number) => pts[Math.max(0, Math.min(m - 1, k)) * 3 + c];
    for (let k = 0; k < m - 1; k++) {
      for (let s = 0; s < 3; s++) {
        const t = s / 3, t2 = t * t, t3 = t2 * t;
        for (let c = 0; c < 3; c++) {
          const p0 = at(k - 1, c), p1 = at(k, c), p2 = at(k + 1, c), p3 = at(k + 2, c);
          out.push(0.5 * (2 * p1 + (-p0 + p2) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2 + (-p0 + 3 * p1 - 3 * p2 + p3) * t3));
        }
      }
    }
    for (let c = 0; c < 3; c++) out.push(at(m - 1, c));
    return out;
  };
  const PALE = [0.97, 0.88, 0.84];
  for (let i = 0; i < sv.strandCount; i++) {
    const info = sv.strandPaths(i);
    if (!info) continue;
    const [ra, rb] = sv.roots(i);
    // this strand's own tone, and one in ten is a pale sinew
    const tone = 1 + 0.15 * (hash01(i, 71) * 2 - 1);
    const sinew = hash01(i, 72) < 0.1 ? 0.55 + 0.25 * hash01(i, 73) : 0;
    // the drawn width is capped at WIDTH_CAP times the median, so a thick strand is a bundle of thinner ribbons
    const n = Math.max(1, Math.min(4, Math.ceil(info.widthK / (WIDTH_CAP * med))));
    for (let pi = 0; pi < info.paths.length; pi++) {
      const pts = spline(info.paths[pi]);
      const m = pts.length / 3;
      if (m < 2) continue;
      // colour at the two ends: the root's own colour lightened (a stub is all of its own root's colour)
      const from = info.held ? ra : pi === 0 ? ra : rb, to = info.held ? rb : from;
      for (let r = 0; r < n; r++) {
        const base = P.length / 3;
        const rt = (r - (n - 1) / 2) / Math.max(1, n);
        const rtone = tone * (1 + 0.06 * (hash01(i * 8 + r, 74) * 2 - 1));
        for (let k = 0; k < m; k++) {
          const a = Math.max(0, k - 1), b = Math.min(m - 1, k + 1);
          let tx = pts[b * 3] - pts[a * 3], ty = pts[b * 3 + 1] - pts[a * 3 + 1];
          const tl = Math.hypot(tx, ty);
          if (tl < 1e-9) { tx = 1; ty = 0; } else { tx /= tl; ty /= tl; }
          const s = k / (m - 1);
          const mid = Math.abs(2 * s - 1);
          // how close to a root (0..1): the roots of a held strand are both ends, a stub has one
          const root = info.held ? mid * mid * mid : 1 - s;
          // the bundle's half width here; a root carries a little peak (wider for a short stretch next to it)
          const peak = 1 + 1.1 * Math.max(0, 1 - (info.held ? 1 - mid : s) / 0.08);
          const w2 = 0.5 * info.widthK * (info.held ? 0.45 + 0.55 * root : 1 - 0.75 * s) * peak;
          // a ribbon of the bundle: thinner, and fanned out from the roots (a little off parallel along its length)
          const hw = Math.max(0.004, Math.min(0.5 * WIDTH_CAP * med, (w2 / n) * (n > 1 ? 1.15 : 1)));
          const off = n > 1 ? rt * 2 * w2 * (1 + 1.5 * root * root) + 0.12 * w2 * Math.sin(r * 2.1 + s * 6 + i) : 0;
          const nx = -ty, ny = tx;
          const cxp = pts[k * 3] + nx * off, cyp = pts[k * 3 + 1] + ny * off;
          // behind the sheet: the part inside the meat is hidden, the strands come out of the torn edge
          const z = pts[k * 3 + 2] + 0.02 - r * 0.0015;
          const mixc = info.held ? s : 0;
          // three across: the edges darker than the middle
          for (const [side, shade] of [[-1, 0.7], [0, 1.08], [1, 0.7]] as const) {
            P.push(cxp + nx * hw * side, cyp + ny * hw * side, z);
            for (let q = 0; q < 3; q++) {
              const c0 = light(mix(pc[from * 4 + q], pc[to * 4 + q], mixc)) * rtone;
              C.push(Math.min(1, mix(c0, PALE[q], sinew) * shade));
            }
            C.push(1);
          }
        }
        for (let k = 0; k < m - 1; k++) {
          const a = base + k * 3, b = a + 3;
          // two quads (left half, right half) per step, both ways round
          I.push(a, a + 1, b, a + 1, b + 1, b, a + 1, a + 2, b + 1, a + 2, b + 2, b + 1);
          I.push(a, b, a + 1, a + 1, b, b + 1, a + 1, b + 1, a + 2, a + 2, b + 1, b + 2);
        }
      }
    }
  }
  if (!P.length) return null;
  const Pf = Float32Array.from(P);
  const N = new Float32Array(Pf.length);
  for (let i = 0; i < N.length; i += 3) N[i + 2] = -1;
  return partOf(Pf, N, Float32Array.from(C), Uint32Array.from(I), 'unlit', false);
}

/* ---------------------------------- goo ---------------------------------- */

const lerp3 = (a: number, b: number, t: number) => a + (b - a) * t;

/**
 * The slime as one smooth, glossy surface (see goo-surface.ts). Colour: a deeper, more saturated colour where the surface faces the
 * viewer (the thick part you look into), lighter and a little glassy toward the rim, so it reads wet and a bit see-through.
 */
function gooModel(sv: GooSolver, look: TearLook): ModelValue {
  const surf = gooSurface(sv, look.gooColor);
  if (!surf) return { kind: 'model', parts: [] };
  const m = surf.positions.length / 3;
  const C = new Float32Array(m * 4);
  const N = surf.normals;
  for (let q = 0; q < m; q++) {
    // the camera looks along +z; a normal turned toward it has z < 0
    const facing = Math.max(0, Math.min(1, -N[q * 3 + 2]));
    const rim = Math.pow(1 - facing, 1.6);
    const r = surf.colors[q * 3], g = surf.colors[q * 3 + 1], b = surf.colors[q * 3 + 2];
    const lum = 0.299 * r + 0.587 * g + 0.114 * b;
    const sat = 1.25;
    // deep core: darker and richer; rim: lighter, toward a pale glassy tint
    const core = [Math.max(0, lerp3(lum, r, sat) * 0.82), Math.max(0, lerp3(lum, g, sat) * 0.82), Math.max(0, lerp3(lum, b, sat) * 0.82)];
    const edge = [lerp3(r, 0.92, 0.38), lerp3(g, 1, 0.38), lerp3(b, 0.85, 0.38)];
    C[q * 4] = lerp3(core[0], edge[0], rim); C[q * 4 + 1] = lerp3(core[1], edge[1], rim); C[q * 4 + 2] = lerp3(core[2], edge[2], rim); C[q * 4 + 3] = 1;
  }
  // outward means counter-clockwise seen from outside; the graphics card wants the opposite
  const idx = new Uint32Array(surf.indices.length);
  for (let t = 0; t < idx.length; t += 3) { idx[t] = surf.indices[t]; idx[t + 1] = surf.indices[t + 2]; idx[t + 2] = surf.indices[t + 1]; }
  return { kind: 'model', parts: [partOf(surf.positions, surf.normals, C, idx, 'smooth')] };
}

/** The moved points: the triangles that are whole (Paper: all of them, a tear splits points instead), colours, and how torn / stretched each point is. */
export function tearPoints(sv: TearSim): PointsValue {
  const { sheet: sh } = sv;
  const n = sv.n;
  const { torn, stretch } = sv.stats();
  const paper = sv.s.material !== 'goo';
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
  const fr = sh.frame;
  for (let i = 0; i < n; i++) {
    const k = map[i];
    if (k < 0) continue;
    if (fr) {
      // turn the sheet back to where the wired points were: p = M^T (p_sheet / scale) + c
      const sx = sv.x[i * 3] / fr.scale, sy = sv.x[i * 3 + 1] / fr.scale, sz = sv.x[i * 3 + 2] / fr.scale;
      for (let j = 0; j < 3; j++) P[k * 3 + j] = fr.M[j] * sx + fr.M[3 + j] * sy + fr.M[6 + j] * sz + fr.c[j];
    } else P.set(sv.x.subarray(i * 3, i * 3 + 3), k * 3);
    Cd.set(color.subarray(i * 4, i * 4 + 4), k * 4);
    T[k] = torn[i]; S[k] = stretch[i];
  }
  const attrs = { Cd: { size: 4 as const, data: Cd }, torn: { size: 1 as const, data: T }, stretch: { size: 1 as const, data: S } };
  if (!tris) return makePoints(P, attrs);
  const out = new Uint32Array(tris.length);
  for (let t = 0; t < tris.length; t++) out[t] = map[tris[t]];
  return makePoints(P, attrs, out.length ? { tris: out } : {});
}
