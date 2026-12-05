/**
 * Draw a polyline on the GPU: Draw Path and Polygon Mask share this. The points go into a small data texture (one texel each, in picture
 * coordinates 0..1) and the shader walks the segments for the distance to the line and the inside test.
 */
import type { NodeGpu } from '../types';

/** Largest number of points handed to the shader (a texture row). */
export const MAX_GPU_POINTS = 1024;

/** Round to the nearest half-precision float (the data texture stores 16 bits per channel). */
function half(v: number): number {
  if (v === 0 || !Number.isFinite(v)) return 0;
  const e = Math.floor(Math.log2(Math.abs(v)));
  const step = 2 ** (Math.max(e, -14) - 10);
  return Math.round(v / step) * step;
}

/** Keep at most `max` points (evenly picked). */
export function thin<P>(pts: P[], max = MAX_GPU_POINTS): P[] {
  if (pts.length <= max) return pts;
  return Array.from({ length: max }, (_, i) => pts[Math.floor((i * pts.length) / max)]);
}

/** The points as a texture for `PATH_WGSL`: texel i holds x and y as a 16-bit value plus a 16-bit correction (about 22 bits in all). */
export function pointsTexture(gpu: NodeGpu, pts: [number, number][]): { texture: GPUTexture } {
  const n = Math.max(1, pts.length);
  const data = new Float32Array(n * 4);
  pts.forEach((p, i) => {
    const hx = half(p[0]);
    const hy = half(p[1]);
    data.set([hx, hy, half(p[0] - hx), half(p[1] - hy)], i * 4);
  });
  return gpu.dataTexture(data, n, 1);
}

/**
 * WGSL for a node that passes `textures: { pathPts }` and uniforms `n` (point count) and `closed` (0/1). `pathSd(px)` gives
 * (distance in px to the line, -1 inside / +1 outside by the even-odd rule; only meaningful when closed).
 */
export const PATH_WGSL = /* wgsl */ `
fn pathPt(i: i32) -> vec2f {
  let t = textureLoad(pathPts, vec2i(i, 0), 0);
  return (t.xy + t.zw) * u.size;
}
fn pathSd(px: vec2f) -> vec2f {
  let n = i32(u.n);
  let segs = select(n - 1, n, u.closed > 0.5);
  var d = 1e20;
  var inside = false;
  for (var i = 0; i < segs; i++) {
    let a = pathPt(i);
    let b = pathPt((i + 1) % n);
    let e = b - a;
    let w = px - a;
    let h = clamp(dot(w, e) / max(dot(e, e), 1e-9), 0.0, 1.0);
    d = min(d, length(w - e * h));
    if ((a.y > px.y) != (b.y > px.y)) {
      let xi = a.x + (px.y - a.y) * (b.x - a.x) / (b.y - a.y);
      if (px.x < xi) { inside = !inside; }
    }
  }
  return vec2f(d, select(1.0, -1.0, inside));
}`;
