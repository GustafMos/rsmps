import type { ImageValue, NodeGpu, PointsValue } from '../../types';

/**
 * The small preview picture of the two bridge nodes that make points (Sound to Points, Notes to Points): the points as soft dots seen
 * from the front, `half` scene units from the middle to the edge of the picture. Drawn with one small shader and a data texture, so
 * these nodes (which are bundled into the AudioWorklet) do not pull in the Draw Points code. At most 128 points.
 */
export function previewDots(gpu: NodeGpu, points: PointsValue, half: number, canvas: { width: number; height: number; unit?: number }): ImageValue {
  const n = Math.max(1, Math.min(128, points.count));
  const data = new Float32Array(n * 4);
  const dot = points.attrs.size?.data;
  const level = points.attrs.level?.data ?? points.attrs.velocity?.data;
  for (let i = 0; i < points.count && i < n; i++) {
    data[i * 4] = points.P[i * 3];
    data[i * 4 + 1] = points.P[i * 3 + 1];
    data[i * 4 + 2] = dot ? dot[i] : 0.05;
    data[i * 4 + 3] = level ? level[i] : 1;
  }
  const side = Math.min(canvas.width, canvas.height);
  return gpu.pass({
    label: 'bridge points preview',
    size: { width: canvas.width, height: canvas.height, unit: canvas.unit ?? 1 },
    textures: { pts: gpu.dataTexture(data, n, 1) },
    uniforms: { n: points.count > 0 ? n : 0, scale: (side * 0.5) / Math.max(1e-6, half) },
    wgsl: /* wgsl */ `
fn fx(uv: vec2f, px: vec2f) -> vec4f {
  let c = u.size * 0.5;
  var best = 0.0;
  var lit = 0.0;
  for (var i = 0; i < i32(u.n); i++) {
    let t = textureLoad(pts, vec2i(i, 0), 0);
    let p = c + vec2f(t.x, -t.y) * u.scale;
    let r = max(2.5, t.z * u.scale * 0.5);
    let d = length(px - p);
    let a = 1.0 - smoothstep(r - 1.0, r + 1.0, d);
    if (a > best) { best = a; lit = t.w; }
  }
  let rgb = mix(vec3f(0.55, 0.65, 0.85), vec3f(1.0), clamp(lit, 0.0, 1.0));
  return vec4f(rgb * best, best);
}`,
  });
}
