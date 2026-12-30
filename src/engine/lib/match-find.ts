/**
 * Match Cut's classical pattern finders (pure, no model): the clearest circle and the largest blob of a colour in a small picture.
 * Input is straight sRGB RGBA. Positions are fractions of the picture, `size` is a fraction of its HEIGHT (a diameter).
 */
import { srgbToOklab, type Rgb } from './pixel-color';

/** One found pattern. `angle`: radians, clockwise on screen (0 = level). `score`: how strong the match is, 0..1. */
export interface Match {
  cx: number;
  cy: number;
  size: number;
  angle: number;
  score: number;
}

/** A circle must have at least this share of its edge to count as one. */
export const MIN_CIRCLE_SCORE = 0.3;
const ANGLES = 72;

interface Edges {
  /** Edge pixel positions (centres) and unit gradient directions. */
  list: Float32Array;
  n: number;
  /** Per pixel: index into list + 1, or 0. */
  at: Int32Array;
}

/** Thin edges with their direction: per pixel the strongest of R, G, B (so a red ring on green of the same brightness is still an edge). */
function findEdges(rgba: ArrayLike<number>, w: number, h: number): Edges {
  const n = w * h;
  const plane = [new Float32Array(n), new Float32Array(n), new Float32Array(n)];
  for (let c = 0; c < 3; c++) {
    // 3x3 binomial blur
    const tmp = new Float32Array(n);
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        const i = y * w + x;
        tmp[i] = (rgba[(x > 0 ? i - 1 : i) * 4 + c] + 2 * rgba[i * 4 + c] + rgba[(x < w - 1 ? i + 1 : i) * 4 + c]) / 4;
      }
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        const i = y * w + x;
        plane[c][i] = (tmp[y > 0 ? i - w : i] + 2 * tmp[i] + tmp[y < h - 1 ? i + w : i]) / 4;
      }
  }
  const mag = new Float32Array(n);
  const gx = new Float32Array(n);
  const gy = new Float32Array(n);
  for (let y = 1; y < h - 1; y++)
    for (let x = 1; x < w - 1; x++) {
      const i = y * w + x;
      for (let c = 0; c < 3; c++) {
        const p = plane[c];
        const dx = (p[i - w + 1] + 2 * p[i + 1] + p[i + w + 1] - p[i - w - 1] - 2 * p[i - 1] - p[i + w - 1]) / 4;
        const dy = (p[i + w - 1] + 2 * p[i + w] + p[i + w + 1] - p[i - w - 1] - 2 * p[i - w] - p[i - w + 1]) / 4;
        const m = Math.hypot(dx, dy);
        if (m > mag[i]) {
          mag[i] = m;
          gx[i] = dx / m;
          gy[i] = dy / m;
        }
      }
    }
  const hist = new Uint32Array(512);
  for (let i = 0; i < n; i++) hist[Math.min(511, mag[i] | 0)]++;
  let above = 0;
  let p96 = 511;
  for (; p96 > 0; p96--) {
    above += hist[p96];
    if (above > n * 0.04) break;
  }
  const threshold = Math.max(8, Math.min(40, p96 * 0.4));
  const at = new Int32Array(n);
  const out: number[] = [];
  let count = 0;
  for (let y = 1; y < h - 1; y++)
    for (let x = 1; x < w - 1; x++) {
      const i = y * w + x;
      const m = mag[i];
      if (m < threshold) continue;
      // non-maximum suppression along the gradient
      const sx = Math.round(gx[i]);
      const sy = Math.round(gy[i]);
      const j = sy * w + sx;
      if (m < mag[i - j] || m <= mag[i + j]) continue;
      out.push(x + 0.5, y + 0.5, gx[i], gy[i]);
      at[i] = ++count;
    }
  return { list: Float32Array.from(out), n: count, at };
}

/** Least squares circle through points (Kasa). */
function fitCircle(pts: number[]): { x: number; y: number; r: number } | null {
  const n = pts.length / 2;
  if (n < 6) return null;
  let mx = 0;
  let my = 0;
  for (let i = 0; i < n; i++) {
    mx += pts[i * 2];
    my += pts[i * 2 + 1];
  }
  mx /= n;
  my /= n;
  let uu = 0, vv = 0, uv = 0, uuu = 0, vvv = 0, uvv = 0, vuu = 0;
  for (let i = 0; i < n; i++) {
    const u = pts[i * 2] - mx;
    const v = pts[i * 2 + 1] - my;
    uu += u * u;
    vv += v * v;
    uv += u * v;
    uuu += u * u * u;
    vvv += v * v * v;
    uvv += u * v * v;
    vuu += v * u * u;
  }
  const det = uu * vv - uv * uv;
  if (Math.abs(det) < 1e-6) return null;
  const a = (uuu + uvv) / 2;
  const b = (vvv + vuu) / 2;
  const uc = (a * vv - b * uv) / det;
  const vc = (b * uu - a * uv) / det;
  return { x: uc + mx, y: vc + my, r: Math.sqrt(uc * uc + vc * vc + (uu + vv) / n) };
}

/** How complete the circle's edge is: the share of directions with an edge on the circle that faces the centre. */
function completeness(e: Edges, w: number, h: number, cx: number, cy: number, r: number): number {
  let covered = 0;
  const slack = Math.max(1.5, Math.min(3, r * 0.04));
  for (let k = 0; k < ANGLES; k++) {
    const a = (k / ANGLES) * Math.PI * 2;
    const c = Math.cos(a);
    const s = Math.sin(a);
    let best = 0;
    for (let dr = -slack; dr <= slack; dr += 0.75) {
      const x = Math.floor(cx + c * (r + dr));
      const y = Math.floor(cy + s * (r + dr));
      if (x < 0 || y < 0 || x >= w || y >= h) continue;
      const id = e.at[y * w + x];
      if (!id) continue;
      const o = (id - 1) * 4;
      if (Math.abs(e.list[o + 2] * c + e.list[o + 3] * s) < 0.9) continue;
      // nearer to the circle counts fully, at the edge of the slack half
      best = Math.max(best, 1 - 0.5 * (Math.abs(dr) / slack));
    }
    covered += Math.min(1, best * 1.25);
  }
  return covered / ANGLES;
}

/**
 * The clearest circle: edge pixels vote along their gradient for centres (Hough), the best centres get their radius from the edge
 * distances, and each candidate is scored by how much of its ring is really there. Null when nothing is round enough.
 */
export function findCircle(rgba: ArrayLike<number>, w: number, h: number): Match | null {
  if (w < 16 || h < 16) return null;
  const e = findEdges(rgba, w, h);
  if (e.n < 12) return null;
  const m = Math.min(w, h);
  const rmin = Math.max(6, Math.round(m * 0.06));
  const rmax = Math.round(m * 0.6);
  const acc = new Float32Array(w * h);
  const stride = Math.max(1, Math.floor(e.n / 6000));
  const weight = new Float32Array(rmax + 1);
  for (let r = rmin; r <= rmax; r++) weight[r] = 1 / Math.sqrt(r);
  for (let k = 0; k < e.n; k += stride) {
    const o = k * 4;
    for (const sign of [1, -1]) {
      for (let r = rmin; r <= rmax; r++) {
        const x = Math.floor(e.list[o] + sign * r * e.list[o + 2]);
        const y = Math.floor(e.list[o + 1] + sign * r * e.list[o + 3]);
        if (x < 0 || y < 0 || x >= w || y >= h) break;
        acc[y * w + x] += weight[r];
      }
    }
  }
  const smooth = new Float32Array(w * h);
  for (let y = 1; y < h - 1; y++)
    for (let x = 1; x < w - 1; x++) {
      let s = 0;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) s += acc[(y + dy) * w + x + dx] * (2 - Math.abs(dx)) * (2 - Math.abs(dy));
      smooth[y * w + x] = s;
    }
  const peaks: { x: number; y: number }[] = [];
  const gap = Math.max(4, rmin);
  for (let p = 0; p < 10; p++) {
    let best = 0;
    let bi = -1;
    for (let i = 0; i < smooth.length; i++)
      if (smooth[i] > best) {
        best = smooth[i];
        bi = i;
      }
    if (bi < 0) break;
    const px = bi % w;
    const py = (bi / w) | 0;
    peaks.push({ x: px + 0.5, y: py + 0.5 });
    for (let y = Math.max(0, py - gap); y <= Math.min(h - 1, py + gap); y++) for (let x = Math.max(0, px - gap); x <= Math.min(w - 1, px + gap); x++) smooth[y * w + x] = 0;
  }
  const all: { x: number; y: number; r: number; score: number; rank: number }[] = [];
  const bins = new Float32Array(rmax + 3);
  for (const pk of peaks) {
    bins.fill(0);
    for (let k = 0; k < e.n; k++) {
      const o = k * 4;
      const dx = e.list[o] - pk.x;
      const dy = e.list[o + 1] - pk.y;
      const d = Math.hypot(dx, dy);
      if (d < rmin - 1 || d > rmax) continue;
      if (Math.abs(dx * e.list[o + 2] + dy * e.list[o + 3]) < 0.92 * d) continue;
      bins[Math.round(d)]++;
    }
    const radii: { r: number; v: number }[] = [];
    for (let r = rmin; r <= rmax; r++) radii.push({ r, v: (bins[r - 1] + bins[r] + bins[r + 1]) / r });
    radii.sort((a, b) => b.v - a.v);
    const tried: number[] = [];
    for (const { r } of radii) {
      if (tried.length >= 3) break;
      if (tried.some((t) => Math.abs(t - r) < 5)) continue;
      tried.push(r);
      let c = { x: pk.x, y: pk.y, r };
      for (let pass = 0; pass < 2; pass++) {
        const near: number[] = [];
        for (let k = 0; k < e.n; k++) {
          const o = k * 4;
          const dx = e.list[o] - c.x;
          const dy = e.list[o + 1] - c.y;
          const d = Math.hypot(dx, dy);
          if (Math.abs(d - c.r) > (pass ? 2.5 : 4) || Math.abs(dx * e.list[o + 2] + dy * e.list[o + 3]) < 0.9 * d) continue;
          near.push(e.list[o], e.list[o + 1]);
        }
        const f = fitCircle(near);
        if (!f || f.r < rmin * 0.8 || f.r > rmax * 1.2 || Math.hypot(f.x - pk.x, f.y - pk.y) > f.r * 0.5) break;
        c = f;
      }
      const score = completeness(e, w, h, c.x, c.y, c.r);
      // a big whole circle beats a small one of the same completeness
      const rank = score * (0.7 + 0.3 * Math.min(1, c.r / (m * 0.3)));
      all.push({ ...c, score, rank });
    }
  }
  let found = all.sort((a, b) => b.rank - a.rank)[0];
  if (!found || found.score < MIN_CIRCLE_SCORE) return null;
  // a thick ring has two edges: always take the outer one, so ring pictures line up with each other
  const first = found;
  for (const c of all)
    if (c.r > found.r && c.r <= first.r * 1.35 && c.score >= first.score * 0.8 && Math.hypot(c.x - first.x, c.y - first.y) < first.r * 0.12) found = c;
  return { cx: found.x / w, cy: found.y / h, size: (2 * found.r) / h, angle: 0, score: Math.min(1, found.score) };
}

/**
 * The largest patch of (about) one colour. `tolerance` is a perceptual (OKLab) distance, lightness counting a little less so shading
 * stays in. Score: how close the patch is to the colour, times how compact it is (a disc beats a thin streak).
 */
export function findColorBlob(rgba: ArrayLike<number>, w: number, h: number, color: readonly number[], tolerance: number): Match | null {
  const n = w * h;
  const want = srgbToOklab([color[0], color[1], color[2]] as Rgb);
  const tol = Math.max(0.01, tolerance);
  const dist = new Float32Array(n).fill(-1);
  const memo = new Map<number, number>();
  for (let i = 0; i < n; i++) {
    const o = i * 4;
    if (rgba[o + 3] < 128) continue;
    const key = (rgba[o] << 16) | (rgba[o + 1] << 8) | rgba[o + 2];
    let d = memo.get(key);
    if (d === undefined) {
      const c = srgbToOklab([rgba[o] / 255, rgba[o + 1] / 255, rgba[o + 2] / 255]);
      d = Math.hypot((c[0] - want[0]) * 0.6, c[1] - want[1], c[2] - want[2]);
      memo.set(key, d);
    }
    if (d <= tol) dist[i] = d;
  }
  const seen = new Uint8Array(n);
  const stack = new Int32Array(n);
  let best: { area: number; x: number; y: number; xx: number; d: number } | null = null;
  for (let start = 0; start < n; start++) {
    if (seen[start] || dist[start] < 0) continue;
    let top = 0;
    stack[top++] = start;
    seen[start] = 1;
    let area = 0, sx = 0, sy = 0, sq = 0, sd = 0;
    while (top) {
      const i = stack[--top];
      const x = (i % w) + 0.5;
      const y = ((i / w) | 0) + 0.5;
      area++;
      sx += x;
      sy += y;
      sq += x * x + y * y;
      sd += dist[i];
      const push = (j: number) => {
        if (!seen[j] && dist[j] >= 0) {
          seen[j] = 1;
          stack[top++] = j;
        }
      };
      if (i % w > 0) push(i - 1);
      if (i % w < w - 1) push(i + 1);
      if (i >= w) push(i - w);
      if (i < n - w) push(i + w);
    }
    if (!best || area > best.area) best = { area, x: sx / area, y: sy / area, xx: sq, d: sd / area };
  }
  if (!best || best.area < Math.max(6, n * 0.002)) return null;
  const spread = Math.max(1e-6, best.xx - best.area * (best.x * best.x + best.y * best.y));
  const compact = Math.min(1, (best.area * best.area) / (2 * Math.PI * spread));
  const closeness = Math.max(0, 1 - best.d / tol);
  return { cx: best.x / w, cy: best.y / h, size: (2 * Math.sqrt(best.area / Math.PI)) / h, angle: 0, score: Math.max(0.01, (0.3 + 0.7 * closeness) * (0.4 + 0.6 * compact)) };
}
