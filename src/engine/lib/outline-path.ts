/**
 * Outline path: turns a picture into ONE continuous drawing path, for oscilloscope music. The path is later played as
 * stereo sound (left = X, right = Y), so an XY oscilloscope draws the picture's outlines.
 *
 * Pipeline (pure maths, no DOM, fully deterministic, built to run once per video frame):
 *  1. Shrink the picture (box average) so its longest side is `workSize` pixels.
 *  2. Edge map: the border between solid and see-through pixels, plus strong brightness changes (Sobel),
 *     plus, when a depth picture is given, depth jumps and creases. A flat opaque picture has no edges at all.
 *  3. Thin every edge band to a 1-pixel line (Zhang-Suen thinning).
 *  4. Walk the thin lines pixel by pixel into strokes (open lines and closed loops; every pixel used once).
 *  5. Throw away very short strokes, then simplify each stroke (Ramer-Douglas-Peucker) until the whole path fits
 *     in `maxPoints`.
 *  6. Put the strokes in a drawing order that keeps the beam jumps short: nearest-neighbour from the top-left
 *     (each stroke can be drawn from either end, loops can start anywhere), then a bounded 2-opt clean-up.
 *  7. Write out the points (-1..1, y up), a flag per point telling whether the step to it is a jump, and the lengths.
 */

export interface OutlineOptions {
  /** 0..1: how strong a colour/brightness edge must be to count (0.25 default). Alpha edges (object vs transparent background) always count. */
  edgeThreshold: number;
  /** 0..1: how much detail to keep; maps to the simplification tolerance and to the minimum stroke length kept (0.5 default). */
  detail: number;
  /** Longest side, in pixels, the image is reduced to before tracing (default 256). */
  workSize?: number;
  /** Max number of points in the result (default 2000); simplify harder until it fits. */
  maxPoints?: number;
}

export interface OutlinePath {
  /** Interleaved x,y in -1..1, y up, aspect preserved (longest image side spans -1..1, centred). */
  points: Float32Array;
  /** For each point i (i>=1): 1 if the segment from point i-1 to i is a jump between strokes (beam should move there fast), else 0. */
  jump: Uint8Array;
  /** Total length of drawn (non-jump) segments and of jump segments, in the same -1..1 units. */
  drawLength: number;
  jumpLength: number;
}

/** One traced line in work-pixel coordinates (flat x,y pairs). A closed loop repeats its first point at the end. */
interface Stroke {
  p: Float64Array;
  closed: boolean;
}

const emptyPath = (): OutlinePath => ({ points: new Float32Array(0), jump: new Uint8Array(0), drawLength: 0, jumpLength: 0 });

const clamp01 = (v: number): number => (v < 0 ? 0 : v > 1 ? 1 : v);

/** Step 1: box-average the picture down. Gives premultiplied brightness, alpha and (optional) depth, each 0..1. */
function downscale(
  rgba: Uint8ClampedArray,
  width: number,
  height: number,
  workSize: number,
  depth: Uint8ClampedArray | null | undefined,
): { w: number; h: number; lum: Float32Array; alpha: Float32Array; dep: Float32Array | null } {
  const s = Math.min(1, workSize / Math.max(width, height));
  const w = Math.max(1, Math.round(width * s));
  const h = Math.max(1, Math.round(height * s));
  const lum = new Float32Array(w * h);
  const alpha = new Float32Array(w * h);
  const dep = depth && depth.length >= width * height * 4 ? new Float32Array(w * h) : null;
  const sx = width / w;
  const sy = height / h;
  for (let y = 0; y < h; y++) {
    const y0 = Math.floor(y * sy);
    const y1 = Math.max(y0 + 1, Math.min(height, Math.ceil((y + 1) * sy)));
    for (let x = 0; x < w; x++) {
      const x0 = Math.floor(x * sx);
      const x1 = Math.max(x0 + 1, Math.min(width, Math.ceil((x + 1) * sx)));
      let sl = 0;
      let sa = 0;
      let sd = 0;
      for (let yy = y0; yy < y1; yy++) {
        let i = (yy * width + x0) * 4;
        for (let xx = x0; xx < x1; xx++, i += 4) {
          const a = rgba[i + 3];
          sa += a;
          sl += (0.299 * rgba[i] + 0.587 * rgba[i + 1] + 0.114 * rgba[i + 2]) * a;
          if (dep) sd += 0.299 * depth![i] + 0.587 * depth![i + 1] + 0.114 * depth![i + 2];
        }
      }
      const n = (y1 - y0) * (x1 - x0);
      const o = y * w + x;
      alpha[o] = sa / n / 255;
      lum[o] = sl / n / (255 * 255);
      if (dep) dep[o] = sd / n / 255;
    }
  }
  return { w, h, lum, alpha, dep };
}

/** Step 2: mark edge pixels. Returns a bordered (w+2)x(h+2) 0/1 map so later steps never need bounds checks. */
function edgeMap(
  w: number,
  h: number,
  lum: Float32Array,
  alpha: Float32Array,
  dep: Float32Array | null,
  threshold: number,
): Uint8Array {
  const W = w + 2;
  const map = new Uint8Array(W * (h + 2));
  const thr = Math.max(0.02, threshold);
  // Depth thresholds: a jump (slope) and a crease (bend), both as fractions of the full depth range.
  const depJump = 0.12;
  const depCrease = 0.06;
  // Value at (x+dx, y+dy); a see-through or off-picture neighbour counts as the centre value, so the
  // picture's own border and its alpha border never produce brightness edges.
  const at = (arr: Float32Array, x: number, y: number, c: number): number => {
    if (x < 0 || y < 0 || x >= w || y >= h) return arr[c];
    const o = y * w + x;
    return alpha[o] < 0.5 ? arr[c] : arr[o];
  };
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const c = y * w + x;
      if (alpha[c] < 0.5) continue; // see-through: no edge here (the solid side owns the border)
      // Alpha border: solid pixel with a see-through 4-neighbour.
      if (
        (x > 0 && alpha[c - 1] < 0.5) ||
        (x < w - 1 && alpha[c + 1] < 0.5) ||
        (y > 0 && alpha[c - w] < 0.5) ||
        (y < h - 1 && alpha[c + w] < 0.5)
      ) {
        map[(y + 1) * W + x + 1] = 1;
        continue;
      }
      // Brightness edge (Sobel; a full black/white step gives 4).
      const a = at(lum, x - 1, y - 1, c), b = at(lum, x, y - 1, c), d = at(lum, x + 1, y - 1, c);
      const e = at(lum, x - 1, y, c), f = at(lum, x + 1, y, c);
      const g = at(lum, x - 1, y + 1, c), i = at(lum, x, y + 1, c), j = at(lum, x + 1, y + 1, c);
      const gx = d + 2 * f + j - a - 2 * e - g;
      const gy = g + 2 * i + j - a - 2 * b - d;
      if (Math.sqrt(gx * gx + gy * gy) / 4 > thr) {
        map[(y + 1) * W + x + 1] = 1;
        continue;
      }
      if (dep) {
        const da = at(dep, x - 1, y - 1, c), db = at(dep, x, y - 1, c), dd = at(dep, x + 1, y - 1, c);
        const de = at(dep, x - 1, y, c), df = at(dep, x + 1, y, c);
        const dg = at(dep, x - 1, y + 1, c), di = at(dep, x, y + 1, c), dj = at(dep, x + 1, y + 1, c);
        const hx = dd + 2 * df + dj - da - 2 * de - dg;
        const hy = dg + 2 * di + dj - da - 2 * db - dd;
        const lap = Math.abs(4 * dep[c] - db - di - de - df);
        if (Math.sqrt(hx * hx + hy * hy) / 4 > depJump || lap > depCrease) map[(y + 1) * W + x + 1] = 1;
      }
    }
  }
  return map;
}

/** Step 3: Zhang-Suen thinning, in place, on a bordered map. Only edge pixels are visited after the first pass. */
function thin(map: Uint8Array, W: number): void {
  // Neighbour offsets in the order P2..P9 (N, NE, E, SE, S, SW, W, NW).
  const off = [-W, -W + 1, 1, W + 1, W, W - 1, -1, -W - 1];
  let cand: number[] = [];
  for (let i = 0; i < map.length; i++) if (map[i]) cand.push(i);
  const del: number[] = [];
  let changed = true;
  let guard = 0;
  while (changed && guard++ < 100) {
    changed = false;
    for (let step = 0; step < 2; step++) {
      del.length = 0;
      for (let k = 0; k < cand.length; k++) {
        const i = cand[k];
        const p2 = map[i + off[0]], p3 = map[i + off[1]], p4 = map[i + off[2]], p5 = map[i + off[3]];
        const p6 = map[i + off[4]], p7 = map[i + off[5]], p8 = map[i + off[6]], p9 = map[i + off[7]];
        const B = p2 + p3 + p4 + p5 + p6 + p7 + p8 + p9;
        if (B < 2 || B > 6) continue;
        const A =
          (!p2 && p3 ? 1 : 0) + (!p3 && p4 ? 1 : 0) + (!p4 && p5 ? 1 : 0) + (!p5 && p6 ? 1 : 0) +
          (!p6 && p7 ? 1 : 0) + (!p7 && p8 ? 1 : 0) + (!p8 && p9 ? 1 : 0) + (!p9 && p2 ? 1 : 0);
        if (A !== 1) continue;
        if (step === 0) {
          if (p2 * p4 * p6 !== 0 || p4 * p6 * p8 !== 0) continue;
        } else if (p2 * p4 * p8 !== 0 || p2 * p6 * p8 !== 0) continue;
        del.push(i);
      }
      if (del.length) {
        changed = true;
        for (let k = 0; k < del.length; k++) map[del[k]] = 0;
        cand = cand.filter((i) => map[i]);
      }
    }
  }
}

// 8 directions in angular order: E, SE, S, SW, W, NW, N, NE.
const DX = [1, 1, 0, -1, -1, -1, 0, 1];
const DY = [0, 1, 1, 1, 0, -1, -1, -1];

/** Step 4: walk the thin lines into strokes (flat work-pixel coordinates, pixel centres). */
function traceStrokes(map: Uint8Array, w: number, h: number): Stroke[] {
  const W = w + 2;
  const off = DX.map((dx, k) => DY[k] * W + dx);
  const deg = new Uint8Array(map.length);
  for (let y = 1; y <= h; y++)
    for (let x = 1; x <= w; x++) {
      const i = y * W + x;
      if (!map[i]) continue;
      let n = 0;
      for (let k = 0; k < 8; k++) n += map[i + off[k]];
      deg[i] = n;
    }
  const visited = new Uint8Array(map.length);
  const strokes: Stroke[] = [];

  /** Keep walking from the end of `list`, always taking the unvisited neighbour that turns least. */
  const extend = (list: number[], closeTarget: number): boolean => {
    let dir = -1;
    if (list.length >= 2) {
      const d = list[list.length - 1] - list[list.length - 2];
      dir = off.indexOf(d);
    }
    for (;;) {
      const cur = list[list.length - 1];
      let best = -1;
      let bestCost = 1e9;
      for (let k = 0; k < 8; k++) {
        const n = cur + off[k];
        if (!map[n] || visited[n]) continue;
        let cost = k & 1 ? 1 : 0; // slightly prefer straight (4-neighbour) steps
        if (dir >= 0) {
          const t = Math.abs(k - dir);
          cost += Math.min(t, 8 - t) * 2;
        }
        if (cost < bestCost) {
          bestCost = cost;
          best = k;
        }
      }
      if (best < 0) break;
      const n = cur + off[best];
      visited[n] = 1;
      list.push(n);
      dir = best;
    }
    // Finished: if we stopped next to our own start or next to a junction, connect to it.
    const last = list[list.length - 1];
    for (let k = 0; k < 8; k++) {
      const n = last + off[k];
      if (!map[n] || !visited[n]) continue;
      const recent = list.length > 3 ? list.slice(-4) : list;
      if (recent.indexOf(n) >= 0 && n !== closeTarget) continue;
      if (n === closeTarget && list.length >= 4) {
        list.push(n);
        return true;
      }
      if (deg[n] >= 3 && n !== closeTarget) {
        list.push(n);
        return false;
      }
    }
    return false;
  };

  const run = (start: number): void => {
    visited[start] = 1;
    const fwd = [start];
    const closed = extend(fwd, start);
    let all = fwd;
    if (!closed) {
      const back = [start];
      extend(back, -1);
      if (back.length > 1) all = back.slice(1).reverse().concat(fwd);
    }
    if (all.length < 2) return;
    const p = new Float64Array(all.length * 2);
    for (let k = 0; k < all.length; k++) {
      p[2 * k] = (all[k] % W) - 1 + 0.5;
      p[2 * k + 1] = Math.floor(all[k] / W) - 1 + 0.5;
    }
    strokes.push({ p, closed });
  };

  // Line ends first (so open lines are walked from one end), then whatever is left (loops, middles).
  for (let i = 0; i < map.length; i++) if (map[i] && !visited[i] && deg[i] === 1) run(i);
  for (let i = 0; i < map.length; i++) if (map[i] && !visited[i]) run(i);
  return strokes;
}

const strokeLength = (p: Float64Array): number => {
  let l = 0;
  for (let k = 2; k < p.length; k += 2) l += Math.hypot(p[k] - p[k - 2], p[k + 1] - p[k - 1]);
  return l;
};

/** Distance from (px,py) to the segment a-b. */
function segDist(px: number, py: number, ax: number, ay: number, bx: number, by: number): number {
  const dx = bx - ax;
  const dy = by - ay;
  const l2 = dx * dx + dy * dy;
  let t = l2 > 0 ? ((px - ax) * dx + (py - ay) * dy) / l2 : 0;
  t = t < 0 ? 0 : t > 1 ? 1 : t;
  return Math.hypot(px - ax - t * dx, py - ay - t * dy);
}

/** Ramer-Douglas-Peucker on a flat polyline; returns the kept points. */
function rdp(p: Float64Array, tol: number): Float64Array {
  const n = p.length / 2;
  if (n <= 2) return p;
  const keep = new Uint8Array(n);
  keep[0] = 1;
  keep[n - 1] = 1;
  const stack: number[] = [0, n - 1];
  while (stack.length) {
    const hi = stack.pop()!;
    const lo = stack.pop()!;
    let worst = -1;
    let wd = tol;
    for (let k = lo + 1; k < hi; k++) {
      const d = segDist(p[2 * k], p[2 * k + 1], p[2 * lo], p[2 * lo + 1], p[2 * hi], p[2 * hi + 1]);
      if (d > wd) {
        wd = d;
        worst = k;
      }
    }
    if (worst >= 0) {
      keep[worst] = 1;
      stack.push(lo, worst, worst, hi);
    }
  }
  let m = 0;
  for (let k = 0; k < n; k++) m += keep[k];
  const out = new Float64Array(m * 2);
  let o = 0;
  for (let k = 0; k < n; k++)
    if (keep[k]) {
      out[o++] = p[2 * k];
      out[o++] = p[2 * k + 1];
    }
  return out;
}

/** Simplify one stroke. Closed loops are cut at the point farthest from their start so the start is not forced to stay. */
function simplifyStroke(s: Stroke, tol: number): Stroke {
  const p = s.p;
  const n = p.length / 2;
  if (!s.closed || n < 5) return { p: rdp(p, tol), closed: s.closed };
  let far = 1;
  let fd = -1;
  for (let k = 1; k < n - 1; k++) {
    const d = Math.hypot(p[2 * k] - p[0], p[2 * k + 1] - p[1]);
    if (d > fd) {
      fd = d;
      far = k;
    }
  }
  const a = rdp(p.slice(0, 2 * (far + 1)), tol);
  const b = rdp(p.slice(2 * far), tol);
  let joined = new Float64Array(a.length + b.length - 2);
  joined.set(a, 0);
  joined.set(b.subarray(2), a.length);
  // The start point may now sit in the middle of a straight edge: drop it if so.
  const m = joined.length / 2;
  if (m > 4) {
    const d = segDist(joined[0], joined[1], joined[2 * (m - 2)], joined[2 * (m - 2) + 1], joined[2], joined[3]);
    if (d <= tol) {
      const t = new Float64Array(joined.length);
      t.set(joined.subarray(2));
      t[t.length - 2] = joined[2];
      t[t.length - 1] = joined[3];
      joined = t;
    }
  }
  return { p: joined, closed: true };
}

const countPoints = (list: Stroke[]): number => list.reduce((a, s) => a + s.p.length / 2, 0);

/** Step 6: order and orient the strokes. Mutates nothing; returns strokes in drawing order (loops rotated, open ones flipped). */
function orderStrokes(input: Stroke[]): Stroke[] {
  const n = input.length;
  if (n === 0) return [];
  const used = new Uint8Array(n);
  const out: Stroke[] = [];
  let bx = 0;
  let by = 0; // the beam starts at the top-left corner of the picture
  for (let step = 0; step < n; step++) {
    let best = -1;
    let bestD = Infinity;
    let bestK = 0; // for loops: point index; for open strokes: 0 = forward, 1 = reversed
    for (let i = 0; i < n; i++) {
      if (used[i]) continue;
      const p = input[i].p;
      const m = p.length / 2;
      if (input[i].closed) {
        for (let k = 0; k < m - 1; k++) {
          const d = (p[2 * k] - bx) ** 2 + (p[2 * k + 1] - by) ** 2;
          if (d < bestD) {
            bestD = d;
            best = i;
            bestK = k;
          }
        }
      } else {
        const d0 = (p[0] - bx) ** 2 + (p[1] - by) ** 2;
        const d1 = (p[2 * m - 2] - bx) ** 2 + (p[2 * m - 1] - by) ** 2;
        if (d0 < bestD) {
          bestD = d0;
          best = i;
          bestK = 0;
        }
        if (d1 < bestD) {
          bestD = d1;
          best = i;
          bestK = 1;
        }
      }
    }
    used[best] = 1;
    const s = input[best];
    const m = s.p.length / 2;
    let p = s.p;
    if (s.closed) {
      if (bestK > 0) {
        const q = new Float64Array(p.length);
        let o = 0;
        for (let k = 0; k < m - 1; k++) {
          const src = (bestK + k) % (m - 1);
          q[o++] = p[2 * src];
          q[o++] = p[2 * src + 1];
        }
        q[o++] = q[0];
        q[o++] = q[1];
        p = q;
      }
    } else if (bestK === 1) p = reversed(p);
    out.push({ p, closed: s.closed });
    bx = p[p.length - 2];
    by = p[p.length - 1];
  }
  return twoOpt(out);
}
function reversed(p: Float64Array): Float64Array {
  const m = p.length / 2;
  const q = new Float64Array(p.length);
  for (let k = 0; k < m; k++) {
    q[2 * k] = p[2 * (m - 1 - k)];
    q[2 * k + 1] = p[2 * (m - 1 - k) + 1];
  }
  return q;
}

/** Cheap clean-up: reverse runs of strokes (and each stroke inside) when that shortens the jumps. Bounded work, deterministic. */
function twoOpt(strokes: Stroke[]): Stroke[] {
  const n = strokes.length;
  if (n < 3) return strokes;
  const flip = new Uint8Array(n);
  const ord = Array.from({ length: n }, (_, i) => i);
  const sx = (pos: number): number => { const s = strokes[ord[pos]].p; return flip[pos] ? s[s.length - 2] : s[0]; };
  const sy = (pos: number): number => { const s = strokes[ord[pos]].p; return flip[pos] ? s[s.length - 1] : s[1]; };
  const ex = (pos: number): number => { const s = strokes[ord[pos]].p; return flip[pos] ? s[0] : s[s.length - 2]; };
  const ey = (pos: number): number => { const s = strokes[ord[pos]].p; return flip[pos] ? s[1] : s[s.length - 1]; };
  let budget = 400000;
  let improved = true;
  while (improved && budget > 0) {
    improved = false;
    for (let i = 0; i < n - 1 && budget > 0; i++) {
      for (let j = i + 1; j < n && budget-- > 0; j++) {
        // Reverse positions i+1..j. Position 0 stays put (it is the stroke nearest the top-left).
        const oldA = Math.hypot(ex(i) - sx(i + 1), ey(i) - sy(i + 1));
        let oldB = 0;
        let newB = 0;
        if (j < n - 1) {
          oldB = Math.hypot(ex(j) - sx(j + 1), ey(j) - sy(j + 1));
          newB = Math.hypot(sx(i + 1) - sx(j + 1), sy(i + 1) - sy(j + 1));
        }
        const newA = Math.hypot(ex(i) - ex(j), ey(i) - ey(j));
        if (newA + newB < oldA + oldB - 1e-9) {
          let a = i + 1;
          let b = j;
          while (a < b) {
            const t = ord[a]; ord[a] = ord[b]; ord[b] = t;
            const f = flip[a]; flip[a] = flip[b]; flip[b] = f;
            a++;
            b--;
          }
          for (let k = i + 1; k <= j; k++) flip[k] ^= 1;
          improved = true;
        }
      }
    }
  }
  return ord.map((id, pos) => ({ p: flip[pos] ? reversed(strokes[id].p) : strokes[id].p, closed: strokes[id].closed }));
}

export function traceOutlinePath(
  rgba: Uint8ClampedArray,
  width: number,
  height: number,
  opts: OutlineOptions,
  depth?: Uint8ClampedArray | null,
): OutlinePath {
  if (!(width > 0) || !(height > 0) || rgba.length < width * height * 4) return emptyPath();
  const workSize = Math.max(8, Math.round(opts.workSize ?? 256));
  const maxPoints = Math.floor(opts.maxPoints ?? 2000);
  if (maxPoints < 2) return emptyPath();
  const detail = clamp01(opts.detail);

  // 1-3: shrink, find edges, thin them.
  const { w, h, lum, alpha, dep } = downscale(rgba, width, height, workSize, depth);
  const map = edgeMap(w, h, lum, alpha, dep, opts.edgeThreshold);
  thin(map, w + 2);

  // 4-5: trace, drop short strokes, simplify to fit.
  const minLen = 14 - 12 * detail; // work pixels
  let raw = traceStrokes(map, w, h).filter((s) => strokeLength(s.p) >= minLen);
  if (raw.length === 0) return emptyPath();
  const maxStrokes = 4000; // keeps the ordering step cheap on pathological pictures
  if (raw.length > maxStrokes) raw = raw.sort((a, b) => strokeLength(b.p) - strokeLength(a.p)).slice(0, maxStrokes);
  let tol = 2.5 - 2.1 * detail; // work pixels
  let simple = raw.map((s) => simplifyStroke(s, tol));
  for (let guard = 0; countPoints(simple) > maxPoints && guard < 14; guard++) {
    tol *= 1.45;
    simple = raw.map((s) => simplifyStroke(s, tol));
  }
  if (countPoints(simple) > maxPoints) {
    // Still too many: keep the longest strokes that fit.
    const byLen = simple.map((s, i) => ({ i, l: strokeLength(s.p) })).sort((a, b) => b.l - a.l || a.i - b.i);
    const keepIdx = new Set<number>();
    let total = 0;
    for (const { i } of byLen) {
      const c = simple[i].p.length / 2;
      if (total + c <= maxPoints) {
        keepIdx.add(i);
        total += c;
      }
    }
    simple = simple.filter((_, i) => keepIdx.has(i));
  }
  simple = simple.filter((s) => s.p.length >= 4);
  if (simple.length === 0) return emptyPath();

  // 6-7: order and write out.
  const ordered = orderStrokes(simple);
  const total = countPoints(ordered);
  const points = new Float32Array(total * 2);
  const jump = new Uint8Array(total);
  const half = Math.max(w, h) / 2;
  let drawLength = 0;
  let jumpLength = 0;
  let o = 0;
  let px = 0;
  let py = 0;
  for (let si = 0; si < ordered.length; si++) {
    const p = ordered[si].p;
    for (let k = 0; k < p.length; k += 2) {
      const x = (p[k] - w / 2) / half;
      const y = -(p[k + 1] - h / 2) / half;
      points[2 * o] = x;
      points[2 * o + 1] = y;
      if (o > 0) {
        const d = Math.hypot(x - px, y - py);
        if (k === 0) {
          jump[o] = 1;
          jumpLength += d;
        } else drawLength += d;
      }
      px = x;
      py = y;
      o++;
    }
  }
  return { points, jump, drawLength, jumpLength };
}
