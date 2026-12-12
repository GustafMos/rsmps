/**
 * A bounding-box tree over triangles, for "what is the closest spot on this surface" and "where does this ray hit it" (Stick to Surface).
 * Built once per model (binned surface-area split, leaves of at most 4 triangles), then each question walks only the boxes that can hold
 * the answer. Pure CPU maths on typed arrays; 20,000 triangles build in a few milliseconds and 100,000 questions take well under a second.
 */

export interface TriangleBvh {
  /** Corner positions x y z (the model's own array) and the triangles (3 corner numbers each). */
  P: Float32Array;
  tris: Uint32Array;
  triCount: number;
  /** Node n: box lo = bounds[n*6 .. +3], hi = bounds[n*6+3 .. +6]. */
  bounds: Float32Array;
  /** Inner node: `a` = left child, `b` = right child. Leaf: `a` = first slot in `order`, `b` = minus the number of triangles. */
  a: Int32Array;
  b: Int32Array;
  /** Triangle numbers, grouped by leaf. */
  order: Int32Array;
  nodeCount: number;
}

/** What a question found: the triangle, the spot on it, and where on the triangle (barycentric u, v; the corner weights are 1-u-v, u, v). */
export interface SurfaceHit {
  tri: number;
  x: number;
  y: number;
  z: number;
  u: number;
  v: number;
  /** Squared distance (closest spot) or distance along the ray (ray hit). */
  d: number;
}

const LEAF = 4;
const BINS = 12;

/** Builds the tree. Triangles with a corner that is not a finite number are left out. */
export function buildTriangleBvh(P: Float32Array, tris: Uint32Array): TriangleBvh {
  const n = Math.floor(tris.length / 3);
  const cx = new Float32Array(n * 3);
  const tb = new Float32Array(n * 6);
  const items: number[] = [];
  for (let t = 0; t < n; t++) {
    let ok = true;
    for (let c = 0; c < 3; c++) {
      const v = tris[t * 3 + c] * 3;
      if (!(v + 2 < P.length)) { ok = false; break; }
    }
    if (!ok) continue;
    const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
    for (let c = 0; c < 3; c++) {
      const v = tris[t * 3 + c] * 3;
      for (let k = 0; k < 3; k++) {
        const x = P[v + k];
        if (x < lo[k]) lo[k] = x;
        if (x > hi[k]) hi[k] = x;
      }
    }
    if (!isFinite(lo[0] + lo[1] + lo[2] + hi[0] + hi[1] + hi[2])) continue;
    for (let k = 0; k < 3; k++) { tb[t * 6 + k] = lo[k]; tb[t * 6 + 3 + k] = hi[k]; cx[t * 3 + k] = (lo[k] + hi[k]) / 2; }
    items.push(t);
  }
  const order = Int32Array.from(items);
  const maxNodes = Math.max(1, order.length * 2);
  const bounds = new Float32Array(maxNodes * 6);
  const A = new Int32Array(maxNodes), B = new Int32Array(maxNodes);
  let count = 0;
  const binCount = new Int32Array(BINS), binLo = new Float32Array(BINS * 3), binHi = new Float32Array(BINS * 3);
  // explicit stack: [node, first, end]
  const stack: number[] = [];
  const root = count++;
  stack.push(root, 0, order.length);
  while (stack.length) {
    const end = stack.pop()!, first = stack.pop()!, node = stack.pop()!;
    const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
    const clo = [Infinity, Infinity, Infinity], chi = [-Infinity, -Infinity, -Infinity];
    for (let s = first; s < end; s++) {
      const t = order[s];
      for (let k = 0; k < 3; k++) {
        if (tb[t * 6 + k] < lo[k]) lo[k] = tb[t * 6 + k];
        if (tb[t * 6 + 3 + k] > hi[k]) hi[k] = tb[t * 6 + 3 + k];
        const c = cx[t * 3 + k];
        if (c < clo[k]) clo[k] = c;
        if (c > chi[k]) chi[k] = c;
      }
    }
    if (end === first) { lo.fill(0); hi.fill(0); }
    for (let k = 0; k < 3; k++) { bounds[node * 6 + k] = lo[k]; bounds[node * 6 + 3 + k] = hi[k]; }
    const m = end - first;
    const makeLeaf = () => { A[node] = first; B[node] = -m; };
    if (m <= LEAF) { makeLeaf(); continue; }
    // the axis along which the box centres spread most
    let axis = 0;
    for (let k = 1; k < 3; k++) if (chi[k] - clo[k] > chi[axis] - clo[axis]) axis = k;
    const span = chi[axis] - clo[axis];
    if (!(span > 0)) { makeLeaf(); continue; }
    // binned surface-area split
    binCount.fill(0);
    for (let q = 0; q < BINS; q++) for (let k = 0; k < 3; k++) { binLo[q * 3 + k] = Infinity; binHi[q * 3 + k] = -Infinity; }
    const scale = BINS / span;
    const binOf = (t: number): number => Math.min(BINS - 1, Math.max(0, Math.floor((cx[t * 3 + axis] - clo[axis]) * scale)));
    for (let s = first; s < end; s++) {
      const t = order[s], q = binOf(t);
      binCount[q]++;
      for (let k = 0; k < 3; k++) {
        if (tb[t * 6 + k] < binLo[q * 3 + k]) binLo[q * 3 + k] = tb[t * 6 + k];
        if (tb[t * 6 + 3 + k] > binHi[q * 3 + k]) binHi[q * 3 + k] = tb[t * 6 + 3 + k];
      }
    }
    const area = (l: number[], h: number[]): number => {
      const dx = h[0] - l[0], dy = h[1] - l[1], dz = h[2] - l[2];
      return dx < 0 ? 0 : 2 * (dx * dy + dy * dz + dz * dx);
    };
    // sweep from the left for the cost of each cut
    const leftCost = new Float64Array(BINS), leftN = new Int32Array(BINS);
    let l1 = [Infinity, Infinity, Infinity], h1 = [-Infinity, -Infinity, -Infinity], n1 = 0;
    for (let q = 0; q < BINS - 1; q++) {
      n1 += binCount[q];
      for (let k = 0; k < 3; k++) { l1[k] = Math.min(l1[k], binLo[q * 3 + k]); h1[k] = Math.max(h1[k], binHi[q * 3 + k]); }
      leftN[q] = n1;
      leftCost[q] = n1 ? area(l1, h1) * n1 : 0;
    }
    let best = -1, bestCost = Infinity;
    let l2 = [Infinity, Infinity, Infinity], h2 = [-Infinity, -Infinity, -Infinity], n2 = 0;
    for (let q = BINS - 1; q >= 1; q--) {
      n2 += binCount[q];
      for (let k = 0; k < 3; k++) { l2[k] = Math.min(l2[k], binLo[q * 3 + k]); h2[k] = Math.max(h2[k], binHi[q * 3 + k]); }
      const nl = leftN[q - 1];
      if (nl === 0 || n2 === 0) continue;
      const cost = leftCost[q - 1] + area(l2, h2) * n2;
      if (cost < bestCost) { bestCost = cost; best = q; }
    }
    // split position: the best cut, or the middle when every cut leaves one side empty
    let mid = first;
    if (best >= 0) {
      let i = first, j = end - 1;
      while (i <= j) {
        if (binOf(order[i]) < best) i++;
        else { const t = order[i]; order[i] = order[j]; order[j] = t; j--; }
      }
      mid = i;
    }
    if (mid === first || mid === end) mid = first + (m >> 1);
    const left = count++, right = count++;
    A[node] = left;
    B[node] = right;
    stack.push(right, mid, end, left, first, mid);
  }
  return { P, tris, triCount: n, bounds, a: A, b: B, order, nodeCount: count };
}

/** Squared distance from (x, y, z) to the box of `node`. */
function boxDist2(bv: TriangleBvh, node: number, x: number, y: number, z: number): number {
  const o = node * 6, b = bv.bounds;
  const dx = x < b[o] ? b[o] - x : x > b[o + 3] ? x - b[o + 3] : 0;
  const dy = y < b[o + 1] ? b[o + 1] - y : y > b[o + 4] ? y - b[o + 4] : 0;
  const dz = z < b[o + 2] ? b[o + 2] - z : z > b[o + 5] ? z - b[o + 5] : 0;
  return dx * dx + dy * dy + dz * dz;
}

const tmp = { x: 0, y: 0, z: 0, u: 0, v: 0 };

/** The closest spot on triangle t to (px, py, pz), written into `tmp` (Ericson, Real-Time Collision Detection). Returns the squared distance. */
function closestOnTriangle(bv: TriangleBvh, t: number, px: number, py: number, pz: number): number {
  const P = bv.P, i0 = bv.tris[t * 3] * 3, i1 = bv.tris[t * 3 + 1] * 3, i2 = bv.tris[t * 3 + 2] * 3;
  const ax = P[i0], ay = P[i0 + 1], az = P[i0 + 2];
  const abx = P[i1] - ax, aby = P[i1 + 1] - ay, abz = P[i1 + 2] - az;
  const acx = P[i2] - ax, acy = P[i2 + 1] - ay, acz = P[i2 + 2] - az;
  const apx = px - ax, apy = py - ay, apz = pz - az;
  const d1 = abx * apx + aby * apy + abz * apz, d2 = acx * apx + acy * apy + acz * apz;
  let u = 0, v = 0;
  const put = (): number => {
    tmp.u = u; tmp.v = v;
    tmp.x = ax + abx * u + acx * v; tmp.y = ay + aby * u + acy * v; tmp.z = az + abz * u + acz * v;
    const dx = px - tmp.x, dy = py - tmp.y, dz = pz - tmp.z;
    return dx * dx + dy * dy + dz * dz;
  };
  if (d1 <= 0 && d2 <= 0) return put();
  const bpx = px - P[i1], bpy = py - P[i1 + 1], bpz = pz - P[i1 + 2];
  const d3 = abx * bpx + aby * bpy + abz * bpz, d4 = acx * bpx + acy * bpy + acz * bpz;
  if (d3 >= 0 && d4 <= d3) { u = 1; return put(); }
  const vc = d1 * d4 - d3 * d2;
  if (vc <= 0 && d1 >= 0 && d3 <= 0) { const den = d1 - d3; u = den ? d1 / den : 0; return put(); }
  const cpx = px - P[i2], cpy = py - P[i2 + 1], cpz = pz - P[i2 + 2];
  const d5 = abx * cpx + aby * cpy + abz * cpz, d6 = acx * cpx + acy * cpy + acz * cpz;
  if (d6 >= 0 && d5 <= d6) { v = 1; return put(); }
  const vb = d5 * d2 - d1 * d6;
  if (vb <= 0 && d2 >= 0 && d6 <= 0) { const den = d2 - d6; v = den ? d2 / den : 0; return put(); }
  const va = d3 * d6 - d5 * d4;
  if (va <= 0 && d4 - d3 >= 0 && d5 - d6 >= 0) { const den = d4 - d3 + (d5 - d6); v = den ? (d4 - d3) / den : 0; u = 1 - v; return put(); }
  const sum = va + vb + vc;
  if (!sum) return put();
  const inv = 1 / sum;
  u = vb * inv;
  v = vc * inv;
  return put();
}

const stackBuf: number[] = [];

/**
 * The closest spot on the surface to (x, y, z), no farther than `maxDist` (Infinity = no limit). Writes into `out` and returns true, or
 * returns false when nothing is within reach (or the tree is empty).
 */
export function closestOnSurface(bv: TriangleBvh, x: number, y: number, z: number, maxDist: number, out: SurfaceHit): boolean {
  if (!bv.order.length) return false;
  let best = isFinite(maxDist) ? maxDist * maxDist : Infinity;
  let found = false;
  const stack = stackBuf;
  stack.length = 0;
  stack.push(0);
  while (stack.length) {
    const node = stack.pop()!;
    if (boxDist2(bv, node, x, y, z) > best) continue;
    const cnt = bv.b[node];
    if (cnt < 0) {
      // leaf
      const first = bv.a[node], m = -cnt;
      for (let s = first; s < first + m; s++) {
        const t = bv.order[s];
        const d = closestOnTriangle(bv, t, x, y, z);
        if (d < best || (!found && d <= best)) {
          best = d; found = true;
          out.tri = t; out.x = tmp.x; out.y = tmp.y; out.z = tmp.z; out.u = tmp.u; out.v = tmp.v; out.d = d;
        }
      }
      continue;
    }
    const l = bv.a[node], r = bv.b[node];
    const dl = boxDist2(bv, l, x, y, z), dr = boxDist2(bv, r, x, y, z);
    // visit the nearer child first (pushed last)
    if (dl <= dr) { stack.push(r, l); } else { stack.push(l, r); }
  }
  return found;
}

/**
 * The first triangle a ray hits (from (ox, oy, oz) along the unit direction (dx, dy, dz), no farther than `maxT`; Infinity = no limit).
 * Triangles are hit from either side. Writes into `out` (`d` = distance along the ray, x y z the hit) and returns true, or false on a miss.
 */
export function rayOnSurface(bv: TriangleBvh, ox: number, oy: number, oz: number, dx: number, dy: number, dz: number, maxT: number, out: SurfaceHit): boolean {
  if (!bv.order.length) return false;
  const ix = dx !== 0 ? 1 / dx : Infinity, iy = dy !== 0 ? 1 / dy : Infinity, iz = dz !== 0 ? 1 / dz : Infinity;
  let best = maxT;
  let found = false;
  const P = bv.P, T = bv.tris, B = bv.bounds;
  const stack = stackBuf;
  stack.length = 0;
  stack.push(0);
  while (stack.length) {
    const node = stack.pop()!;
    // slab test
    const o = node * 6;
    let t0 = 0, t1 = best;
    let a = (B[o] - ox) * ix, b = (B[o + 3] - ox) * ix;
    if (dx === 0) { if (ox < B[o] || ox > B[o + 3]) continue; } else { if (a > b) { const s = a; a = b; b = s; } if (a > t0) t0 = a; if (b < t1) t1 = b; }
    a = (B[o + 1] - oy) * iy; b = (B[o + 4] - oy) * iy;
    if (dy === 0) { if (oy < B[o + 1] || oy > B[o + 4]) continue; } else { if (a > b) { const s = a; a = b; b = s; } if (a > t0) t0 = a; if (b < t1) t1 = b; }
    a = (B[o + 2] - oz) * iz; b = (B[o + 5] - oz) * iz;
    if (dz === 0) { if (oz < B[o + 2] || oz > B[o + 5]) continue; } else { if (a > b) { const s = a; a = b; b = s; } if (a > t0) t0 = a; if (b < t1) t1 = b; }
    if (t0 > t1 + 1e-9) continue;
    const cnt = bv.b[node];
    if (cnt < 0) {
      const first = bv.a[node], m = -cnt;
      for (let s = first; s < first + m; s++) {
        const t = bv.order[s];
        const i0 = T[t * 3] * 3, i1 = T[t * 3 + 1] * 3, i2 = T[t * 3 + 2] * 3;
        const e1x = P[i1] - P[i0], e1y = P[i1 + 1] - P[i0 + 1], e1z = P[i1 + 2] - P[i0 + 2];
        const e2x = P[i2] - P[i0], e2y = P[i2 + 1] - P[i0 + 1], e2z = P[i2 + 2] - P[i0 + 2];
        const hx = dy * e2z - dz * e2y, hy = dz * e2x - dx * e2z, hz = dx * e2y - dy * e2x;
        const det = e1x * hx + e1y * hy + e1z * hz;
        if (Math.abs(det) < 1e-20) continue;
        const f = 1 / det;
        const sx = ox - P[i0], sy = oy - P[i0 + 1], sz = oz - P[i0 + 2];
        const u = f * (sx * hx + sy * hy + sz * hz);
        if (u < -1e-7 || u > 1 + 1e-7) continue;
        const qx = sy * e1z - sz * e1y, qy = sz * e1x - sx * e1z, qz = sx * e1y - sy * e1x;
        const v = f * (dx * qx + dy * qy + dz * qz);
        if (v < -1e-7 || u + v > 1 + 1e-7) continue;
        const d = f * (e2x * qx + e2y * qy + e2z * qz);
        if (d < 0 || d > best) continue;
        best = d; found = true;
        out.tri = t; out.u = u; out.v = v; out.d = d; out.x = ox + dx * d; out.y = oy + dy * d; out.z = oz + dz * d;
      }
      continue;
    }
    stack.push(bv.b[node], bv.a[node]);
  }
  return found;
}
