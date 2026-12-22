/**
 * A small picture of recipe parts, drawn on the CPU (no GPU, runs anywhere): flat shaded, one color per part, a ground grid and
 * the axes. Engine space: x right, y up, z away from the camera, so the front view looks along +z.
 */
import type { RasterImage } from '../../../io/print/raster';
import { faceNormal, triangulate, type EditMesh, type V3 } from '../mesh-edit';
import { add, cross, dot, mul, sub, unit } from '../mesh-tools-util';
import { sharpEdges } from './select';

export type PreviewView = 'iso' | 'four';

export const PART_COLORS: { name: string; rgb: V3 }[] = [
  { name: 'blue', rgb: [92, 142, 214] },
  { name: 'orange', rgb: [226, 140, 60] },
  { name: 'green', rgb: [106, 170, 92] },
  { name: 'red', rgb: [204, 88, 88] },
  { name: 'purple', rgb: [150, 112, 190] },
  { name: 'teal', rgb: [66, 172, 170] },
  { name: 'yellow', rgb: [206, 178, 62] },
  { name: 'grey', rgb: [140, 144, 152] },
];

const VIEWS = {
  front: { label: 'FRONT', f: [0, 0, 1] as V3, up: [0, 1, 0] as V3 },
  side: { label: 'SIDE', f: [-1, 0, 0] as V3, up: [0, 1, 0] as V3 },
  top: { label: 'TOP', f: [0, -1, 0] as V3, up: [0, 0, 1] as V3 },
  iso: { label: 'ISO', f: unit([-0.55, -0.5, 0.67]), up: [0, 1, 0] as V3 },
};

/** 5 x 7 capitals, one number per row. */
const GLYPHS: Record<string, number[]> = {
  D: [30, 17, 17, 17, 17, 17, 30], E: [31, 16, 16, 30, 16, 16, 31], F: [31, 16, 16, 30, 16, 16, 16], I: [14, 4, 4, 4, 4, 4, 14],
  N: [17, 25, 21, 19, 17, 17, 17], O: [14, 17, 17, 17, 17, 17, 14], P: [30, 17, 17, 30, 16, 16, 16], R: [30, 17, 17, 30, 20, 18, 17],
  S: [15, 16, 16, 14, 1, 1, 30], T: [31, 4, 4, 4, 4, 4, 4], X: [17, 17, 10, 4, 10, 17, 17], Y: [17, 17, 10, 4, 4, 4, 4], Z: [31, 1, 2, 4, 8, 16, 31],
};

const BACKGROUND: V3 = [238, 238, 240];
const SS = 2;

interface Canvas {
  w: number;
  h: number;
  rgb: Uint8ClampedArray;
  z: Float32Array;
}

const put = (c: Canvas, x: number, y: number, depth: number, col: V3) => {
  if (x < 0 || y < 0 || x >= c.w || y >= c.h) return;
  const i = y * c.w + x;
  if (depth >= c.z[i]) return;
  c.z[i] = depth;
  c.rgb[i * 3] = col[0];
  c.rgb[i * 3 + 1] = col[1];
  c.rgb[i * 3 + 2] = col[2];
};

/** Screen points are [x, y, depth]. */
function line(c: Canvas, a: V3, b: V3, col: V3, width = SS, bias = 0) {
  const n = Math.max(1, Math.ceil(Math.max(Math.abs(b[0] - a[0]), Math.abs(b[1] - a[1]))));
  if (n > 4 * (c.w + c.h)) return;
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    const x = Math.round(a[0] + (b[0] - a[0]) * t);
    const y = Math.round(a[1] + (b[1] - a[1]) * t);
    for (let dx = 0; dx < width; dx++) for (let dy = 0; dy < width; dy++) put(c, x + dx, y + dy, a[2] + (b[2] - a[2]) * t - bias, col);
  }
}

function fill(c: Canvas, a: V3, b: V3, d: V3, col: V3) {
  const area = (b[0] - a[0]) * (d[1] - a[1]) - (b[1] - a[1]) * (d[0] - a[0]);
  if (Math.abs(area) < 1e-9) return;
  const x0 = Math.max(0, Math.floor(Math.min(a[0], b[0], d[0])));
  const x1 = Math.min(c.w - 1, Math.ceil(Math.max(a[0], b[0], d[0])));
  const y0 = Math.max(0, Math.floor(Math.min(a[1], b[1], d[1])));
  const y1 = Math.min(c.h - 1, Math.ceil(Math.max(a[1], b[1], d[1])));
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      const px = x + 0.5;
      const py = y + 0.5;
      const u = ((b[0] - px) * (d[1] - py) - (b[1] - py) * (d[0] - px)) / area;
      const v = ((d[0] - px) * (a[1] - py) - (d[1] - py) * (a[0] - px)) / area;
      const w = 1 - u - v;
      if (u < -1e-6 || v < -1e-6 || w < -1e-6) continue;
      put(c, x, y, u * a[2] + v * b[2] + w * d[2], col);
    }
  }
}

function text(c: Canvas, s: string, x: number, y: number, col: V3, px: number) {
  [...s].forEach((ch, k) => GLYPHS[ch]?.forEach((row, j) => {
    for (let i = 0; i < 5; i++) if (row & (16 >> i)) for (let a = 0; a < px; a++) for (let b = 0; b < px; b++) put(c, x + (k * 6 + i) * px + a, y + j * px + b, -Infinity, col);
  }));
}

/** A round step for the grid: 1, 2 or 5 times a power of ten. */
const niceStep = (x: number): number => {
  const p = 10 ** Math.floor(Math.log10(x));
  return p * (x / p > 5 ? 10 : x / p > 2 ? 5 : x / p > 1 ? 2 : 1);
};

export function renderPreview(meshes: EditMesh[], view: PreviewView, size: number): RasterImage {
  const tile = Math.round(Math.min(1024, Math.max(64, size)));
  const names = view === 'four' ? (['front', 'side', 'top', 'iso'] as const) : (['iso'] as const);
  const min: V3 = [Infinity, Infinity, Infinity];
  const max: V3 = [-Infinity, -Infinity, -Infinity];
  for (const m of meshes) for (let i = 0; i < m.v.length; i++) (min[i % 3] = Math.min(min[i % 3], m.v[i])), (max[i % 3] = Math.max(max[i % 3], m.v[i]));
  if (!Number.isFinite(min[0])) min.fill(-0.5), max.fill(0.5);
  const centre = mul(add(min, max), 0.5);
  const corners: V3[] = Array.from({ length: 8 }, (_, i) => [i & 1 ? max[0] : min[0], i & 2 ? max[1] : min[1], i & 4 ? max[2] : min[2]]);
  const bases = names.map((n) => {
    const { f, up, label } = VIEWS[n];
    const r = unit(cross(up, f));
    return { label, f, r, u: cross(f, r) };
  });
  // one scale for all views, so sizes can be compared
  let half = 1e-9;
  for (const b of bases) for (const c of corners) half = Math.max(half, Math.abs(dot(sub(c, centre), b.r)), Math.abs(dot(sub(c, centre), b.u)));
  const big = tile * SS;
  const scale = (big * 0.4) / half;
  const tiles = bases.map((b) => {
    const c: Canvas = { w: big, h: big, rgb: new Uint8ClampedArray(big * big * 3), z: new Float32Array(big * big).fill(Infinity) };
    for (let i = 0; i < big * big; i++) c.rgb.set(BACKGROUND, i * 3);
    const at = (p: V3): V3 => {
      const q = sub(p, centre);
      return [big / 2 + dot(q, b.r) * scale, big / 2 - dot(q, b.u) * scale, dot(q, b.f)];
    };
    const span = Math.max(max[0] - min[0], max[2] - min[2], half);
    const step = niceStep(span / 5);
    for (let i = -6; i <= 6; i++) {
      const x = Math.round(centre[0] / step) * step + i * step;
      const z = Math.round(centre[2] / step) * step + i * step;
      line(c, at([x, min[1], centre[2] - 6 * step]), at([x, min[1], centre[2] + 6 * step]), [206, 207, 212], 1);
      line(c, at([centre[0] - 6 * step, min[1], z]), at([centre[0] + 6 * step, min[1], z]), [206, 207, 212], 1);
    }
    const light = unit(add(add(mul(b.r, -0.4), mul(b.u, 0.6)), mul(b.f, -0.7)));
    meshes.forEach((m, k) => {
      const base = PART_COLORS[k % PART_COLORS.length].rgb;
      const pt = (i: number): V3 => [m.v[i * 3], m.v[i * 3 + 1], m.v[i * 3 + 2]];
      for (let fi = 0; fi < m.f.length; fi++) {
        const n = faceNormal(m, fi);
        const lit = 0.38 + 0.62 * Math.max(0, dot(n, light));
        // a face seen from behind means an open shape: shown dark
        const col = mul(base, dot(n, b.f) > 1e-6 ? 0.3 : lit) as V3;
        const t = triangulate({ v: m.v, f: [m.f[fi]] });
        for (let i = 0; i < t.length; i += 3) fill(c, at(pt(t[i])), at(pt(t[i + 1])), at(pt(t[i + 2])), col);
      }
      for (const key of sharpEdges(m)) {
        const [i, j] = key.split('-').map(Number);
        line(c, at(pt(i)), at(pt(j)), mul(base, 0.45) as V3, 1, half * 0.004);
      }
    });
    const px = SS * Math.max(1, Math.round(tile / 256));
    text(c, b.label, 3 * px, 3 * px, [70, 72, 80], px);
    const arrow = big * 0.09;
    const origin: V3 = [arrow * 1.5, big - arrow * 1.5, 0];
    ([['X', [1, 0, 0], [200, 60, 60]], ['Y', [0, 1, 0], [60, 150, 60]], ['Z', [0, 0, 1], [50, 90, 200]]] as [string, V3, V3][]).forEach(([letter, dir, col]) => {
      const x = dot(dir, b.r);
      const y = -dot(dir, b.u);
      if (Math.hypot(x, y) < 0.1) return; // pointing at the viewer
      line(c, [origin[0], origin[1], -Infinity], [origin[0] + x * arrow, origin[1] + y * arrow, -Infinity], col, SS);
      // drawn over everything
      for (let i = 0; i <= arrow; i++) for (let d = 0; d < SS; d++) {
        const q = [Math.round(origin[0] + (x * i)) + d, Math.round(origin[1] + (y * i)) + d];
        if (q[0] >= 0 && q[0] < big && q[1] >= 0 && q[1] < big) c.rgb.set(col, (q[1] * big + q[0]) * 3);
      }
      text(c, letter, Math.round(origin[0] + x * (arrow + 5 * px) - 2 * px), Math.round(origin[1] + y * (arrow + 5 * px) - 3 * px), col, px);
    });
    return c;
  });
  const across = view === 'four' ? 2 : 1;
  const width = tile * across;
  const data = new Uint8ClampedArray(width * width * 4);
  tiles.forEach((c, k) => {
    const ox = (k % across) * tile;
    const oy = Math.floor(k / across) * tile;
    for (let y = 0; y < tile; y++) {
      for (let x = 0; x < tile; x++) {
        const o = ((oy + y) * width + ox + x) * 4;
        for (let ch = 0; ch < 3; ch++) {
          let sum = 0;
          for (let j = 0; j < SS; j++) for (let i = 0; i < SS; i++) sum += c.rgb[((y * SS + j) * big + x * SS + i) * 3 + ch];
          data[o + ch] = sum / (SS * SS);
        }
        data[o + 3] = 255;
        if (across > 1 && ((x === 0 && ox) || (y === 0 && oy))) data.set([120, 122, 130], o);
      }
    }
  });
  return { width, height: width, data };
}
