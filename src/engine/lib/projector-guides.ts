/**
 * Projector Camera helpers (pure, no GPU): the model's feature edges in world space, the default front camera, and a small CPU
 * drawing of the guides (edges seen through the solved camera, numbered crosses at the aimed positions, rings where the camera puts
 * the model points). The node uploads the result once per change of params or model.
 */
import type { CameraValue, ModelValue } from '../types';
import { cameraBasis, type V3 } from './gen-camera';
import { worldBox } from './sculpt';

export const MAX_EDGES = 20000;
const MAX_TRIANGLES = 300000;

export interface ModelEdges {
  /** 6 numbers per edge, world space. */
  edges: Float32Array;
  /** Unique end points of those edges, xyz each. */
  vertices: Float32Array;
  min: V3;
  max: V3;
}

/** Feature edges (sharp creases, borders, or the modeler's own polygon edges) of every part, in scene space, capped. */
export function modelEdges(model: ModelValue | null | undefined): ModelEdges {
  const parts = (model?.parts ?? []).filter((q) => q.mesh && q.mesh.indices.length >= 3 && !q.catcher && !q.liquid);
  if (!parts.length) return { edges: new Float32Array(0), vertices: new Float32Array(0), min: [0, 0, 0], max: [0, 0, 0] };
  const box = worldBox(parts.map((q) => ({ bounds: q.mesh.bounds, matrix: q.matrix })));
  const diag = Math.hypot(box.max[0] - box.min[0], box.max[1] - box.min[1], box.max[2] - box.min[2]) || 1;
  const quant = diag * 1e-5;
  const weld = new Map<string, number>();
  const pos: number[] = [];
  const edgeList: { a: number; b: number; len: number }[] = [];
  for (const part of parts) {
    const m = part.matrix;
    const src = part.mesh.positions;
    const nv = Math.floor(src.length / 3);
    const id = new Int32Array(nv);
    for (let v = 0; v < nv; v++) {
      const x = src[v * 3], y = src[v * 3 + 1], z = src[v * 3 + 2];
      const wx = m[0] * x + m[4] * y + m[8] * z + m[12];
      const wy = m[1] * x + m[5] * y + m[9] * z + m[13];
      const wz = m[2] * x + m[6] * y + m[10] * z + m[14];
      const key = `${Math.round(wx / quant)},${Math.round(wy / quant)},${Math.round(wz / quant)}`;
      let w = weld.get(key);
      if (w === undefined) {
        w = pos.length / 3;
        weld.set(key, w);
        pos.push(wx, wy, wz);
      }
      id[v] = w;
    }
    const seen = new Set<number>();
    const add = (a: number, b: number) => {
      if (a === b) return;
      const lo = Math.min(a, b), hi = Math.max(a, b);
      const k = lo * 4294967296 + hi;
      if (seen.has(k)) return;
      seen.add(k);
      edgeList.push({ a: lo, b: hi, len: Math.hypot(pos[lo * 3] - pos[hi * 3], pos[lo * 3 + 1] - pos[hi * 3 + 1], pos[lo * 3 + 2] - pos[hi * 3 + 2]) });
    };
    const wire = part.mesh.wireIndices;
    if (wire && wire.length >= 2) {
      for (let i = 0; i + 1 < wire.length; i += 2) add(id[wire[i]], id[wire[i + 1]]);
      continue;
    }
    const idx = part.mesh.indices;
    const tris = Math.floor(idx.length / 3);
    const stride = Math.max(1, Math.ceil(tris / MAX_TRIANGLES));
    // edge -> first face normal, how many faces share it, and whether they bend (a crease)
    const seenEdge = new Map<number, { n: V3; count: number; crease: boolean }>();
    for (let t = 0; t < tris; t += stride) {
      const ia = id[idx[t * 3]], ib = id[idx[t * 3 + 1]], ic = id[idx[t * 3 + 2]];
      const ax = pos[ia * 3], ay = pos[ia * 3 + 1], az = pos[ia * 3 + 2];
      const ux = pos[ib * 3] - ax, uy = pos[ib * 3 + 1] - ay, uz = pos[ib * 3 + 2] - az;
      const vx = pos[ic * 3] - ax, vy = pos[ic * 3 + 1] - ay, vz = pos[ic * 3 + 2] - az;
      let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
      const l = Math.hypot(nx, ny, nz);
      if (l < 1e-18) continue;
      nx /= l; ny /= l; nz /= l;
      for (const [p, q] of [[ia, ib], [ib, ic], [ic, ia]]) {
        if (p === q) continue;
        const lo = Math.min(p, q), hi = Math.max(p, q);
        const k = lo * 4294967296 + hi;
        const e = seenEdge.get(k);
        if (!e) seenEdge.set(k, { n: [nx, ny, nz], count: 1, crease: false });
        else {
          e.count++;
          if (e.n[0] * nx + e.n[1] * ny + e.n[2] * nz <= 0.9) e.crease = true;
        }
      }
    }
    const feature: number[] = [];
    for (const [k, e] of seenEdge) if (e.count !== 2 || e.crease) feature.push(k);
    for (const k of feature) add(Math.floor(k / 4294967296), k % 4294967296);
  }
  edgeList.sort((p, q) => q.len - p.len);
  const keep = edgeList.slice(0, MAX_EDGES);
  const edges = new Float32Array(keep.length * 6);
  const used = new Map<number, number>();
  const verts: number[] = [];
  keep.forEach((e, i) => {
    for (let k = 0; k < 3; k++) {
      edges[i * 6 + k] = pos[e.a * 3 + k];
      edges[i * 6 + 3 + k] = pos[e.b * 3 + k];
    }
    for (const v of [e.a, e.b]) if (!used.has(v)) { used.set(v, 1); verts.push(pos[v * 3], pos[v * 3 + 1], pos[v * 3 + 2]); }
  });
  return { edges, vertices: Float32Array.from(verts), min: box.min, max: box.max };
}

/** A camera on -z looking at the middle of the box so that it fills about 80% of the frame (at the shorter side's field of view `fov`). */
export function defaultFrontCamera(min: V3, max: V3, fov: number, W: number, H: number): CameraValue {
  const c: V3 = [(min[0] + max[0]) / 2, (min[1] + max[1]) / 2, (min[2] + max[2]) / 2];
  const hx = Math.max(1e-3, (max[0] - min[0]) / 2), hy = Math.max(1e-3, (max[1] - min[1]) / 2), hz = (max[2] - min[2]) / 2;
  const short = Math.min(W, H);
  const t = Math.tan((Math.min(179, Math.max(1, fov)) * Math.PI) / 360);
  const dist = hz + Math.max(hx / (0.8 * t * (W / short)), hy / (0.8 * t * (H / short)));
  return { kind: 'camera', projection: 'perspective', fov, orthoSize: 2, position: [c[0], c[1], c[2] - dist], target: c, roll: 0, shift: [0, 0] };
}

/* ---------------------------- drawing ---------------------------- */

/** Premultiplied float RGBA drawing surface. */
export class Sketch {
  readonly data: Float32Array;
  constructor(readonly w: number, readonly h: number) {
    this.data = new Float32Array(w * h * 4);
  }
  plot(x: number, y: number, rgb: readonly [number, number, number], a: number): void {
    if (x < 0 || y < 0 || x >= this.w || y >= this.h || a <= 0) return;
    const i = (y * this.w + x) * 4;
    const d = this.data;
    const k = 1 - a;
    d[i] = d[i] * k + rgb[0] * a;
    d[i + 1] = d[i + 1] * k + rgb[1] * a;
    d[i + 2] = d[i + 2] * k + rgb[2] * a;
    d[i + 3] = d[i + 3] * k + a;
  }
  /** Antialiased line (Wu), clipped to the picture. Pixel centres are at +0.5. */
  line(x0: number, y0: number, x1: number, y1: number, rgb: readonly [number, number, number], alpha: number): void {
    const c = clipLine(x0, y0, x1, y1, -1, -1, this.w + 1, this.h + 1);
    if (!c) return;
    [x0, y0, x1, y1] = c;
    const steep = Math.abs(y1 - y0) > Math.abs(x1 - x0);
    if (steep) [x0, y0, x1, y1] = [y0, x0, y1, x1];
    if (x0 > x1) [x0, x1, y0, y1] = [x1, x0, y1, y0];
    const dx = x1 - x0, dy = y1 - y0;
    const g = dx < 1e-9 ? 0 : dy / dx;
    const put = (a: number, b: number, cov: number) => (steep ? this.plot(b, a, rgb, cov * alpha) : this.plot(a, b, rgb, cov * alpha));
    const xs = Math.floor(x0), xe = Math.floor(x1);
    for (let x = xs; x <= xe; x++) {
      const cx = Math.min(x + 1, x1) - Math.max(x, x0); // horizontal coverage of this column
      if (cx <= 0) continue;
      const y = y0 + g * (x + 0.5 - x0) - 0.5;
      const yi = Math.floor(y), f = y - yi;
      put(x, yi, (1 - f) * Math.min(1, cx));
      put(x, yi + 1, f * Math.min(1, cx));
    }
  }
  ring(cx: number, cy: number, r: number, rgb: readonly [number, number, number], alpha: number): void {
    const n = Math.max(12, Math.round(r * 6));
    for (let i = 0; i < n; i++) {
      const a0 = (i / n) * Math.PI * 2, a1 = ((i + 1) / n) * Math.PI * 2;
      this.line(cx + Math.cos(a0) * r, cy + Math.sin(a0) * r, cx + Math.cos(a1) * r, cy + Math.sin(a1) * r, rgb, alpha);
    }
  }
  /** A 3x5 pixel digit string, each pixel `s` big, top-left at (x, y). */
  text(str: string, x: number, y: number, s: number, rgb: readonly [number, number, number], alpha: number): void {
    let px = x;
    for (const ch of str) {
      const g = DIGITS[ch];
      if (g) {
        for (let r = 0; r < 5; r++) for (let c = 0; c < 3; c++) {
          if (g[r] & (4 >> c)) for (let a = 0; a < s; a++) for (let b = 0; b < s; b++) this.plot(Math.round(px + c * s + a), Math.round(y + r * s + b), rgb, alpha);
        }
      }
      px += 4 * s;
    }
  }
  /** Premultiplied RGBA8. */
  toBytes(): Uint8Array {
    const out = new Uint8Array(this.data.length);
    for (let i = 0; i < out.length; i++) out[i] = Math.round(Math.min(1, Math.max(0, this.data[i])) * 255);
    return out;
  }
}

const DIGITS: Record<string, number[]> = {
  '0': [7, 5, 5, 5, 7], '1': [2, 6, 2, 2, 7], '2': [7, 1, 7, 4, 7], '3': [7, 1, 7, 1, 7], '4': [5, 5, 7, 1, 1],
  '5': [7, 4, 7, 1, 7], '6': [7, 4, 7, 5, 7], '7': [7, 1, 1, 1, 1], '8': [7, 5, 7, 5, 7], '9': [7, 5, 7, 1, 7],
};

/** Liang-Barsky clip of a segment to a rectangle. Null when it is entirely outside. */
function clipLine(x0: number, y0: number, x1: number, y1: number, xmin: number, ymin: number, xmax: number, ymax: number): [number, number, number, number] | null {
  let t0 = 0, t1 = 1;
  const dx = x1 - x0, dy = y1 - y0;
  for (const [p, q] of [[-dx, x0 - xmin], [dx, xmax - x0], [-dy, y0 - ymin], [dy, ymax - y0]]) {
    if (p === 0) {
      if (q < 0) return null;
    } else {
      const r = q / p;
      if (p < 0) { if (r > t1) return null; if (r > t0) t0 = r; } else { if (r < t0) return null; if (r < t1) t1 = r; }
    }
  }
  return [x0 + t0 * dx, y0 + t0 * dy, x0 + t1 * dx, y0 + t1 * dy];
}

/** Projects world segments through a camera (clipping at the near plane) and draws them. */
export function drawEdges(sk: Sketch, cam: CameraValue, edges: Float32Array, rgb: readonly [number, number, number], alpha: number): void {
  const b = cameraBasis(cam);
  const short = Math.min(sk.w, sk.h);
  const t = Math.tan((Math.min(179, Math.max(1, cam.fov)) * Math.PI) / 360);
  const near = 0.01;
  const toCam = (x: number, y: number, z: number): V3 => {
    const dx = x - b.position[0], dy = y - b.position[1], dz = z - b.position[2];
    return [dx * b.right[0] + dy * b.right[1] + dz * b.right[2], dx * b.up[0] + dy * b.up[1] + dz * b.up[2], dx * b.forward[0] + dy * b.forward[1] + dz * b.forward[2]];
  };
  const px = (v: V3): [number, number] => [
    sk.w / 2 + (v[0] / (v[2] * t) + cam.shift[0] * 2) * short * 0.5,
    sk.h / 2 - (v[1] / (v[2] * t) + cam.shift[1] * 2) * short * 0.5,
  ];
  for (let i = 0; i + 5 < edges.length; i += 6) {
    let p = toCam(edges[i], edges[i + 1], edges[i + 2]);
    let q = toCam(edges[i + 3], edges[i + 4], edges[i + 5]);
    if (p[2] < near && q[2] < near) continue;
    if (p[2] < near) { const k = (near - p[2]) / (q[2] - p[2]); p = [p[0] + (q[0] - p[0]) * k, p[1] + (q[1] - p[1]) * k, near]; }
    else if (q[2] < near) { const k = (near - q[2]) / (p[2] - q[2]); q = [q[0] + (p[0] - q[0]) * k, q[1] + (p[1] - q[1]) * k, near]; }
    const a = px(p), c = px(q);
    sk.line(a[0], a[1], c[0], c[1], rgb, alpha);
  }
}
