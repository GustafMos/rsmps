/** Match Cut's made-up pictures: a circle in each, from a whole clean one to a broken, squashed one, with its place known. */
import type { ImageValue, NodeGpu } from '../types';
import { mulberry32 } from './prng';
import type { Match } from './match-find';

export interface DemoShot extends Match {
  /** 0 = ring, 1 = disc, 2 = wheel. */
  style: number;
  hue: number;
  /** 1 = whole and round, 0 = half of it missing and squashed. */
  quality: number;
  seed: number;
}

/** `count` pictures, qualities spread evenly from best to worst. */
export function demoShots(count: number): DemoShot[] {
  return Array.from({ length: count }, (_, i) => {
    const r = mulberry32(i * 2654435761 + 11);
    const quality = count > 1 ? 1 - i / (count - 1) : 1;
    const size = 0.24 + 0.3 * r();
    return { cx: 0.25 + 0.5 * r(), cy: 0.34 + 0.32 * r(), size, angle: 0, score: 0.15 + 0.85 * quality, style: Math.floor(r() * 3), hue: r(), quality, seed: i };
  });
}

/** Draw one, `width` x `height`. */
export function demoShotPicture(gpu: NodeGpu, width: number, height: number, unit: number, s: DemoShot): ImageValue {
  return gpu.pass({
    label: 'match-cut demo',
    size: { width, height, unit },
    uniforms: { spot: [s.cx, s.cy], dia: s.size, quality: s.quality, style: s.style, hue: s.hue, seed: s.seed },
    wgsl: /* wgsl */ `
fn tone(h: f32, sat: f32, v: f32) -> vec3f {
  let k = clamp(abs(fract(vec3f(h) + vec3f(0.0, 2.0, 1.0) / 3.0) * 6.0 - 3.0) - 1.0, vec3f(0.0), vec3f(1.0));
  return v * mix(vec3f(1.0), k, sat);
}
fn fx(uv: vec2f, px: vec2f) -> vec4f {
  let h = u.size.y;
  let back = tone(u.hue, 0.55, 0.45);
  var c = mix(back * 1.15, back * 0.45, uv.y);
  // some scenery, so the pictures differ
  for (var i = 0; i < 4; i++) {
    let f = f32(i);
    let x = hash21(vec2f(u.seed, f)) * u.size.x;
    let top = (0.62 + 0.3 * hash21(vec2f(f, u.seed + 7.0))) * h;
    let half = (0.04 + 0.1 * hash21(vec2f(u.seed + 3.0, f))) * h;
    if (abs(px.x - x) < half && px.y > top) { c = tone(u.hue + 0.08 * f, 0.4, 0.22 + 0.06 * f); }
  }
  let mid = u.spot * u.size;
  let rad = u.dia * h * 0.5;
  var d = px - mid;
  d.y = d.y / mix(0.68, 1.0, u.quality);
  let r = length(d);
  let turn = fract(atan2(d.y, d.x) / TAU + hash21(vec2f(u.seed, 9.0)));
  let whole = select(0.0, 1.0, turn <= mix(0.5, 1.0, u.quality) + 0.001);
  let line = tone(u.hue + 0.5, 0.35, 1.0);
  let thick = rad * 0.16;
  let ring = clamp(thick * 0.5 - abs(r - (rad - thick * 0.5)) + 0.5, 0.0, 1.0) * whole;
  if (u.style > 0.5 && u.style < 1.5) {
    c = mix(c, line, clamp(rad - r + 0.5, 0.0, 1.0) * whole);
  } else {
    c = mix(c, line, ring);
    if (u.style > 1.5) {
      let a = abs(fract(turn * 8.0) - 0.5) / 8.0 * TAU * r;
      let spoke = clamp(thick * 0.2 - a + 0.5, 0.0, 1.0) * clamp(rad - r, 0.0, 1.0) * whole;
      c = mix(c, line * 0.85, max(spoke, clamp(rad * 0.16 - r + 0.5, 0.0, 1.0)));
    }
  }
  return vec4f(clamp(c, vec3f(0.0), vec3f(1.0)), 1.0);
}`,
  });
}
