/** Made-up pictures (sky, a low sun, hills, a few tall shapes) for Media Switcher while it holds no files. Another number, another place. */
import type { ImageValue, NodeGpu } from '../../types';

export const DEMO_PICTURES = 3;

const LOOKS: number[][] = [
  // sky top, sky low, sun, far hills, near ground
  [0.07, 0.11, 0.27, 0.95, 0.55, 0.42, 1.0, 0.86, 0.62, 0.36, 0.2, 0.36, 0.06, 0.04, 0.09],
  [0.02, 0.2, 0.24, 0.66, 0.86, 0.72, 0.98, 0.98, 0.86, 0.1, 0.36, 0.34, 0.02, 0.09, 0.08],
  [0.22, 0.05, 0.12, 0.98, 0.7, 0.3, 1.0, 0.95, 0.75, 0.55, 0.16, 0.14, 0.11, 0.03, 0.04],
];

/** The same made-up places, or (`depth`) their depth maps: light is near. */
export function demoPicture(gpu: NodeGpu, size: { width: number; height: number; unit?: number }, index: number, depth = false): ImageValue {
  const k = ((index % DEMO_PICTURES) + DEMO_PICTURES) % DEMO_PICTURES;
  const c = LOOKS[k];
  const col = (i: number): [number, number, number] => [c[i * 3], c[i * 3 + 1], c[i * 3 + 2]];
  return gpu.pass({
    label: 'fall demo picture',
    size,
    uniforms: { top: col(0), low: col(1), sun: col(2), hill: col(3), ground: col(4), k, depth: depth ? 1 : 0 },
    wgsl: /* wgsl */ `
fn ridge(x: f32, seed: f32) -> f32 {
  return vnoise(vec2f(x * 3.0 + seed, seed)) * 0.6 + vnoise(vec2f(x * 8.0, seed + 3.0)) * 0.3 + vnoise(vec2f(x * 23.0, seed + 9.0)) * 0.1;
}
fn fx(uv: vec2f, px: vec2f) -> vec4f {
  let asp = u.size.x / u.size.y;
  let p = vec2f(uv.x * asp, uv.y);
  var c = mix(u.top, u.low, smoothstep(0.0, 0.72, uv.y));
  var z = 0.03;
  c = mix(c, u.low * 1.12, vnoise(vec2f(p.x * 2.0 + u.k * 7.0, p.y * 7.0)) * 0.35 * smoothstep(0.1, 0.6, uv.y));
  let s = vec2f(asp * (0.66 - 0.17 * u.k), 0.34 + 0.05 * u.k);
  let d = length(p - s);
  c = mix(c, u.sun, exp(-d * 5.0) * 0.75);
  c = mix(c, u.sun, 1.0 - smoothstep(0.085, 0.092, d));
  let h1 = 0.62 - ridge(uv.x * asp, u.k * 11.0 + 1.0) * 0.24;
  c = mix(c, mix(u.hill, u.low, 0.35), smoothstep(h1, h1 + 0.004, uv.y));
  z = mix(z, 0.25, smoothstep(h1, h1 + 0.004, uv.y));
  let h2 = 0.76 - ridge(uv.x * asp, u.k * 5.0 + 4.0) * 0.2;
  c = mix(c, u.hill * (1.1 - (uv.y - h2) * 1.4), smoothstep(h2, h2 + 0.004, uv.y));
  z = mix(z, 0.45 + (uv.y - h2), smoothstep(h2, h2 + 0.004, uv.y));
  // tall stones standing in front
  for (var i = 0; i < 3; i++) {
    let f = f32(i);
    let x = asp * fract(0.21 + f * 0.31 + u.k * 0.13);
    let h = 0.2 + 0.16 * hash21(vec2f(f, u.k + 2.0));
    let w = 0.035 + 0.02 * hash21(vec2f(u.k + 5.0, f));
    let q = vec2f((p.x - x) / w, (p.y - 0.9) / h);
    let body = 1.0 - smoothstep(0.96, 1.04, length(vec2f(q.x * (1.0 + max(0.0, -q.y) * 0.5), q.y)));
    let lit = clamp(0.5 - q.x * 0.6, 0.0, 1.0);
    c = mix(c, mix(u.ground, u.sun * 0.7, lit * lit * 0.7), body);
    z = mix(z, 0.85, body);
  }
  let g = 0.9 - ridge(uv.x * asp, u.k * 3.0 + 8.0) * 0.08;
  c = mix(c, u.ground * (1.0 + 0.6 * (vnoise(p * 40.0) - 0.5)), smoothstep(g, g + 0.006, uv.y));
  z = mix(z, 0.7 + (uv.y - g) * 2.5, smoothstep(g, g + 0.006, uv.y));
  if (u.depth > 0.5) { c = vec3f(z); }
  return vec4f(clamp(c, vec3f(0.0), vec3f(1.0)), 1.0);
}`,
  });
}
