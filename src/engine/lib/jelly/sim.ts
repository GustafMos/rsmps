/**
 * Jelly: soft bodies by lattice shape matching (Rivers and James, "FastLSM", 2007), on the processor, deterministic and unconditionally
 * stable. All the parts of a model are ONE body: cubic cells are laid over their joint box (in scene space), the cells the triangles pass
 * through or enclose are kept, and every cell corner is a particle. Every particle has a region (the particles that share a cell with it);
 * a region is fitted rigidly to where it is now (polar decomposition, a few warm-started iterations) and pulls its particles to that fit.
 * The meshes follow their cell: trilinear weights, worked out once per mesh. The lattice starts exactly at the lowest point of the model,
 * so the floor is met where the model is, not a cell away.
 */
import type { ColliderSet } from '../liquid/colliders';
import { packColliders, pushOut, PACK_FLOATS, type PackCounts } from '../liquid/colliders';
import type { ParsedModel } from '../gen-model';
import type { ModelPart } from '../../types';

/** Lattices whose full box has at most this many corners keep every cell. */
const FULL_BOX_NODES = 600;
/** Acceleration of gravity, scene units per second squared, at Gravity 1. */
const GRAVITY = 9.8;
/** The reference substep the per-step numbers are quoted for. */
const REF_STEP = 1 / 96;

export interface JellySettings {
  drop: boolean;
  /** Drop height (drop) */
  dropHeight: number;
  /** Sideways push at frame 0, 0..1 (held) */
  kick: number;
  softness: number;
  wobble: number;
  /** Floor height in scene units, or null = no floor; `floorAuto` = the model's own lowest point */
  floor: number | 'auto' | null;
  gravity: number;
  detail: number;
  fps: number;
}

/** What one frame gives the run: the solid things and, held, where the parts are now. */
export interface JellyFrame {
  things: ColliderSet | null;
  /** per part, the move from frame 0 to this frame (12 numbers: a 3x4 matrix by rows), null = it has not moved */
  moves: (number[] | null)[];
}

export interface Lattice {
  h: number;
  lo: [number, number, number];
  cells: [number, number, number];
  /** node index of each grid corner, -1 = none */
  nodeAt: Int32Array;
  /** rest positions, 3 per node */
  rest: Float64Array;
  /** the 8 node indices of each kept cell */
  cellNodes: Int32Array;
  /** kept cell index of each grid cell, -1 = none */
  cellAt: Int32Array;
  /** the part each node belongs to (for held nodes that follow a moving model) */
  nodePart: Int32Array;
}

/** A point of scene space per part, from its mesh and matrix. */
export function scenePoints(part: ModelPart): Float64Array {
  const P = part.mesh.positions;
  const M = part.matrix;
  const out = new Float64Array(P.length);
  for (let i = 0; i < P.length; i += 3) {
    const x = P[i], y = P[i + 1], z = P[i + 2];
    out[i] = M[0] * x + M[4] * y + M[8] * z + M[12];
    out[i + 1] = M[1] * x + M[5] * y + M[9] * z + M[13];
    out[i + 2] = M[2] * x + M[6] * y + M[10] * z + M[14];
  }
  return out;
}

export function buildLattice(parts: readonly ModelPart[], points: readonly Float64Array[], detail: number): Lattice {
  const lo: [number, number, number] = [Infinity, Infinity, Infinity];
  const hi: [number, number, number] = [-Infinity, -Infinity, -Infinity];
  for (const P of points) for (let i = 0; i < P.length; i++) {
    const c = i % 3;
    if (P[i] < lo[c]) lo[c] = P[i];
    if (P[i] > hi[c]) hi[c] = P[i];
  }
  const longest = Math.max(hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2], 1e-6);
  const h = longest / Math.max(1, detail);
  const n = lo.map((v, c) => Math.max(1, Math.ceil((hi[c] - v) / h - 1e-6))) as [number, number, number];
  const [nx, ny, nz] = n;
  const total = nx * ny * nz;
  const id = (i: number, j: number, k: number) => i + nx * (j + ny * k);
  const used = new Uint8Array(total);
  const owner = new Int32Array(total).fill(-1);
  const all = (nx + 1) * (ny + 1) * (nz + 1) <= FULL_BOX_NODES;

  // the cells the triangles pass through (sampled finer than half a cell)
  const cellOf = (v: number, c: number) => Math.min(n[c] - 1, Math.max(0, Math.floor((v - lo[c]) / h)));
  parts.forEach((part, p) => {
    const P = points[p], I = part.mesh.indices;
    for (let t = 0; t < I.length; t += 3) {
      const a = I[t] * 3, b = I[t + 1] * 3, c = I[t + 2] * 3;
      const edge = Math.max(Math.hypot(P[b] - P[a], P[b + 1] - P[a + 1], P[b + 2] - P[a + 2]), Math.hypot(P[c] - P[a], P[c + 1] - P[a + 1], P[c + 2] - P[a + 2]), Math.hypot(P[c] - P[b], P[c + 1] - P[b + 1], P[c + 2] - P[b + 2]));
      const m = Math.max(1, Math.ceil(edge / (h * 0.45)));
      for (let u = 0; u <= m; u++) for (let v = 0; u + v <= m; v++) {
        const s = u / m, r = v / m, q = 1 - s - r;
        const k = id(cellOf(P[a] * q + P[b] * s + P[c] * r, 0), cellOf(P[a + 1] * q + P[b + 1] * s + P[c + 1] * r, 1), cellOf(P[a + 2] * q + P[b + 2] * s + P[c + 2] * r, 2));
        used[k] = 1;
        if (owner[k] < 0) owner[k] = p;
      }
    }
  });

  const near = (k: number): number[] => {
    const i = k % nx, j = Math.floor(k / nx) % ny, l = Math.floor(k / (nx * ny));
    const out: number[] = [];
    if (i > 0) out.push(k - 1);
    if (i < nx - 1) out.push(k + 1);
    if (j > 0) out.push(k - nx);
    if (j < ny - 1) out.push(k + nx);
    if (l > 0) out.push(k - nx * ny);
    if (l < nz - 1) out.push(k + nx * ny);
    return out;
  };
  if (all) used.fill(1);
  else {
    // what the outside cannot reach is inside
    const out = new Uint8Array(total);
    const todo: number[] = [];
    for (let k = 0; k < total; k++) {
      const i = k % nx, j = Math.floor(k / nx) % ny, l = Math.floor(k / (nx * ny));
      if (!used[k] && (i === 0 || j === 0 || l === 0 || i === nx - 1 || j === ny - 1 || l === nz - 1)) (out[k] = 1, todo.push(k));
    }
    while (todo.length) for (const q of near(todo.pop()!)) if (!used[q] && !out[q]) (out[q] = 1, todo.push(q));
    for (let k = 0; k < total; k++) if (!out[k]) used[k] = 1;
    // one piece: cells that share a corner are joined; join the others by the shortest runs of cells
    const touching = (k: number): number[] => {
      const i = k % nx, j = Math.floor(k / nx) % ny, l = Math.floor(k / (nx * ny));
      const res: number[] = [];
      for (let z = Math.max(0, l - 1); z <= Math.min(nz - 1, l + 1); z++) for (let y = Math.max(0, j - 1); y <= Math.min(ny - 1, j + 1); y++) for (let x = Math.max(0, i - 1); x <= Math.min(nx - 1, i + 1); x++) res.push(id(x, y, z));
      return res;
    };
    for (;;) {
      const first = used.indexOf(1);
      if (first < 0) break;
      const seen = new Uint8Array(total);
      const piece = [first];
      seen[first] = 1;
      for (let t = 0; t < piece.length; t++) for (const q of touching(piece[t])) if (used[q] && !seen[q]) (seen[q] = 1, piece.push(q));
      let rest = false;
      for (let k = 0; k < total; k++) if (used[k] && !seen[k]) rest = true;
      if (!rest) break;
      const from = new Int32Array(total).fill(-1);
      const wave = [...piece];
      for (const k of piece) from[k] = k;
      let found = -1;
      for (let t = 0; t < wave.length && found < 0; t++) for (const q of near(wave[t])) {
        if (from[q] >= 0) continue;
        from[q] = wave[t];
        if (used[q] && !seen[q]) { found = q; break; }
        wave.push(q);
      }
      if (found < 0) break;
      for (let k = from[found]; !seen[k]; k = from[k]) used[k] = 1;
    }
  }

  const nodeAt = new Int32Array((nx + 1) * (ny + 1) * (nz + 1)).fill(-1);
  const corner = (i: number, j: number, k: number) => i + (nx + 1) * (j + (ny + 1) * k);
  const rest: number[] = [];
  const cellNodes: number[] = [];
  const cellAt = new Int32Array(total).fill(-1);
  const nodePart: number[] = [];
  for (let k = 0; k < nz; k++) for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
    const c = id(i, j, k);
    if (!used[c]) continue;
    cellAt[c] = cellNodes.length / 8;
    for (let d = 0; d < 8; d++) {
      const x = i + (d & 1), y = j + ((d >> 1) & 1), z = k + (d >> 2);
      const g = corner(x, y, z);
      if (nodeAt[g] < 0) {
        nodeAt[g] = rest.length / 3;
        rest.push(lo[0] + x * h, lo[1] + y * h, lo[2] + z * h);
        nodePart.push(-1);
      }
      cellNodes.push(nodeAt[g]);
      if (nodePart[nodeAt[g]] < 0 && owner[c] >= 0) nodePart[nodeAt[g]] = owner[c];
    }
  }
  return { h, lo, cells: n, nodeAt, rest: Float64Array.from(rest), cellNodes: Int32Array.from(cellNodes), cellAt, nodePart: Int32Array.from(nodePart, (v) => Math.max(0, v)) };
}

/** Where a point of the rest shape sits: the 8 nodes of its cell and how much each counts. */
export interface Skin {
  nodes: Int32Array;
  weights: Float32Array;
}

export function skinPoints(L: Lattice, P: ArrayLike<number>): Skin {
  const count = P.length / 3;
  const nodes = new Int32Array(count * 8);
  const weights = new Float32Array(count * 8);
  const [nx, ny, nz] = L.cells;
  const clampI = (v: number, n: number) => Math.min(n - 1, Math.max(0, v));
  for (let v = 0; v < count; v++) {
    const g = [(P[v * 3] - L.lo[0]) / L.h, (P[v * 3 + 1] - L.lo[1]) / L.h, (P[v * 3 + 2] - L.lo[2]) / L.h];
    let i = clampI(Math.floor(g[0]), nx), j = clampI(Math.floor(g[1]), ny), k = clampI(Math.floor(g[2]), nz);
    let c = L.cellAt[i + nx * (j + ny * k)];
    if (c < 0) {
      // a point on a cell border can round into an empty neighbour: take the nearest kept cell
      let best = Infinity;
      for (let z = Math.max(0, k - 1); z <= Math.min(nz - 1, k + 1); z++) for (let y = Math.max(0, j - 1); y <= Math.min(ny - 1, j + 1); y++) for (let x = Math.max(0, i - 1); x <= Math.min(nx - 1, i + 1); x++) {
        const q = L.cellAt[x + nx * (y + ny * z)];
        const d = (g[0] - x - 0.5) ** 2 + (g[1] - y - 0.5) ** 2 + (g[2] - z - 0.5) ** 2;
        if (q >= 0 && d < best) (best = d, c = q);
      }
      if (c < 0) c = 0;
      const first = L.cellNodes[c * 8] * 3;
      i = Math.round((L.rest[first] - L.lo[0]) / L.h);
      j = Math.round((L.rest[first + 1] - L.lo[1]) / L.h);
      k = Math.round((L.rest[first + 2] - L.lo[2]) / L.h);
    }
    const fx = g[0] - i, fy = g[1] - j, fz = g[2] - k;
    for (let d = 0; d < 8; d++) {
      nodes[v * 8 + d] = L.cellNodes[c * 8 + d];
      weights[v * 8 + d] = (d & 1 ? fx : 1 - fx) * ((d >> 1) & 1 ? fy : 1 - fy) * (d >> 2 ? fz : 1 - fz);
    }
  }
  return { nodes, weights };
}

/** How the cells stretch and turn, 9 numbers per node (by columns: along x, y, z), averaged over the cells around it. */
export function nodeGradients(L: Lattice, pos: ArrayLike<number>): Float64Array {
  const count = L.rest.length / 3;
  const F = new Float64Array(count * 9);
  const seen = new Float64Array(count);
  const C = L.cellNodes;
  const f = new Float64Array(9);
  for (let c = 0; c < C.length; c += 8) {
    f.fill(0);
    for (let d = 0; d < 8; d++) {
      const o = C[c + d] * 3;
      for (let a = 0; a < 3; a++) {
        const s = ((d >> a) & 1 ? 0.25 : -0.25) / L.h;
        f[a * 3] += s * pos[o];
        f[a * 3 + 1] += s * pos[o + 1];
        f[a * 3 + 2] += s * pos[o + 2];
      }
    }
    for (let d = 0; d < 8; d++) {
      const i = C[c + d];
      seen[i]++;
      for (let e = 0; e < 9; e++) F[i * 9 + e] += f[e];
    }
  }
  for (let i = 0; i < count; i++) for (let e = 0; e < 9; e++) F[i * 9 + e] /= seen[i] || 1;
  return F;
}

/** The soft body being run: particles, their regions, and one frame's step. */
export class Jelly {
  readonly count: number;
  readonly pos: Float64Array;
  private readonly vel: Float64Array;
  private readonly prev: Float64Array;
  private readonly start: Int32Array;
  private readonly near: Int32Array;
  private readonly share: Float64Array;
  private readonly mass: Float64Array;
  private readonly quat: Float64Array;
  private readonly restCm: Float64Array;
  private readonly fit: Float64Array;
  private readonly goal: Float64Array;
  private readonly held: Uint8Array;
  private readonly substeps: number;
  private readonly iterations: number;
  private readonly pull: number;
  private readonly damping: number;
  private readonly floor: number | null;
  private readonly col = new Float32Array(PACK_FLOATS);
  private readonly tmp = new Float64Array(3);
  private lastThings: ColliderSet | null = null;
  private lastMoves: (number[] | null)[] = [];

  constructor(readonly lattice: Lattice, readonly settings: JellySettings) {
    const L = lattice;
    const count = (this.count = L.rest.length / 3);
    this.pos = Float64Array.from(L.rest);
    this.vel = new Float64Array(count * 3);
    this.prev = new Float64Array(count * 3);
    this.goal = new Float64Array(count * 12);

    // regions: the particles that share a cell with each particle
    const sets: Set<number>[] = Array.from({ length: count }, () => new Set());
    const cellsOf = new Float64Array(count);
    for (let c = 0; c < L.cellNodes.length; c += 8) for (let a = 0; a < 8; a++) {
      cellsOf[L.cellNodes[c + a]]++;
      for (let b = 0; b < 8; b++) sets[L.cellNodes[c + a]].add(L.cellNodes[c + b]);
    }
    this.mass = cellsOf.map((v) => v / 8);
    this.start = new Int32Array(count + 1);
    for (let i = 0; i < count; i++) this.start[i + 1] = this.start[i] + sets[i].size;
    this.near = new Int32Array(this.start[count]);
    for (let i = 0; i < count; i++) this.near.set([...sets[i]].sort((a, b) => a - b), this.start[i]);
    this.share = this.mass.map((m, i) => m / sets[i].size);
    this.quat = new Float64Array(count * 4);
    for (let i = 0; i < count; i++) this.quat[i * 4 + 3] = 1;
    this.restCm = new Float64Array(count * 3);
    this.fit = new Float64Array(count * 12);
    for (let r = 0; r < count; r++) {
      let m = 0, x = 0, y = 0, z = 0;
      for (let k = this.start[r]; k < this.start[r + 1]; k++) {
        const j = this.near[k], w = this.share[j];
        m += w;
        x += w * L.rest[j * 3];
        y += w * L.rest[j * 3 + 1];
        z += w * L.rest[j * 3 + 2];
      }
      this.restCm.set([x / m, y / m, z / m], r * 3);
    }

    const s = settings;
    const soft = Math.min(1, Math.max(0, s.softness));
    this.substeps = Math.min(4, Math.max(2, Math.round(96 / Math.max(1, s.fps))));
    const dt = 1 / Math.max(1, s.fps) / this.substeps;
    const k = (dt / REF_STEP) ** 2;
    this.iterations = Math.max(1, Math.round(1 + 6 * (1 - soft) ** 1.5));
    this.pull = Math.min(1, (1 - 0.8 * soft) * k);
    this.damping = Math.min(1, (0.0015 + 0.09 * (1 - s.wobble) ** 3) * (dt / REF_STEP));

    let lowest = Infinity, highest = -Infinity;
    for (let i = 0; i < count; i++) {
      lowest = Math.min(lowest, L.rest[i * 3 + 1]);
      highest = Math.max(highest, L.rest[i * 3 + 1]);
    }
    this.floor = s.floor === 'auto' ? lowest : s.floor;
    this.held = new Uint8Array(count);
    const tall = Math.max(L.h, highest - lowest);
    if (s.drop) for (let i = 0; i < count; i++) this.pos[i * 3 + 1] += s.dropHeight;
    else {
      const size = Math.max(...L.cells) * L.h;
      for (let i = 0; i < count; i++) {
        const up = L.rest[i * 3 + 1] - lowest;
        if (up <= 0.1 * tall + 1e-6) this.held[i] = 1;
        else this.vel[i * 3] = s.kick * 2.5 * size * (up / tall);
      }
    }
    if (this.floor !== null) for (let i = 0; i < count; i++) this.pos[i * 3 + 1] = Math.max(this.floor, this.pos[i * 3 + 1]);
  }

  /** One project frame. */
  step(frame: JellyFrame): void {
    const n = this.count, x = this.pos, v = this.vel, p = this.prev, L = this.lattice;
    const seconds = 1 / Math.max(1, this.settings.fps);
    const dt = seconds / this.substeps;
    const g = GRAVITY * this.settings.gravity * dt;
    const floor = this.floor;
    const margin = 0.1 * L.h;
    const counts: PackCounts = { boxes: 0, caps: 0, bodies: 0 };
    for (let s = 0; s < this.substeps; s++) {
      const t = (s + 1) / this.substeps;
      if (frame.things) {
        const [nb, nc, ns] = packColliders(this.lastThings, frame.things, t, seconds, this.col);
        counts.boxes = nb;
        counts.caps = nc;
        counts.shapes = ns;
        counts.fields = frame.things.shapes?.map((q) => q.field);
      }
      p.set(x);
      for (let i = 0; i < n; i++) {
        const o = i * 3;
        if (this.held[i]) { this.hold(i, frame.moves, t); continue; }
        v[o + 1] -= g;
        x[o] += v[o] * dt;
        x[o + 1] += v[o + 1] * dt;
        x[o + 2] += v[o + 2] * dt;
      }
      for (let it = 0; it < this.iterations; it++) this.match();
      for (let i = 0; i < n; i++) {
        if (this.held[i]) continue;
        const o = i * 3;
        let touch = false;
        if (frame.things && pushOut(this.col, counts, margin, x[o], x[o + 1], x[o + 2], this.tmp)) {
          x[o] = this.tmp[0];
          x[o + 1] = this.tmp[1];
          x[o + 2] = this.tmp[2];
          touch = true;
        }
        if (floor !== null && x[o + 1] <= floor) {
          x[o + 1] = floor;
          touch = true;
        }
        if (touch) {
          // rubbing: a touching particle keeps little of its sideways slide
          x[o] = p[o] + (x[o] - p[o]) * 0.55;
          x[o + 2] = p[o + 2] + (x[o + 2] - p[o + 2]) * 0.55;
        }
      }
      for (let i = 0; i < n * 3; i++) v[i] = (x[i] - p[i]) / dt;
      this.damp(dt);
    }
    this.lastThings = frame.things;
    this.lastMoves = frame.moves;
  }

  /** A held particle goes where the wired model is now. */
  private hold(i: number, moves: (number[] | null)[], t: number): void {
    const part = this.lattice.nodePart[i], o = i * 3, R = this.lattice.rest;
    const at = (m: number[] | null | undefined, c: number) => (m ? m[c * 4] * R[o] + m[c * 4 + 1] * R[o + 1] + m[c * 4 + 2] * R[o + 2] + m[c * 4 + 3] : R[o + c]);
    for (let c = 0; c < 3; c++) {
      const a = at(this.lastMoves[part], c);
      this.pos[o + c] = a + (at(moves[part], c) - a) * t;
    }
  }

  /** Fit every region rigidly and pull the particles toward the fits. */
  private match(): void {
    const n = this.count, x = this.pos, R = this.lattice.rest, { start, near, share, quat, restCm, fit, goal } = this;
    for (let r = 0; r < n; r++) {
      let m = 0, cx = 0, cy = 0, cz = 0;
      let a0 = 0, a1 = 0, a2 = 0, a3 = 0, a4 = 0, a5 = 0, a6 = 0, a7 = 0, a8 = 0;
      for (let k = start[r]; k < start[r + 1]; k++) {
        const j = near[k], w = share[j], o = j * 3;
        const px = w * x[o], py = w * x[o + 1], pz = w * x[o + 2];
        const qx = R[o] - restCm[r * 3], qy = R[o + 1] - restCm[r * 3 + 1], qz = R[o + 2] - restCm[r * 3 + 2];
        m += w;
        cx += px; cy += py; cz += pz;
        // columns of A: along the rest x, y, z
        a0 += px * qx; a1 += py * qx; a2 += pz * qx;
        a3 += px * qy; a4 += py * qy; a5 += pz * qy;
        a6 += px * qz; a7 += py * qz; a8 += pz * qz;
      }
      cx /= m; cy /= m; cz /= m;
      // (the rest offsets sum to zero, so the centre drops out of A)
      let qx = quat[r * 4], qy = quat[r * 4 + 1], qz = quat[r * 4 + 2], qw = quat[r * 4 + 3];
      let r0 = 0, r1 = 0, r2 = 0, r3 = 0, r4 = 0, r5 = 0, r6 = 0, r7 = 0, r8 = 0;
      const rotation = () => {
        r0 = 1 - 2 * (qy * qy + qz * qz); r1 = 2 * (qx * qy + qz * qw); r2 = 2 * (qx * qz - qy * qw);
        r3 = 2 * (qx * qy - qz * qw); r4 = 1 - 2 * (qx * qx + qz * qz); r5 = 2 * (qy * qz + qx * qw);
        r6 = 2 * (qx * qz + qy * qw); r7 = 2 * (qy * qz - qx * qw); r8 = 1 - 2 * (qx * qx + qy * qy);
      };
      for (let it = 0; it < 4; it++) {
        rotation();
        const d = Math.abs(r0 * a0 + r1 * a1 + r2 * a2 + r3 * a3 + r4 * a4 + r5 * a5 + r6 * a6 + r7 * a7 + r8 * a8) + 1e-12;
        const wx = (r1 * a2 - r2 * a1 + r4 * a5 - r5 * a4 + r7 * a8 - r8 * a7) / d;
        const wy = (r2 * a0 - r0 * a2 + r5 * a3 - r3 * a5 + r8 * a6 - r6 * a8) / d;
        const wz = (r0 * a1 - r1 * a0 + r3 * a4 - r4 * a3 + r6 * a7 - r7 * a6) / d;
        const w = Math.hypot(wx, wy, wz);
        if (w < 1e-4) break;
        const s = Math.sin(Math.min(w, 1.5) / 2) / w, c = Math.cos(Math.min(w, 1.5) / 2);
        const ex = wx * s, ey = wy * s, ez = wz * s;
        const nx = c * qx + ex * qw + ey * qz - ez * qy;
        const ny = c * qy - ex * qz + ey * qw + ez * qx;
        const nz = c * qz + ex * qy - ey * qx + ez * qw;
        const nw = c * qw - ex * qx - ey * qy - ez * qz;
        const len = Math.hypot(nx, ny, nz, nw) || 1;
        qx = nx / len; qy = ny / len; qz = nz / len; qw = nw / len;
      }
      rotation();
      quat[r * 4] = qx; quat[r * 4 + 1] = qy; quat[r * 4 + 2] = qz; quat[r * 4 + 3] = qw;
      const tx = restCm[r * 3], ty = restCm[r * 3 + 1], tz = restCm[r * 3 + 2];
      fit[r * 12] = r0; fit[r * 12 + 1] = r1; fit[r * 12 + 2] = r2;
      fit[r * 12 + 3] = r3; fit[r * 12 + 4] = r4; fit[r * 12 + 5] = r5;
      fit[r * 12 + 6] = r6; fit[r * 12 + 7] = r7; fit[r * 12 + 8] = r8;
      fit[r * 12 + 9] = cx - (r0 * tx + r3 * ty + r6 * tz);
      fit[r * 12 + 10] = cy - (r1 * tx + r4 * ty + r7 * tz);
      fit[r * 12 + 11] = cz - (r2 * tx + r5 * ty + r8 * tz);
    }
    for (let j = 0; j < n; j++) {
      if (this.held[j]) continue;
      goal.fill(0, 0, 12);
      for (let k = start[j]; k < start[j + 1]; k++) {
        const r = near[k] * 12;
        for (let e = 0; e < 12; e++) goal[e] += fit[r + e];
      }
      const o = j * 3, inv = this.pull / (start[j + 1] - start[j]), size = start[j + 1] - start[j];
      const gx = goal[0] * R[o] + goal[3] * R[o + 1] + goal[6] * R[o + 2] + goal[9];
      const gy = goal[1] * R[o] + goal[4] * R[o + 1] + goal[7] * R[o + 2] + goal[10];
      const gz = goal[2] * R[o] + goal[5] * R[o + 1] + goal[8] * R[o + 2] + goal[11];
      x[o] += (gx - x[o] * size) * inv;
      x[o + 1] += (gy - x[o + 1] * size) * inv;
      x[o + 2] += (gz - x[o + 2] * size) * inv;
    }
  }

  /** Damp the wobble only: the body's own flight and spin are kept (Muller et al., position based dynamics). */
  private damp(dt: number): void {
    const n = this.count, x = this.pos, v = this.vel, m = this.mass;
    let M = 0, cx = 0, cy = 0, cz = 0, ux = 0, uy = 0, uz = 0;
    for (let i = 0; i < n; i++) {
      const o = i * 3, w = m[i];
      M += w;
      cx += w * x[o]; cy += w * x[o + 1]; cz += w * x[o + 2];
      ux += w * v[o]; uy += w * v[o + 1]; uz += w * v[o + 2];
    }
    cx /= M; cy /= M; cz /= M; ux /= M; uy /= M; uz /= M;
    let lx = 0, ly = 0, lz = 0, xx = 0, yy = 0, zz = 0, xy = 0, xz = 0, yz = 0;
    for (let i = 0; i < n; i++) {
      const o = i * 3, w = m[i];
      const rx = x[o] - cx, ry = x[o + 1] - cy, rz = x[o + 2] - cz;
      lx += w * (ry * v[o + 2] - rz * v[o + 1]);
      ly += w * (rz * v[o] - rx * v[o + 2]);
      lz += w * (rx * v[o + 1] - ry * v[o]);
      xx += w * (ry * ry + rz * rz); yy += w * (rx * rx + rz * rz); zz += w * (rx * rx + ry * ry);
      xy -= w * rx * ry; xz -= w * rx * rz; yz -= w * ry * rz;
    }
    const det = xx * (yy * zz - yz * yz) - xy * (xy * zz - yz * xz) + xz * (xy * yz - yy * xz);
    let wx = 0, wy = 0, wz = 0;
    if (Math.abs(det) > 1e-12) {
      wx = ((yy * zz - yz * yz) * lx + (xz * yz - xy * zz) * ly + (xy * yz - xz * yy) * lz) / det;
      wy = ((xz * yz - xy * zz) * lx + (xx * zz - xz * xz) * ly + (xy * xz - xx * yz) * lz) / det;
      wz = ((xy * yz - xz * yy) * lx + (xy * xz - xx * yz) * ly + (xx * yy - xy * xy) * lz) / det;
    }
    const k = this.damping, air = 1 - 0.1 * dt;
    for (let i = 0; i < n; i++) {
      if (this.held[i]) continue;
      const o = i * 3;
      const rx = x[o] - cx, ry = x[o + 1] - cy, rz = x[o + 2] - cz;
      v[o] = (v[o] + k * (ux + wy * rz - wz * ry - v[o])) * air;
      v[o + 1] = (v[o + 1] + k * (uy + wz * rx - wx * rz - v[o + 1])) * air;
      v[o + 2] = (v[o + 2] + k * (uz + wx * ry - wy * rx - v[o + 2])) * air;
    }
  }
}

/* ---- the meshes ----------------------------------------------------------------------------------------------------------- */

interface PartSkin extends Skin {
  /** rest normals in scene space, 3 per vertex */
  normals: Float32Array;
  indices: Uint32Array;
}

/** A part's mesh bound to the lattice (done once). A mirrored placement gets its triangles turned over, the output matrix being identity. */
export function bindPart(L: Lattice, part: ModelPart, points: Float64Array): PartSkin {
  const M = part.matrix;
  // the cofactor matrix carries normals (by columns)
  const c = [M[5] * M[10] - M[6] * M[9], M[6] * M[8] - M[4] * M[10], M[4] * M[9] - M[5] * M[8], M[9] * M[2] - M[10] * M[1], M[10] * M[0] - M[8] * M[2], M[8] * M[1] - M[9] * M[0], M[1] * M[6] - M[2] * M[5], M[2] * M[4] - M[0] * M[6], M[0] * M[5] - M[1] * M[4]];
  const mirrored = M[0] * c[0] + M[1] * c[1] + M[2] * c[2] < 0;
  const sign = mirrored ? -1 : 1;
  const N = part.mesh.normals;
  const normals = new Float32Array(N.length);
  for (let i = 0; i < N.length; i += 3) {
    const x = sign * (c[0] * N[i] + c[3] * N[i + 1] + c[6] * N[i + 2]);
    const y = sign * (c[1] * N[i] + c[4] * N[i + 1] + c[7] * N[i + 2]);
    const z = sign * (c[2] * N[i] + c[5] * N[i + 1] + c[8] * N[i + 2]);
    const l = Math.hypot(x, y, z) || 1;
    normals[i] = x / l; normals[i + 1] = y / l; normals[i + 2] = z / l;
  }
  let indices = part.mesh.indices;
  if (mirrored) {
    indices = indices.slice();
    for (let t = 0; t < indices.length; t += 3) {
      const a = indices[t + 1];
      indices[t + 1] = indices[t + 2];
      indices[t + 2] = a;
    }
  }
  return { ...skinPoints(L, points), normals, indices };
}

/** The part's mesh in the shape the lattice has now: same topology, uvs, colours, materials and groups. */
export function skinMesh(mesh: ParsedModel, s: PartSkin, pos: ArrayLike<number>, grad: Float64Array, liveKey: string, bounds: ParsedModel['bounds']): ParsedModel {
  const count = s.weights.length / 8;
  const positions = new Float32Array(count * 3);
  const normals = new Float32Array(count * 3);
  const f = new Float64Array(9);
  for (let v = 0; v < count; v++) {
    let x = 0, y = 0, z = 0;
    f.fill(0);
    for (let d = 0; d < 8; d++) {
      const i = s.nodes[v * 8 + d], w = s.weights[v * 8 + d];
      x += w * pos[i * 3];
      y += w * pos[i * 3 + 1];
      z += w * pos[i * 3 + 2];
      for (let e = 0; e < 9; e++) f[e] += w * grad[i * 9 + e];
    }
    positions[v * 3] = x;
    positions[v * 3 + 1] = y;
    positions[v * 3 + 2] = z;
    const a = s.normals[v * 3], b = s.normals[v * 3 + 1], c = s.normals[v * 3 + 2];
    const nx = a * (f[4] * f[8] - f[5] * f[7]) + b * (f[7] * f[2] - f[8] * f[1]) + c * (f[1] * f[5] - f[2] * f[4]);
    const ny = a * (f[5] * f[6] - f[3] * f[8]) + b * (f[8] * f[0] - f[6] * f[2]) + c * (f[2] * f[3] - f[0] * f[5]);
    const nz = a * (f[3] * f[7] - f[4] * f[6]) + b * (f[6] * f[1] - f[7] * f[0]) + c * (f[0] * f[4] - f[1] * f[3]);
    const l = Math.hypot(nx, ny, nz) || 1;
    normals[v * 3] = nx / l;
    normals[v * 3 + 1] = ny / l;
    normals[v * 3 + 2] = nz / l;
  }
  const { rig, skin, clips, morph, liveColors, ...keep } = mesh;
  void rig; void skin; void clips; void morph; void liveColors;
  return { ...keep, positions, normals, indices: s.indices, bounds, liveKey };
}
