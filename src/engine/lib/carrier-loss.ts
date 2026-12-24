/**
 * Carrier Loss: a picture copied through a failing video decoder. The damage happens INSIDE a loop of copies, not as an overlay: every pass
 * drags each colour up and down by its own reach (blue the furthest), sharpens sideways so the drag breaks into streaks, adds noise only
 * where the level is neither full nor empty, and pushes the levels apart. So light areas stay clean, half tones shred, blue leaks over the dark.
 * Works on a small picture (`lines` on the short side), so the cost barely depends on the output size.
 */
import type { ImageValue, NodeGpu } from '../types';

export interface CarrierLossLook {
  passes: number; lines: number; damage: number; smear: number; bleed: number; tears: number; color: number;
  shadow: readonly number[]; light: readonly number[]; seed: number; tick: number;
}

const COMMON = /* wgsl */ `
fn h3(p: vec2f) -> vec3f { return vec3f(hash21(p), hash21(p + 31.7), hash21(p + 71.3)); }
// vertical dashes: every column is cut into cells of its own height and offset
fn dashes(px: vec2f, len: f32, sd: f32) -> vec3f {
  let c = floor(px.x);
  let r = hash21(vec2f(c, sd));
  let l = len * (0.5 + r);
  let y = px.y / l + r * 17.0;
  let i = floor(y); let f = fract(y);
  return mix(h3(vec2f(c + sd * 3.1, i)), h3(vec2f(c + sd * 3.1, i + 1.0)), smoothstep(0.35, 0.65, f));
}`;

const STEP = COMMON + /* wgsl */ `
fn st(uv: vec2f) -> vec3f { return textureSampleLevel(state, smp, clamp(uv, vec2f(0.0), vec2f(1.0)), 0.0).rgb; }
fn fx(uv: vec2f, px: vec2f) -> vec4f {
  let o = 1.0 / u.size;
  let c = textureSampleLevel(src, smp, uv, 0.0).rgb;
  var inp = mix(vec3f(luma(c)), c, u.color);
  // what moved arrives late: green a little, blue more, so motion leaves coloured edges and shreds
  let c1 = textureSampleLevel(late1, smp, uv, 0.0).rgb;
  let c2 = textureSampleLevel(late2, smp, uv, 0.0).rgb;
  let moved = clamp(abs(luma(c) - luma(c2)) * 3.0, 0.0, 1.0);
  inp = vec3f(inp.r, mix(luma(c1), c1.g, u.color), mix(luma(c2), c2.b, u.color));
  if (u.first > 0.5) { return vec4f(inp, 1.0); }
  // how far each colour is dragged up and down: blue the furthest, red the least
  let col = floor(px.x);
  let jit = 0.35 + 1.3 * hash21(vec2f(col, u.sd));
  let reach = vec3f(0.45, 0.8, 1.9) * u.smear * jit;
  var acc = vec3f(0.0); var ws = 0.0;
  for (var k = -4; k <= 4; k++) {
    let w = exp(-f32(k * k) / 7.0);
    let t = f32(k) * 0.5 * o.y;
    acc += w * vec3f(st(uv + vec2f(0.0, t * reach.x)).r, st(uv + vec2f(0.0, t * reach.y)).g, st(uv + vec2f(0.0, t * reach.z)).b);
    ws += w;
  }
  acc /= ws;
  let me = st(uv);
  // sideways sharpening keeps neighbouring columns apart, so the drag breaks into streaks
  let side = (st(uv + vec2f(o.x * 1.5, 0.0)) + st(uv - vec2f(o.x * 1.5, 0.0))) * 0.5;
  var v = acc + (me - side) * (0.42 * u.dmg);
  let feed = vec3f(0.42, 0.34, 0.2);
  v = mix(v, inp, feed);
  // the noise only bites where the signal is neither full nor empty
  let l = luma(inp);
  let mid = 0.5 * moved + smoothstep(0.05, 0.3, l) * (1.0 - smoothstep(0.6, 0.92, l));
  let n = dashes(px, 4.0, u.sd);
  // every other line is a little out of step, which knits the streaks into a fine weave
  let weave = (f32(i32(px.y) & 1) - 0.5) * (hash21(vec2f(floor(px.x / 2.0), floor(px.y / 6.0) + u.sd)) - 0.5);
  let joint = dashes(px, 6.0, u.sd + 5.0).x;
  v += (mix(vec3f(joint), n, 0.55) - 0.5 + weave * 0.7) * u.dmg * 0.62 * mid;
  // every copy pushes the levels apart
  let k = 0.4 * u.dmg * u.push;
  let x = clamp(v, vec3f(0.0), vec3f(1.0));
  v = mix(x, smoothstep(vec3f(0.16), vec3f(0.78), x), k);
  // blue leaks out over the dark and stays
  v.b = max(v.b, acc.b * (0.9 + 0.09 * u.bleed));
  return vec4f(clamp(v, vec3f(0.0), vec3f(1.0)), 1.0);
}`;

const SHOW = COMMON + /* wgsl */ `
fn st(uv: vec2f) -> vec3f { return textureSampleLevel(state, smp, clamp(uv, vec2f(0.0), vec2f(1.0)), 0.0).rgb; }
fn fx(uv: vec2f, px: vec2f) -> vec4f {
  let n = u.size / u.res;       // output pixels per signal line
  let sp = px / n;
  let row = floor(sp.y);
  var q = uv;
  var tear = 0.0; var dash = 0.0;
  for (var i = 0; i < 4; i++) {
    let r = vec3f(hash31(vec3f(f32(i), 1.5, u.sd)), hash31(vec3f(f32(i), 8.5, u.sd)), hash31(vec3f(f32(i), 23.5, u.sd)));
    if (r.x > u.tears) { continue; }
    let d = sp.y - r.y * u.res.y;
    let h = 8.0 + 14.0 * r.z;
    if (d > 0.0 && d < h) { tear = d / h; q.x += (r.z - 0.5) * 0.03 * tear; if (d > h - 1.6) { dash = 1.0; } }
  }
  // colour lines sit slightly apart
  let o = 1.0 / u.res;
  var v = vec3f(st(q + vec2f(o.x * 0.8, 0.0)).r, st(q).g, st(q - vec2f(o.x * 0.8, 0.0)).b);
  // the colour carries less detail than the brightness: soften it sideways and pull it toward grey, blue the least
  let wide = (st(q + vec2f(o.x * 1.6, 0.0)) + st(q - vec2f(o.x * 1.6, 0.0)) + v) / 3.0;
  let y0 = luma(v);
  v = vec3f(y0) + (mix(v, wide, 0.5) - vec3f(luma(mix(v, wide, 0.5)))) * vec3f(0.78, 0.78, 0.9);
  // soft blue haze around everything bright
  var haze = 0.0; var ws = 0.0;
  for (var k = -8; k <= 8; k++) {
    let w = exp(-f32(k * k) / 22.0);
    haze += w * luma(textureSampleLevel(state, smp, clamp(q + vec2f(0.0, f32(k) * o.y * 3.2 * u.bleed), vec2f(0.0), vec2f(1.0)), 0.0).rgb); ws += w;
  }
  haze /= ws;
  let cover = textureSampleLevel(pic, smp, uv, 0.0).a;
  let lum = luma(v);
  let streak = 0.7 + 0.6 * hash21(vec2f(floor(sp.x), u.sd));
  let hz = clamp(haze * 1.25 * u.bleed * streak, 0.0, 0.72);
  v = max(v, vec3f(hz * 0.13, hz * 0.32, hz * 0.95));
  // a torn line: magenta and blue ticks standing on it over the dark, a thin dark cut through the light
  if (tear > 0.0) {
    let c = floor(sp.x / 1.5);
    let tk = h3(vec2f(c, u.sd + 2.0));
    let patchy = smoothstep(0.35, 0.6, vnoise(vec2f(sp.x / 26.0 + hash31(vec3f(5.5, 2.5, u.sd)) * 300.0, 0.5)));
    let on = step(1.0 - tk.x, tear * 0.85) * patchy * (1.0 - smoothstep(0.25, 0.5, lum));
    v = max(v, mix(vec3f(0.25, 0.2, 0.75), vec3f(0.8, 0.12, 0.85), step(0.45, tk.y)) * on * cover * (0.4 + 0.6 * tk.z));
    v *= 1.0 - 0.45 * dash;
  }
  // short white dropouts
  let dc = vec2f(floor(sp.x / 14.0), row);
  if (hash31(vec3f(dc, floor(u.sd * 7.0))) > 1.0 - 0.0008 * u.tears) { v = max(v, vec3f(0.55) * cover * step(fract(sp.x / 14.0), 0.7)); }
  // coarse colour cells left in the full areas
  let cell = floor(sp / vec2f(16.0, 24.0));
  let cv = (h3(cell + floor(u.sd * 0.37)) - 0.5) * vec3f(0.05, 0.07, 0.09) + (h3(vec2f(floor(sp.x / 2.0), floor(sp.y / 24.0))) - 0.5) * 0.05;
  v += cv * smoothstep(0.55, 0.9, lum) * u.dmg;
  let rgb = u.dark.rgb + v * (u.lite.rgb - u.dark.rgb);
  // over a transparent background only the glow and the shreds show
  let a = max(cover, clamp(max(v.r, max(v.g, v.b)), 0.0, 1.0));
  return premul(vec4f(clamp(rgb, vec3f(0.0), vec3f(1.0)), a));
}`;

/** frames: oldest first, the current picture last. */
export function carrierLoss(gpu: NodeGpu, frames: ImageValue[], p: CarrierLossLook): ImageValue {
  const src = frames[frames.length - 1];
  const k = Math.min(1, p.lines / Math.min(src.width, src.height));
  const size = { width: Math.max(8, Math.round(src.width * k)), height: Math.max(8, Math.round(src.height * k)), unit: src.unit };
  let state = src;
  const n = Math.max(frames.length, Math.round(p.passes));
  for (let i = 0; i < n; i++) {
    const at = Math.min(frames.length - 1, Math.floor((i / n) * frames.length));
    const f = frames[at];
    const next = gpu.pass({ label: 'carrier-step', size, format: 'rgba16float', textures: { src: f, state, late1: frames[Math.max(0, at - 1)], late2: frames[Math.max(0, at - 2)] }, uniforms: { first: i === 0 ? 1 : 0, sd: p.seed * 1.37 + p.tick * 3.11 + i * 0.73, dmg: p.damage, push: i === n - 1 ? 0.3 : 1, smear: p.smear, bleed: p.bleed, color: p.color }, wgsl: STEP });
    if (i > 0) gpu.recycle(state);
    state = next;
  }
  const out = gpu.pass({ label: 'carrier-show', size: src, textures: { state, pic: src }, uniforms: { res: [size.width, size.height], sd: p.seed * 1.37 + p.tick * 3.11, dmg: p.damage, bleed: p.bleed, tears: p.tears, dark: [...p.shadow.slice(0, 3), 1], lite: [...p.light.slice(0, 3), 1] }, wgsl: SHOW });
  gpu.recycle(state);
  return out;
}
