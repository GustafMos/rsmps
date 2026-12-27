import { defineNode } from '../../define';
import { lightDevice } from '../../lib/device-class';
import { flameRamp } from '../../lib/gas/render';
import { drawGas, resolveWgsl, type GasSums } from '../../lib/depth-gas/draw';
import { stableRun } from '../../lib/depth-stable';
import { lightGas, MAX_LAMPS, type Lamps } from '../../lib/depth-gas/light';
import { GAS_DETAIL, gasPlan, gasRun, type GasDetail } from '../../lib/depth-gas/sim';
import { cameraBasis, orbitPosition } from '../../lib/gen-camera';
import { lampsOf, type LightSpec } from '../../lib/lights';
import { publishView } from '../../lib/live-view';
import { displayHue, lampSpace } from '../../lib/smoke-depth/lamps';
import { BASE_X, BUST_BODY, BUST_FNS, DETAIL, DETAIL_HOLD, prep, RUNS, SMOOTH } from '../../lib/smoke-depth/shape';
import { DETAIL_CORE, DETAIL_MOST, EYE } from '../../lib/smoke-depth/sim';
import type { CameraValue, ImageValue, MaskValue, ModelValue } from '../../types';

/**
 * Depth Fire & Smoke: whatever a depth picture sees gives off heavy smoke and can burn (lib/depth-gas/). Unlike Depth Smoke's particles this is a
 * gas: it has weight, flows round, piles up on the floor, a moving hand throws it, and it shades itself from a hard cone light.
 *
 * Each picture: the depth picture is steadied, smoothed and given a rounded back (the same guess as Depth Smoke's); the gas takes one step round
 * that body; the light volumes are rebuilt; one ray per pixel draws body, gas, flames and floor.
 */

const HEAVY = 'Heavy for a phone';
const noteFix = (p: { detail?: unknown }, device: { light: boolean }) => (device.light && (p.detail === 'normal' || p.detail === 'high') ? { note: HEAVY, label: 'Use Automatic', set: { detail: 'auto' } } : null);
const ownLight = (p: Record<string, unknown>) => !(Array.isArray(p.__wired) && (p.__wired as string[]).includes('lights'));

/** Long side of the grid the body is worked out on, per Quality. */
const GRID_LONG = { phone: 384, normal: 640, high: 960 } as const;
const SHAPE_LONG = 128;
const STEPS = { phone: 110, normal: 220, high: 260 } as const;
/** Size of the picture the rays are drawn at, on a picture over 480 px. */
const SCALE = { phone: 0.375, normal: 0.5, high: 0.75 } as const;
/** How far the node's own lamp stands from the middle of the body. */
const LAMP_FAR = 1.6;
const LAMP_POWER = 2.3;

const BUST = /* wgsl */ `
${BUST_FNS}fn dp(uv: vec2f) -> f32 {
  ${BUST_BODY}
}
fn fx(uv: vec2f, px: vec2f) -> vec4f { let d = dp(uv); return vec4f(d, d, d, 1.0); }`;

/**
 * The body as the gas and the rays read it: r = the front surface's z, g = the back's z, b = inside, a = how much the surface stands out of
 * its surroundings (hollows under 0). Outside the thing r and g are those of the nearest inside, so reading between pixels stays on it.
 */
const BODY = /* wgsl */ `
fn lift(uv: vec2f) -> f32 {
  if (u.boost <= 0.0) { return 0.0; }
  let most = ${DETAIL_MOST.toFixed(2)} * max(u.near - u.far, 0.01);
  let d = textureSampleLevel(detailTex, smp, uv, 0.0).r;
  let k = ${DETAIL_CORE.toFixed(6)};
  return most * 0.7 * tanh(u.boost * d * d * d / (d * d + k * k) / most);
}
fn one(uv: vec2f) -> vec4f {
  let s = textureSampleLevel(prepTex, smp, uv, 0.0);
  if (s.g < u.far || s.g > u.near || s.b < 0.5) { return vec4f(0.0); }
  let front = s.g + lift(uv);
  let mid = (u.near + u.far) * 0.5;
  let zf = (mid - front) * u.relief;
  let sh = textureSampleLevel(shapeTex, smp, uv, 0.0);
  let most = textureLoad(shapeTex, vec2i(0), 0).b;
  let k = 0.3 * most;
  let near = max(k - abs(sh.r - most), 0.0) / max(k, 1e-5);
  let deep = min((min(sh.r, most) - near * near * k * 0.25) * u.thick * 4.2, 0.5);
  let zb = max((mid - sh.g) * u.relief + deep, zf + deep * 0.45 + 0.012);
  return vec4f(zf, zb, 1.0, clamp((front - s.a) * 9.0, -0.7, 0.5));
}
fn there(uv: vec2f) -> f32 {
  let s = textureSampleLevel(prepTex, smp, uv, 0.0);
  return select(0.0, 1.0, s.g >= u.far && s.g <= u.near && s.b >= 0.5);
}
fn fx(uv: vec2f, px: vec2f) -> vec4f {
  var c = one(uv);
  // how much of a small disc round here is body: a ramp across the outline fine enough in its steps that it shows none
  var share = c.b;
  var all = 1.0;
  for (var i = 0; i < 24; i++) {
    let r = sqrt((f32(i) + 0.5) / 24.0);
    let a = f32(i) * 2.39996;
    let k = 1.0 - 0.6 * r * r;
    share += there(uv + vec2f(cos(a) / u.aspect, sin(a)) * r * 0.012) * k;
    all += k;
  }
  share /= all;
  if (c.b > 0.0) { c.b = share; return c; }
  var sum = vec4f(0.0);
  for (var i = 0; i < 16; i++) {
    let a = f32(i) * 2.39996;
    sum += one(uv + vec2f(cos(a) / u.aspect, sin(a)) * select(0.012, 0.03, i % 2 == 1));
  }
  if (sum.b > 0.0) { return vec4f(sum.rg / sum.b, share, 0.0); }
  return vec4f(1.0, 1.0, 0.0, 0.0);
}`;

/**
 * The front surface's normal (x right, y up, z away: toward the camera is -z), with slopes held back (no hard lines on a nose or lips) and turned
 * outward toward the outline, so the body is round there. a = how near the outline or the air outside it is (1 at and past the outline).
 */
const NORMALS = /* wgsl */ `
fn slope(c: f32, lo: vec4f, hi: vec4f, step: f32) -> f32 {
  let a = select(0.0, c - lo.r, lo.b > 0.5 && abs(c - lo.r) < 0.06);
  let b = select(0.0, hi.r - c, hi.b > 0.5 && abs(hi.r - c) < 0.06);
  let n = f32(a != 0.0) + f32(b != 0.0);
  return (a + b) / (max(n, 1.0) * step);
}
fn fx(uv: vec2f, px: vec2f) -> vec4f {
  let c = textureSampleLevel(bodyTex, smp, uv, 0.0);
  let e = 0.012;
  let ex = vec2f(e / u.aspect, 0.0);
  let ey = vec2f(0.0, e);
  var d = vec2f(slope(c.r, textureSampleLevel(bodyTex, smp, uv - ex, 0.0), textureSampleLevel(bodyTex, smp, uv + ex, 0.0), e),
    slope(c.r, textureSampleLevel(bodyTex, smp, uv + ey, 0.0), textureSampleLevel(bodyTex, smp, uv - ey, 0.0), e));
  d *= 0.9 / (1.0 + length(d) * 1.1);
  // two rings: how much of the neighbourhood is body, and which way the air is
  var share = c.b;
  var away = vec2f(0.0);
  for (var i = 0; i < 16; i++) {
    let a = f32(i) * 0.7854 + select(0.0, 0.39, i > 7);
    let way = vec2f(cos(a), sin(a));
    let v = textureSampleLevel(bodyTex, smp, uv + vec2f(way.x / u.aspect, -way.y) * select(0.022, 0.05, i > 7), 0.0).b;
    share += v;
    away -= way * v;
  }
  share /= 17.0;
  let edge = 1.0 - smoothstep(0.55, 0.97, share);
  let flat = normalize(vec3f(d, -1.0));
  let side = vec3f(away / max(length(away), 1e-4), -0.45);
  let n = normalize(mix(flat, normalize(side), edge * smoothstep(0.3, 1.5, length(away)) * 0.8));
  return vec4f(n, edge);
}`;

/** Where it burns: the chosen places, taken patch by patch as Fire rises, the patches creeping upward. r = 0..1. */
const ignite = (burn: boolean) => /* wgsl */ `
fn igHash(p: vec2i) -> f32 {
  var h = u32(p.x) * 374761393u + u32(p.y) * 668265263u + u32(u.seed) * 2246822519u;
  h = (h ^ (h >> 13u)) * 1274126177u;
  return f32((h ^ (h >> 16u)) & 16777215u) / 16777216.0;
}
fn igNoise(p: vec2f) -> f32 {
  let i = vec2i(floor(p));
  let f = fract(p);
  let s = f * f * (3.0 - 2.0 * f);
  return mix(mix(igHash(i), igHash(i + vec2i(1, 0)), s.x), mix(igHash(i + vec2i(0, 1)), igHash(i + vec2i(1, 1)), s.x), s.y);
}
fn fx(uv: vec2f, px: vec2f) -> vec4f {
  let c = textureSampleLevel(bodyTex, smp, uv, 0.0);
  var src = 1.0;
  if (u.mode < 0.5) {
    // the outline, and as Fire rises also the steps in depth
    var out1 = 0.0;
    var step1 = 0.0;
    for (var i = 0; i < 12; i++) {
      let a = f32(i) * 0.5236;
      let v = textureSampleLevel(bodyTex, smp, uv + vec2f(cos(a) / u.aspect, sin(a)) * 0.03, 0.0);
      out1 += 1.0 - v.b;
      step1 = max(step1, smoothstep(0.02, 0.06, abs(v.r - c.r)) * v.b);
    }
    src = max(clamp(out1 / 4.0, 0.0, 1.0), step1 * smoothstep(0.4, 0.75, u.fire));
    // a little fire catches along one side and the shoulder under it
    let side = (uv.x - 0.5) * u.aspect * 2.0 + (uv.y - 0.6) * 1.2 + 0.35 * sin(u.seed * 2.3);
    src *= mix(smoothstep(-0.05, 0.25, side), 1.0, smoothstep(0.38, 0.75, u.fire));
    src = mix(src, 1.0, smoothstep(0.45, 1.0, u.fire));
  } else if (u.mode > 1.5) {
    let m = textureSampleLevel(motionTex, smp, uv, 0.0);
    src = smoothstep(0.08, 0.5, length(m.xy)) * m.w;
  }
  let p = vec2f(uv.x * u.aspect, uv.y) * 9.0 + vec2f(0.0, u.time * 1.1);
  let n = igNoise(p) * 0.68 + igNoise(p * 2.3 + vec2f(4.0, u.time * 1.7)) * 0.32;
  let start = mix(0.7, -0.2, u.fire);
  var ig = src * smoothstep(start, start + 0.16, n) * smoothstep(0.0, 0.12, u.fire);
  ${burn ? 'ig *= textureSampleLevel(burnHere, smp, uv, 0.0).r;' : ''}
  return vec4f(ig, ig, ig, 1.0);
}`;

export default defineNode({
  id: 'depth-fire-smoke',
  title: 'Depth Fire & Smoke',
  category: 'elements',
  description:
    'Heavy smoke and fire on whatever a depth picture sees, as a real gas in 3D: it slides off a face, spreads over a floor, gets thrown by a moving hand and can be set on fire, lit by a hard cone of light. Add it and a smoking bust shows at once, already burning a little. Wire Depth from Live Depth or a depth camera (white = near) to use your own picture and move Farthest until only you are left.',
  guide: {
    does: 'What the camera sees smokes heavily and can burn, lit by one cone of light on a floor. It works as soon as you add it.',
    steps: [
      'Add it: a smoking head, burning a little at the edges. Turn walks round it; Fire at 1 sets it all alight, 0 puts it out.',
      'Wire Live Depth (or a depth camera) into Depth and move Farthest up until only you are left.',
      'Rise under 0 makes the smoke heavy, over 0 lets it float up. Move a hand to throw it.',
      'Light direction 180 lights you from behind. Or wire Light nodes into Lights for lamps of your own.',
    ],
    seeAlso: ['depth-live', 'person-mask', 'light-3d', 'smoke-from-depth', 'smoke-fire-3d'],
  },
  keywords: ['fire', 'burn', 'flames', 'smoke', 'volumetric', 'depth', 'depth camera', 'gas', 'heavy smoke', 'fog', 'on fire', 'portrait', 'live', '3d'],
  inputs: {
    depth: { type: 'image', label: 'Depth' },
    image: { type: 'image', label: 'Picture' },
    mask: { type: 'mask', label: 'Only here' },
    burn: { type: 'mask', label: 'Burn here', visibleIf: (p) => p.__advanced === true || (p.fire as number) > 0 },
    lights: { type: 'model', multi: true, label: 'Lights', addLabel: '+ add light' },
    camera: { type: 'camera', label: 'Camera', visibleIf: (p) => p.__advanced === true },
  },
  outputs: { image: { type: 'image', label: 'Image' } },
  defaultPins: ['near', 'far', 'fire', 'rise', 'turn', 'lightDir'],
  params: {
    near: { type: 'number', default: 1, min: 0, max: 1, step: 0.01, label: 'Nearest', hint: 'The nearest depth that counts (1 = right at the camera, white in the depth picture).' },
    far: { type: 'number', default: 0.35, min: 0, max: 1, step: 0.01, label: 'Farthest', hint: 'The farthest depth that counts. Move it up until only you are left.' },
    amount: { type: 'number', default: 1, min: 0.05, max: 4, softMax: 2.5, step: 0.01, label: 'Amount', hint: 'How thick the smoke is.' },
    fire: { type: 'number', default: 0.35, min: 0, max: 1, step: 0.01, label: 'Fire', hint: '0 is smoke only. A little burns at the edges, 1 is all alight.' },
    rise: { type: 'number', default: -0.4, min: -1, max: 1, step: 0.01, label: 'Rise', hint: 'Under 0 the smoke is heavy and slides down, over 0 it floats up. Flames always rise.' },
    turn: { type: 'number', default: 0, min: -180, max: 180, step: 1, unit: 'deg', label: 'Turn', hideWhenWired: 'camera', hint: 'Walk the camera round it. 0 is the view of the picture.' },
    wind: { type: 'number', default: 0, min: 0, max: 2, step: 0.01, label: 'Wind', hint: 'How hard the wind carries the smoke. 0 is still air.' },
    windDir: { type: 'number', default: 0, min: -180, max: 180, step: 1, unit: 'deg', label: 'Wind direction', hint: '0 blows to the right, 90 away from the camera, 180 to the left, -90 toward the camera.' },
    lightDir: { type: 'number', default: -60, min: -180, max: 180, step: 1, unit: 'deg', label: 'Light direction', group: 'Light', visibleIf: ownLight, hint: 'Where the light comes from: 0 from the camera, -90 from the left, 90 from the right, 180 from behind.' },
    lightHeight: { type: 'number', default: 35, min: -90, max: 90, step: 1, unit: 'deg', label: 'Light height', group: 'Light', visibleIf: ownLight, hint: 'Above 0 lights from above, below 0 from underneath.' },
    cone: { type: 'number', default: 24, min: 5, max: 80, step: 1, unit: 'deg', label: 'Light cone', group: 'Light', visibleIf: ownLight, hint: 'How wide the light is.' },

    fireFrom: {
      advanced: true,
      type: 'enum',
      default: 'edges',
      label: 'Fire from',
      group: 'Fire',
      hint: 'Where it catches first. The Burn here mask narrows it further.',
      options: [
        { value: 'edges', label: 'Edges' },
        { value: 'all', label: 'All over' },
        { value: 'moves', label: 'What moves' },
      ],
    },
    flameColor: {
      advanced: true,
      type: 'enum',
      default: 'natural',
      label: 'Flame color',
      group: 'Fire',
      options: [
        { value: 'natural', label: 'Natural' },
        { value: 'blue', label: 'Blue' },
        { value: 'green', label: 'Green' },
        { value: 'purple', label: 'Purple' },
      ],
    },
    detailBoost: { advanced: true, type: 'number', default: 1.4, min: 0, max: 4, softMax: 3, step: 0.01, label: 'Detail', group: 'Shape', hint: 'Makes small features like a nose and lips stand out more.' },
    keepShape: { advanced: true, type: 'number', default: 0.7, min: 0, max: 1, step: 0.01, label: 'Keep shape', group: 'Shape', hint: 'How clearly the body stays readable inside its smoke. 0 is smoke only.' },
    drag: { advanced: true, type: 'number', default: 1.5, min: 0, max: 4, step: 0.05, label: 'Drag', group: 'Motion', hint: 'How hard a moving body throws the smoke.' },
    swirl: { advanced: true, type: 'number', default: 1, min: 0, max: 3, step: 0.01, label: 'Swirl', group: 'Motion', hint: 'How much it curls and rolls. 0 is smooth.' },
    life: { advanced: true, type: 'number', default: 4, min: 0.2, max: 10, softMax: 6, step: 0.05, unit: 's', label: 'Life', group: 'Motion', hint: 'How long smoke lasts.' },
    speed: { advanced: true, type: 'number', default: 1, min: 0.05, max: 1, step: 0.01, label: 'Slow motion', group: 'Motion', hint: 'How fast it all runs. 1 is natural, lower is slow motion.' },
    steady: { advanced: true, type: 'number', default: 0.7, min: 0, max: 0.95, step: 0.01, label: 'Steady', group: 'Shape', hint: 'Calms a flickering depth picture.' },
    lightColor: { advanced: true, type: 'color', default: [1, 0.96, 0.9, 1], label: 'Light color', group: 'Light', visibleIf: ownLight },
    ambient: { advanced: true, type: 'number', default: 0.06, min: 0, max: 1, step: 0.01, label: 'Ambient light', group: 'Light', hint: 'Light from everywhere. Lower gives deeper shadows.' },
    shadows: { advanced: true, type: 'number', default: 1, min: 0, max: 3, softMax: 2, step: 0.01, label: 'Shadows', group: 'Light', hint: 'How much the smoke shades itself and the floor.' },
    beam: { advanced: true, type: 'number', default: 0.8, min: 0, max: 2, step: 0.01, label: 'Beam', group: 'Light', hint: 'How much the light shows in the air (Studio background).' },
    tilt: { advanced: true, type: 'number', default: 9, min: -80, max: 80, step: 1, unit: 'deg', label: 'Tilt', group: 'View', hideWhenWired: 'camera', hint: 'Look from above (over 0) or below.' },
    zoom: { advanced: true, type: 'number', default: 0.82, min: 0.3, max: 3, step: 0.01, label: 'Zoom', group: 'View', hideWhenWired: 'camera' },
    color: { advanced: true, type: 'color', default: [0.9, 0.91, 0.93, 1], label: 'Smoke color', group: 'Look' },
    colorFrom: {
      advanced: true,
      type: 'enum',
      default: 'smoke',
      label: 'Color from',
      group: 'Look',
      hint: 'From picture colors the body with the Picture.',
      options: [
        { value: 'smoke', label: 'Smoke color' },
        { value: 'picture', label: 'From picture' },
      ],
    },
    background: {
      advanced: true,
      type: 'enum',
      default: 'studio',
      label: 'Background',
      group: 'Look',
      options: [
        { value: 'studio', label: 'Studio' },
        { value: 'black', label: 'Black' },
        { value: 'none', label: 'See-through' },
      ],
    },
    relief: { advanced: true, type: 'number', default: 0.6, min: 0, max: 2, step: 0.01, label: 'Relief', group: 'Shape', hint: 'How deep the depth picture is in 3D.' },
    thickness: { advanced: true, type: 'number', default: 0.3, min: 0, max: 1, step: 0.01, label: 'Thickness', group: 'Shape', hint: 'How deep the body is behind what the camera sees.' },
    detail: {
      advanced: true,
      type: 'enum',
      default: 'auto',
      label: 'Quality',
      group: 'Quality',
      hint: 'Automatic picks Phone on a phone and Normal on a computer. High needs a strong graphics card.',
      options: [
        { value: 'auto', label: 'Automatic' },
        { value: 'phone', label: 'Phone' },
        { value: 'normal', label: 'Normal' },
        { value: 'high', label: 'High' },
      ],
    },
    seed: { advanced: true, type: 'number', default: 1, min: 0, max: 9999, step: 1, integer: true, label: 'Seed', group: 'Motion', hint: 'Another number gives another arrangement.' },
  },
  heavy: { best: () => ({ detail: 'high' }) },
  noteFix,
  summary: (p, wired) => {
    if (wired && !wired.has('depth')) return 'Wire Depth to set your picture on fire';
    const what = (p.fire as number) > 0 ? `Fire ${(p.fire as number).toFixed(2)}` : 'Smoke only';
    return `${what} · Depth ${(p.far as number).toFixed(2)} to ${(p.near as number).toFixed(2)}`;
  },
  async render(ctx) {
    const { gpu } = ctx;
    const p = ctx.params;
    const pic = ctx.in.image as ImageValue | null;
    const depthIn = ctx.in.depth as ImageValue | null;
    const maskIn = ctx.in.mask as MaskValue | null;
    const burnIn = ctx.in.burn as MaskValue | null;
    const out = pic ?? depthIn ?? ctx.canvas;
    const aspect = out.width / out.height;
    const detail = (p.detail === 'auto' ? (lightDevice() ? 'phone' : 'normal') : p.detail in GAS_DETAIL ? p.detail : 'normal') as GasDetail;
    const long = Math.min(GRID_LONG[detail], Math.max(depthIn ? Math.max(depthIn.width, depthIn.height) : Math.max(out.width, out.height), 64));
    const grid = { width: Math.max(16, Math.round(aspect >= 1 ? long : long * aspect)), height: Math.max(16, Math.round(aspect >= 1 ? long / aspect : long)), unit: 1 };
    const t = ctx.time;
    const loopFrames = t.loop ? Math.max(1, Math.round(t.loopSeconds * t.fps)) : 0;
    const near = Math.max(p.near, p.far);
    const far = Math.min(p.near, p.far);
    const run = gasRun(gpu, ctx.path);
    const recycle = (made: { texture: GPUTexture }) => gpu.recycle(made);
    const live = ctx.inputIsLive('depth') || ctx.inputIsLive('mask');
    // at the loop's seam a playing (or live) gas goes on; a scrub or an export starts from empty, the same every time
    const carry = ctx.quality !== 'final' && (!!ctx.playing || live);
    const clock = { frame: run.unwrap(Math.round(t.frame), loopFrames, carry), fps: t.fps, speed: p.speed, loopFrames, pass: ctx.quality };
    const plan = gasPlan(clock);
    const time = plan.step * plan.dt;
    const still = !live && !ctx.inputVaries('depth') && !ctx.inputVaries('mask');
    const source = `${grid.width}x${grid.height}|${ctx.inputSignature('depth', { ignoreLiveTick: true })}|${ctx.inputSignature('mask', { ignoreLiveTick: true })}`;
    const sig = still ? `${source}|${(ctx.inputKey?.('depth') ?? '')}|${(ctx.inputKey?.('mask') ?? '')}` : null;

    // the depth picture (or the made-up bust), steadied
    const raw = depthIn ? depthIn.texture : gpu.pass({ label: 'depth-gas-bust', size: grid, format: 'rgba16float', wgsl: BUST }).texture;
    // (a still picture can change without the wiring changing, a model that just finished: name what arrived)
    const stableSig = `${(still && ctx.inputKey?.('depth')) || ctx.inputSignature('depth', { ignoreLiveTick: true })}|${(still && ctx.inputKey?.('mask')) || ctx.inputSignature('mask', { ignoreLiveTick: true })}`;
    const stable = stableRun(gpu, ctx.path).advance({ depth: raw, mask: maskIn?.texture ?? null, grid, aspect, near, far, steady: p.steady, fillHoles: true, frame: Math.round(t.frame), dt: plan.dt, live, still, sig: stableSig, loopFrames: carry ? loopFrames : 0, pass: ctx.quality });

    // smoothed, with its fine relief and a guessed back: the same steps as Depth Smoke's
    const prepared = run.keep('prep', sig, () => {
      const textures: Record<string, { texture: GPUTexture }> = { depthMap: { texture: stable.depth } };
      if (maskIn) textures.onlyHere = maskIn;
      return gpu.pass({ label: 'depth-gas-prep', size: grid, format: 'rgba16float', textures, wgsl: prep(true, !!maskIn) });
    }, recycle);
    const boost = p.detailBoost;
    let fine: GPUTexture = prepared;
    if (boost > 0) {
      const half = { width: Math.max(16, grid.width >> 1), height: Math.max(16, grid.height >> 1), unit: 1 };
      const frame = clock.frame;
      fine = run.keep('detail', still || live ? (live ? null : `${source}|${near}|${far}`) : `${source}|${near}|${far}|${frame}`, (had) => {
        const step = frame - run.detailFrame;
        const follows = !still && !!had && had.width === half.width && had.height === half.height && (step === 1 || (live && step === 0));
        run.detailFrame = frame;
        const across = gpu.pass({ label: 'depth-gas-base', size: half, format: 'rgba16float', textures: { prepTex: { texture: prepared } }, uniforms: { near, far }, wgsl: BASE_X });
        const made = gpu.pass({ label: 'depth-gas-detail', size: half, format: 'rgba16float', textures: { prepTex: { texture: prepared }, across, before: { texture: follows ? had : across.texture } }, uniforms: { near, far, hold: follows ? DETAIL_HOLD : 0 }, wgsl: DETAIL });
        gpu.recycle(across);
        return made;
      }, recycle);
    }
    const small = { width: Math.max(16, Math.round(aspect >= 1 ? SHAPE_LONG : SHAPE_LONG * aspect)), height: Math.max(16, Math.round(aspect >= 1 ? SHAPE_LONG / aspect : SHAPE_LONG)), unit: 1 };
    const shape = run.keep('shape', sig && `${sig}|${near}|${far}`, () => {
      const runs = gpu.pass({ label: 'depth-gas-runs', size: small, format: 'rgba16float', textures: { prepTex: { texture: prepared } }, uniforms: { near, far }, wgsl: RUNS });
      const made = gpu.pass({ label: 'depth-gas-shape', size: small, format: 'rgba16float', textures: { runs }, wgsl: SMOOTH });
      gpu.recycle(runs);
      return made;
    }, recycle);
    const bodyKey = sig && `${sig}|${near}|${far}|${p.relief}|${p.thickness}|${boost}`;
    const body = run.keep('body', bodyKey, () => gpu.pass({ label: 'depth-gas-body', size: grid, format: 'rgba16float', textures: { prepTex: { texture: prepared }, shapeTex: { texture: shape }, detailTex: { texture: fine } }, uniforms: { near, far, relief: p.relief, thick: p.thickness, boost, aspect }, wgsl: BODY }), recycle);
    const normal = run.keep('normal', bodyKey, () => gpu.pass({ label: 'depth-gas-normals', size: grid, format: 'rgba16float', textures: { bodyTex: { texture: body } }, uniforms: { aspect }, wgsl: NORMALS }), recycle);
    let burning: GPUTexture;
    if (p.fire > 0) {
      const textures: Record<string, { texture: GPUTexture }> = { bodyTex: { texture: body }, motionTex: { texture: stable.motion } };
      if (burnIn) textures.burnHere = burnIn;
      burning = gpu.pass({ label: 'depth-gas-ignite', size: small.width * 2 > grid.width ? small : { width: small.width * 2, height: small.height * 2, unit: 1 }, format: 'rgba16float', textures, uniforms: { aspect, fire: p.fire, time, seed: p.seed, mode: p.fireFrom === 'all' ? 1 : p.fireFrom === 'moves' ? 2 : 0 }, wgsl: ignite(!!burnIn) }).texture;
    } else burning = gpu.dataTexture(new Float32Array(4), 1, 1).texture;

    // the camera: the wired one, or its own orbit round the middle of the depth range (as Depth Smoke)
    const wired = ctx.in.camera as CameraValue | null;
    const space = lampSpace(near, far, p.relief, null);
    const unit = space.height;
    const midZ = space.z;
    const short = Math.min(out.width, out.height);
    const own: CameraValue = {
      kind: 'camera',
      projection: 'perspective',
      fov: (2 * Math.atan(short / (2 * out.height * EYE * p.zoom)) * 180) / Math.PI,
      orthoSize: unit,
      position: orbitPosition([0, 0, midZ], EYE * unit, p.turn, p.tilt),
      target: [0, 0, midZ],
      roll: 0,
      shift: [0, 0],
    };
    const cam = wired ?? own;
    publishView(ctx.path, wired ? null : own, own.target);
    const basis = cameraBasis(cam);

    // the lamps: the wired ones, or the node's own cone aimed at the middle of the body
    const models = ((ctx.in.lights as (ModelValue | null)[] | null) ?? []).filter((m): m is ModelValue => !!m);
    const wiredLamps = lampsOf(models.flatMap((m) => m.parts), MAX_LAMPS);
    const hasLamp = models.some((m) => m.parts.some((q) => q.light));
    let lamps: Lamps;
    if (hasLamp) lamps = { list: wiredLamps.map(displayHue), space };
    else {
      const az = (p.lightDir * Math.PI) / 180;
      const el = (p.lightHeight * Math.PI) / 180;
      const to = [Math.sin(az) * Math.cos(el), Math.sin(el), -Math.cos(az) * Math.cos(el)];
      const half = (Math.min(80, Math.max(5, p.cone)) * Math.PI) / 180;
      const c = p.lightColor as number[];
      const lamp: LightSpec = {
        kind: 'spot',
        pos: [to[0] * LAMP_FAR, -0.12 + to[1] * LAMP_FAR, 0.04 + to[2] * LAMP_FAR],
        dir: [-to[0], -to[1], -to[2]],
        right: [1, 0, 0],
        up: [0, 1, 0],
        color: [c[0] * LAMP_POWER, c[1] * LAMP_POWER, c[2] * LAMP_POWER],
        reach: 30,
        coneCos: [Math.cos(half * 0.86), Math.cos(half * 1.08)],
        size: 0.1,
        width: 0,
        height: 0,
        shadows: true,
      };
      lamps = { list: [lamp], space: { height: 1, z: 0, dist: 0, scale: 1 } };
    }
    const note = [noteFix(p, { light: lightDevice() })?.note, !models.length ? null : wiredLamps.length ? `Lit by ${wiredLamps.length} ${wiredLamps.length === 1 ? 'light' : 'lights'}` : hasLamp ? 'Lights are off: only Ambient light' : 'No light in Lights: unwire it to set one here'].filter(Boolean).join('. ');
    if (note) ctx.note(note);

    const scale = short > 480 ? SCALE[detail] : 1;
    const flame = flameRamp(p.flameColor, null, null);
    const toGas = (v: readonly number[]) => [v[0] / unit, v[1] / unit, (v[2] - midZ) / unit];
    let sums: GasSums | null = null;
    await run.ensure(
      { detail, aspect, near, far, relief: p.relief, rise: p.rise, wind: p.wind, windDir: p.windDir, swirl: p.swirl, life: p.life, drag: p.drag, fire: p.fire, seed: p.seed },
      clock,
      { body, motion: stable.motion, ignite: burning, normal },
      `${ctx.inputSignature('depth', { ignoreLiveTick: true })}|${ctx.inputSignature('mask', { ignoreLiveTick: true })}|${ctx.inputSignature('burn', { ignoreLiveTick: true })}`,
      (gas) => {
        const lit = lightGas(gpu, run, gas, lamps, p.shadows, p.fire > 0 ? flame : null);
        sums = drawGas(gpu, gas, lit, { body, normal, ignite: burning, picture: p.colorFrom === 'picture' && pic ? pic.texture : null }, Math.max(1, Math.round(out.width * scale)), Math.max(1, Math.round(out.height * scale)), {
          pos: toGas(basis.position),
          right: basis.right,
          up: basis.up,
          fwd: basis.forward,
          ortho: cam.projection === 'orthographic',
          fovTan: Math.tan((Math.min(170, Math.max(1, cam.fov)) * Math.PI) / 360),
          orthoHalf: Math.max(0.001, cam.orthoSize) / 2 / unit,
          shift: cam.shift,
          aspect,
          lamps,
          ambient: p.ambient,
          shadows: p.shadows,
          amount: p.amount,
          keepShape: p.keepShape,
          smoke: p.color as number[],
          fromPic: p.colorFrom === 'picture' && !!pic,
          background: p.background as 'studio' | 'black' | 'none',
          beam: p.beam,
          flame,
          fire: p.fire,
          time,
          seed: p.seed,
          steps: STEPS[detail],
        });
      },
    );
    // the gas is what every picture before made it: a frame drawn after other frames is another picture
    ctx.buildsOnPast?.(run.startedOver);
    const { march, beam } = sums!;
    const image = gpu.pass({
      label: 'depth-gas-resolve',
      size: out,
      textures: beam ? { march: { texture: march }, beam: { texture: beam } } : { march: { texture: march } },
      wgsl: resolveWgsl(!!beam, p.background === 'none'),
    });
    gpu.releaseScratchTexture(march);
    if (beam) gpu.releaseScratchTexture(beam);
    return { image };
  },
});

