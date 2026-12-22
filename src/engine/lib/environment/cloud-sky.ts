/**
 * Clouds as a camera sees them (the Clouds node with a Camera wired in, and its 360 picture): view rays meet a layer of cloud high above a
 * slightly round earth, so clouds get smaller and crowd together toward the horizon and stay put when the camera turns. Detail smaller
 * than a pixel is faded out, which keeps the far sky from turning into noise.
 */
import { FRAME_WGSL, RAY_WGSL } from '../gen-3d';
import { CELLS_PER_WIND } from './clouds';

/** How far the clouds have drifted, in cells: a looped sky cross-fades two copies of the drift, so any wind closes exactly. */
export function skyDrift(wind: number, clock: { seconds: number; phase: number; loop: boolean; duration: number } | null): { a: number; b: number; mix: number; change: number } {
  if (!(wind > 0) || !clock) return { a: 0, b: 0, mix: 0, change: 0 };
  const speed = wind * CELLS_PER_WIND * 0.35;
  if (!clock.loop) return { a: speed * clock.seconds, b: 0, mix: 0, change: clock.seconds * 0.03 };
  const all = speed * clock.duration;
  return { a: all * clock.phase, b: all * (clock.phase - 1), mix: clock.phase, change: 0 };
}

export const cloudSkyWgsl = (panorama: boolean): string => /* wgsl */ `
${panorama ? '' : RAY_WGSL + FRAME_WGSL}
fn cnoise(p: vec3f) -> f32 {
  let i = floor(p); let f = p - i;
  let w = f * f * (3.0 - 2.0 * f);
  let o = i + vec3f(u.seed * 13.7, u.seed * 3.1, 0.0);
  return mix(
    mix(mix(hash31(o), hash31(o + vec3f(1.0, 0.0, 0.0)), w.x), mix(hash31(o + vec3f(0.0, 1.0, 0.0)), hash31(o + vec3f(1.0, 1.0, 0.0)), w.x), w.y),
    mix(mix(hash31(o + vec3f(0.0, 0.0, 1.0)), hash31(o + vec3f(1.0, 0.0, 1.0)), w.x), mix(hash31(o + vec3f(0.0, 1.0, 1.0)), hash31(o + vec3f(1.0, 1.0, 1.0)), w.x), w.y),
    w.z);
}
// layers of noise at w (cells); a layer finer than a pixel counts as its average
fn layers(w: vec2f, foot: f32, octaves: i32) -> f32 {
  var sum = 0.0; var amp = 0.5; var norm = 0.0; var fr = 1.0;
  var p = w;
  for (var o = 0; o < octaves; o++) {
    let keep = 1.0 - smoothstep(0.2, 0.7, foot * fr);
    sum += amp * mix(0.5, cnoise(vec3f(p, u.change * fr)), keep); norm += amp;
    amp *= 0.52; fr *= 2.03;
    p = vec2f(0.8 * p.x - 0.6 * p.y, 0.6 * p.x + 0.8 * p.y) * 2.03 + vec2f(17.3, 9.1);
  }
  return sum / norm;
}
fn field(w: vec2f, foot: f32, octaves: i32) -> f32 {
  let c = cos(u.dir); let s = sin(u.dir);
  var q = vec2f(c * w.x + s * w.y, -s * w.x + c * w.y);
  q.x = q.x / u.stretch;
  var n = 0.0;
  let a = q + vec2f(u.driftA, 0.0);
  let bend = vec2f(cnoise(vec3f(a * 0.7, 1.7)), cnoise(vec3f(a * 0.7, 7.9))) - 0.5;
  n = layers(a + bend * 0.9, foot, octaves);
  if (u.driftMix > 0.0) {
    let b = q + vec2f(u.driftB, 0.0);
    let bend2 = vec2f(cnoise(vec3f(b * 0.7, 1.7)), cnoise(vec3f(b * 0.7, 7.9))) - 0.5;
    let m = layers(b + bend2 * 0.9, foot, octaves);
    // two skies mixed look flatter: give the difference back
    let k = u.driftMix;
    n = 0.5 + ((n - 0.5) * (1.0 - k) + (m - 0.5) * k) / sqrt((1.0 - k) * (1.0 - k) + k * k);
  }
  return (n - 0.5) * 2.6 + 0.5;
}
// the value the 3D Scene's filmic tone map shows as this colour
fn unmapped(shown: vec3f) -> vec3f {
  let t = srgbToLinear(clamp(shown, vec3f(0.0), vec3f(0.99)));
  let a = 2.51 - 2.43 * t; let b = 0.03 - 0.59 * t; let c = -0.14 * t;
  let x = clamp((-b + sqrt(b * b - 4.0 * a * c)) / (2.0 * a), vec3f(0.0), vec3f(1.0));
  return linearToSrgb(x);
}
fn fx(uv: vec2f, px: vec2f) -> vec4f {
  ${
    panorama
      ? `let lon = (uv.x - 0.5) * TAU; let lat = (0.5 - uv.y) * PI;
  var rd = vec3f(cos(lat) * sin(lon), sin(lat), cos(lat) * cos(lon));
  let pixel = TAU / u.size.x;`
      : `var ro: vec3f; var rd: vec3f;
  if (!rayAt(px, &ro, &rd)) { return vec4f(0.0, 0.0, 0.0, 1.0); }
  // a flat lens sees one direction: the sky fills the frame as a wide lens would
  if (u.proj < 0.5) {
    let q = (vec2f(px.x, u.size.y - px.y) - u.size * 0.5) / (0.5 * min(u.size.x, u.size.y));
    rd = normalize(u.camFwd + (u.camRight * q.x + u.camUp * q.y) * 0.4);
  }
  let pixel = select(u.pixK, 0.8 / min(u.size.x, u.size.y), u.proj < 0.5);`
  }
  let ct = cos(u.turn); let st = sin(u.turn);
  let sunUp = max(u.sun.y, 0.0);
  let toSun = max(dot(rd, u.sun), 0.0);
  let up = max(rd.y, 0.0);
  // the sky itself: the low colour hugs the horizon, more of it on the sun's side
  let flatSun = normalize(vec2f(u.sun.x, u.sun.z) + vec2f(1e-5, 0.0));
  let side = max(dot(normalize(rd.xz + vec2f(1e-5, 0.0)), flatSun), 0.0);
  var horizon = u.skyHor.rgb;
  horizon = mix(horizon, mix(horizon, u.skyTop.rgb, 0.45), (1.0 - side) * (1.0 - smoothstep(0.1, 0.7, sunUp)) * 0.7);
  var sky = mix(horizon, u.skyTop.rgb, pow(smoothstep(0.0, 0.75, up), 0.6));
  if (u.bands > 0.5) { sky = floor(sky * (u.bands + 2.0) + 0.5) / (u.bands + 2.0); }
  sky += u.glow * u.cloudC.rgb * (pow(toSun, 12.0) * 0.22 + pow(toSun, 180.0) * 0.35);
  sky = mix(sky, vec3f(1.0, 0.96, 0.86), u.glow * smoothstep(0.99975, 0.99988, dot(rd, u.sun)));
  // the cloud layer, on a round earth so it ends at the horizon instead of running on for ever
  let R = 24.0;
  let t = -R * up + sqrt(R * R * up * up + 2.0 * R + 1.0);
  let d = vec3f(ct * rd.x + st * rd.z, rd.y, -st * rd.x + ct * rd.z);
  let w = d.xz * t * u.scale * 0.42 + vec2f(u.seed * 1.7, u.seed * 0.9);
  let graze = (R * up + t) / (R + 1.0);
  let foot = pixel * t * u.scale * 0.42 / sqrt(max(graze, 0.05));
  let n = field(w, foot, 6);
  let th = mix(1.25, 0.12, u.cover);
  let sw = mix(0.03, 0.26, u.soft) + min(foot, 0.3) * 0.3;
  var dens = smoothstep(th - sw, th + sw, n) * select(0.0, 1.0, u.cover > 0.001) * smoothstep(-0.005, 0.05, rd.y);
  let lean = vec2f(ct * u.sun.x + st * u.sun.z, -st * u.sun.x + ct * u.sun.z);
  let nl = field(w + lean * 0.22, foot, 4);
  let thick = smoothstep(th, th + 0.45, n);
  var lit = clamp(0.72 - (nl - n) * 2.4 * u.contrast - thick * 0.32 * u.contrast + pow(toSun, 6.0) * 0.25, 0.0, 1.0);
  if (u.bands > 0.5) {
    let k = max(2.0, u.bands);
    lit = min(floor(lit * k), k - 1.0) / (k - 1.0);
    dens = floor(dens * u.bands + 0.5) / u.bands;
  }
  if (u.mode > 0.5) { return vec4f(dens, dens, dens, 1.0); }
  var cloud = mix(u.shadowC.rgb, u.cloudC.rgb, lit);
  // thin edges toward the sun shine through
  cloud += u.glow * u.cloudC.rgb * pow(toSun, 10.0) * (1.0 - thick) * 0.35;
  // the far clouds sink into the air
  let far = 1.0 - smoothstep(0.0, 0.22, up);
  cloud = mix(cloud, horizon, far * 0.6);
  var col = mix(sky, cloud, dens * 0.96);
  // below the horizon: the horizon's colour, darker downward
  col = mix(col, horizon * (1.0 - 0.55 * smoothstep(0.0, 0.35, -rd.y)), smoothstep(0.004, -0.012, rd.y));
  col = clamp(col * u.brightness, vec3f(0.0), vec3f(1.0));
  ${panorama ? 'return vec4f(unmapped(col), 1.0);' : `if (u.bg < 0.5) { return vec4f(col, 1.0); }
  if (u.bg < 1.5) { return premul(vec4f(clamp(cloud * u.brightness, vec3f(0.0), vec3f(1.0)), dens)); }
  return vec4f(mix(u.plain.rgb, clamp(cloud * u.brightness, vec3f(0.0), vec3f(1.0)), dens), 1.0);`}
}`;
