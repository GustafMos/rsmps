import { defineNode } from '../../define';
import { lightDevice } from '../../lib/device-class';
import { cameraBasis, orbitPosition } from '../../lib/gen-camera';
import { lampsOf } from '../../lib/lights';
import { lampSpace } from '../../lib/smoke-depth/lamps';
import { publishView } from '../../lib/live-view';
import { DETAIL_MOST, drawSmoke, EYE, GLOW_DEFAULT, SMOKE_DETAIL, SMOKE_RESOLVE, smokeRun, type SmokeSums } from '../../lib/smoke-depth/sim';
import type { CameraValue, ImageValue, MaskValue, ModelValue } from '../../types';

/**
 * Depth Smoke: whatever a depth map sees, made of smoke in 3D (lib/smoke-depth/sim.ts). Particles are born on the depth surface and drift away;
 * the depth map is read again every step, so a live camera's smoke follows what is there now. One compute pass per step; to draw, one instanced
 * pass for the light's opacity map, one for the picture and a resolve.
 */

/** With Light nodes wired into Lights (on or off), the node's own light has nothing to do. */
const ownLight = (p: Record<string, unknown>) => !(Array.isArray(p.__wired) && (p.__wired as string[]).includes('lights'));

const HEAVY = 'Heavy for a phone';
const noteFix = (p: { detail?: unknown }, device: { light: boolean }) => (device.light && (p.detail === 'normal' || p.detail === 'high') ? { note: HEAVY, label: 'Use Automatic', set: { detail: 'auto' } } : null);

/** Long side of the depth grid the particles are born on, per Detail. */
const GRID_LONG = { phone: 480, normal: 720, high: 960 } as const;
/** Long side of the grid the guessed back is worked out on. */
const SHAPE_LONG = 128;
/**
 * Scene units per picture height for a project saved with the old "Use a camera" switch on (`useCamera`, no longer offered). Every other camera
 * sees the smoke in the lamps' world (`lampSpace`): a default 3D Camera then frames it about like Turn 0, and lamps stay where they are.
 */
const OLD_UNIT = 2;
/** "Detail" of a new node: how many times the fine relief is added again. */
const DETAIL_DEFAULT = 2;
/** Share of the last frame's fine relief kept where it has hardly changed: depth models flicker, and "Detail" would show it. */
const DETAIL_HOLD = 0.75;

/**
 * r = depth, g = depth smoothed without crossing edges (the surface and its slope), b = the mask, a = the depth around (hollows are darker,
 * ridges lighter). With no depth wired: a made-up head and shoulders.
 */
const prep = (hasDepth: boolean, hasMask: boolean) => /* wgsl */ `
fn blob(p: vec2f, c: vec2f, r: vec2f) -> f32 { let q = (p - c) / r; return exp(-dot(q, q)); }
fn dome(p: vec2f, c: vec2f, r: vec2f, base: f32, rise: f32) -> f32 {
  let q = (p - c) / r;
  let d = 1.0 - dot(q, q);
  return select(0.0, base + rise * sqrt(max(d, 0.0)), d > 0.0);
}
fn dp(uv: vec2f) -> f32 {
  ${
    hasDepth
      ? 'return textureSampleLevel(depthMap, smp, uv, 0.0).r;'
      : `let asp = u.size.x / u.size.y;
  let p = (uv - 0.5) * vec2f(asp, 1.0) / min(1.0, asp * 1.25);
  var h = dome(p, vec2f(0.0, 0.53), vec2f(0.4, 0.33), 0.45, 0.22);
  h = max(h, dome(p, vec2f(0.0, 0.15), vec2f(0.085, 0.17), 0.5, 0.14));
  var face = dome(p, vec2f(0.0, -0.1), vec2f(0.175, 0.235), 0.56, 0.3);
  if (face > 0.0) {
    face += 0.085 * blob(p, vec2f(0.0, -0.065), vec2f(0.022, 0.04)) + 0.045 * blob(p, vec2f(0.0, -0.11), vec2f(0.015, 0.06));
    face -= 0.07 * (blob(p, vec2f(-0.062, -0.125), vec2f(0.033, 0.022)) + blob(p, vec2f(0.062, -0.125), vec2f(0.033, 0.022)));
    face += 0.028 * (blob(p, vec2f(-0.062, -0.125), vec2f(0.015, 0.01)) + blob(p, vec2f(0.062, -0.125), vec2f(0.015, 0.01)));
    face += 0.025 * (blob(p, vec2f(-0.06, -0.162), vec2f(0.045, 0.014)) + blob(p, vec2f(0.06, -0.162), vec2f(0.045, 0.014)));
    face += 0.03 * blob(p, vec2f(0.0, 0.005), vec2f(0.045, 0.012)) - 0.035 * blob(p, vec2f(0.0, 0.022), vec2f(0.05, 0.007)) + 0.028 * blob(p, vec2f(0.0, 0.038), vec2f(0.038, 0.011));
  }
  return max(h, face);`
  }
}
fn fx(uv: vec2f, px: vec2f) -> vec4f {
  let t = 1.0 / u.size;
  let c = dp(uv);
  var sum = 0.0;
  var w = 0.0;
  for (var j = -2; j <= 2; j++) {
    for (var i = -2; i <= 2; i++) {
      let v = dp(uv + t * vec2f(f32(i), f32(j)) * 1.3);
      let dv = (v - c) / 0.035;
      let k = exp(-dv * dv - f32(i * i + j * j) * 0.2);
      sum += v * k;
      w += k;
    }
  }
  var around = c;
  var aw = 1.0;
  for (var i = 0; i < 16; i++) {
    let a = f32(i) * 2.39996;
    let v = dp(uv + vec2f(cos(a) * u.size.y / u.size.x, sin(a)) * select(0.022, 0.045, i % 2 == 1));
    if (abs(v - c) < 0.18) { around += v; aw += 1.0; }
  }
  return vec4f(c, sum / w, ${hasMask ? 'textureSampleLevel(onlyHere, smp, uv, 0.0).r' : '1.0'}, around / aw);
}`;

/**
 * "Detail": the fine relief, kept apart so it can be added again (sim.ts `lift`). Two passes at half the depth grid: a blur along x, then along
 * y, that only takes in points that smoke and are about as deep, so nothing leaks over the outline. r of the second = depth minus that smooth
 * base, faded out near the outline (there the blur sees one side only), and blended with the last frame's where it has hardly changed.
 */
const SMOKING = /* wgsl */ `
fn smoking(uv: vec2f) -> vec2f {
  let s = textureSampleLevel(prepTex, smp, uv, 0.0);
  return vec2f(s.g, select(0.0, 1.0, s.g >= u.far && s.g <= u.near && s.b >= 0.5));
}
/** Texels between two of the 17 taps: they reach 6 % of the picture height to each side, a nose on a head that fills half of it. */
fn gap() -> f32 { return max(1.0, f32(textureDimensions(prepTex).y) * 0.004); }`;
const BASE_X = /* wgsl */ `${SMOKING}
fn fx(uv: vec2f, px: vec2f) -> vec4f {
  let c = smoking(uv);
  let range = max(u.near - u.far, 0.01) * 0.18;
  var sum = 0.0;
  var w = 0.0;
  var there = 0.0;
  var all = 0.0;
  for (var i = -8; i <= 8; i++) {
    let v = smoking(uv + vec2f(f32(i) * gap() / f32(textureDimensions(prepTex).x), 0.0));
    let near = exp(-f32(i * i) / 24.0);
    let dv = (v.x - c.x) / range;
    let k = near * exp(-dv * dv) * v.y;
    sum += v.x * k;
    w += k;
    there += near * v.y;
    all += near;
  }
  return vec4f(select(c.x, sum / w, w > 0.0), there / all, c.y, 1.0);
}`;
const DETAIL = /* wgsl */ `${SMOKING}
fn fx(uv: vec2f, px: vec2f) -> vec4f {
  let c = smoking(uv);
  if (c.y < 0.5) { return vec4f(0.0, 0.0, 0.0, 1.0); }
  let range = max(u.near - u.far, 0.01) * 0.18;
  var sum = 0.0;
  var w = 0.0;
  var there = 0.0;
  var all = 0.0;
  for (var i = -8; i <= 8; i++) {
    let v = textureSampleLevel(across, smp, uv + vec2f(0.0, f32(i) * gap() / f32(textureDimensions(prepTex).y)), 0.0);
    let near = exp(-f32(i * i) / 24.0);
    let dv = (v.r - c.x) / range;
    let k = near * exp(-dv * dv) * v.g * v.b;
    sum += v.r * k;
    w += k;
    there += near * v.g * v.b;
    all += near;
  }
  var d = select(0.0, c.x - sum / w, w > 0.0) * smoothstep(0.5, 0.92, there / all);
  if (u.hold > 0.0) {
    let was = textureLoad(before, vec2i(floor(uv * u.size)), 0).r;
    let moved = (d - was) / 0.05;
    d = mix(d, was, u.hold * exp(-moved * moved));
  }
  return vec4f(d, 0.0, 0.0, 1.0);
}`;

/**
 * How thick the isolated thing is at each point, from its outline: along the row and along the column, sqrt(to one edge x to the other) is the
 * half depth of a round body that wide. An edge of the frame is not an edge of the thing. r = half thickness (picture heights), g = the front,
 * b = inside.
 */
const RUNS = /* wgsl */ `
fn inside(q: vec2i) -> bool {
  let s = textureLoad(prepTex, clamp(vec2i((vec2f(q) + 0.5) / u.size * vec2f(textureDimensions(prepTex))), vec2i(0), vec2i(textureDimensions(prepTex)) - 1), 0);
  return s.g >= u.far && s.g <= u.near && s.b >= 0.5;
}
fn outside(p: vec2i) -> bool { return any(p < vec2i(0)) || any(p >= vec2i(u.size)); }
/** Texels to the edge of the thing; -1 when it runs out of the frame. Far off it looks at every third texel, then steps back for the exact one. */
fn run(q: vec2i, dir: vec2i) -> f32 {
  var last = 0;
  var i = 1;
  while (i <= 96) {
    let p = q + dir * i;
    if (outside(p) || !inside(p)) {
      for (var j = last + 1; j <= i; j++) {
        let e = q + dir * j;
        if (outside(e)) { return -1.0; }
        if (!inside(e)) { return f32(j) - 0.5; }
      }
    }
    last = i;
    i += select(1, 3, i >= 8);
  }
  return 96.0;
}
fn half2(a: f32, b: f32) -> f32 {
  if (a < 0.0 && b < 0.0) { return 1e3; }
  let x = select(a, b, a < 0.0);
  let y = select(b, a, b < 0.0);
  return sqrt(x * y);
}
fn fx(uv: vec2f, px: vec2f) -> vec4f {
  let q = vec2i(floor(uv * u.size));
  let c = textureSampleLevel(prepTex, smpNearest, uv, 0.0);
  if (!inside(q)) { return vec4f(0.0, c.g, 0.0, 1.0); }
  let across = half2(run(q, vec2i(-1, 0)), run(q, vec2i(1, 0))) / u.size.y;
  let down = half2(run(q, vec2i(0, -1)), run(q, vec2i(0, 1))) / u.size.y;
  // round both ways: a sphere of radius r gives r, and it curves in toward the top and the chin too
  let h = across * down * 1.4142 / max(sqrt(across * across + down * down), 1e-5);
  return vec4f(min(h, 0.22), c.g, 1.0, 1.0);
}`;

/**
 * Smooth the thickness a little; g = where the back starts: the front's far rim, smoothed a lot (so the back repeats no nose). ba = the way out
 * of the thing near its outline (x right, y down), 1 long at the outline and fading to nothing inside: where the front turns into the back.
 *
 * The corner texel's b instead holds the most the half thickness may be (`deepest`, worked out by that one fragment), so a body much wider than
 * the head does not get a much deeper back. It goes by the thickest point of each row the thing is in: the head (the top quarter of those rows)
 * or the narrower rows, whichever is more, and a third over that.
 */
const SMOOTH = /* wgsl */ `
fn deepest() -> f32 {
  var rows: array<f32, 64>;
  var n = 0;
  for (var j = 0; j < 64; j++) {
    var most = 0.0;
    for (var i = 0; i < 64; i++) { most = max(most, textureSampleLevel(runs, smpNearest, (vec2f(f32(i), f32(j)) + 0.5) / 64.0, 0.0).r); }
    if (most * u.size.y > 1.5) { rows[n] = most; n++; }
  }
  if (n == 0) { return 1.0; }
  var head = 0.0;
  for (var i = 0; i < (n + 3) / 4; i++) { head = max(head, rows[i]); }
  // the row value a quarter of the rows are under
  var lo = 0.0;
  var hi = 0.22;
  for (var k = 0; k < 12; k++) {
    let mid = (lo + hi) * 0.5;
    var under = 0;
    for (var i = 0; i < n; i++) { if (rows[i] < mid) { under++; } }
    if (under * 4 < n) { lo = mid; } else { hi = mid; }
  }
  return 1.3 * max(head, hi);
}
fn fx(uv: vec2f, px: vec2f) -> vec4f {
  let k = vec2f(u.size.y / u.size.x, 1.0);
  var h = 0.0;
  var hw = 0.0;
  var n = 0.0;
  var nw = 0.0;
  var out2 = vec2f(0.0);
  var all = 0.0;
  for (var i = 0; i < 64; i++) {
    let r = sqrt((f32(i) + 0.5) / 64.0);
    let a = f32(i) * 2.39996;
    let o = vec2f(cos(a), sin(a)) * r * k;
    let w = exp(-1.5 * r * r);
    h += textureSampleLevel(runs, smp, uv + o * 0.028, 0.0).r * w;
    hw += w;
    let s = textureSampleLevel(runs, smpNearest, uv + o * 0.16, 0.0);
    // the far rim of the front counts most: the back starts from there, not from the nose
    let fw = s.b * w * exp(-s.g * 14.0);
    n += s.g * fw;
    nw += fw;
    out2 -= vec2f(cos(a), sin(a)) * r * s.b * w;
    all += w;
  }
  let c = textureSampleLevel(runs, smpNearest, uv, 0.0);
  var o = out2 / all * 4.5;
  o /= max(1.0, length(o));
  if (px.x < 1.0 && px.y < 1.0) { o = vec2f(deepest(), 0.0); }
  return vec4f(h / hw, select(c.g, n / nw, nw > 0.0), o);
}`;

export default defineNode({
  id: 'smoke-from-depth',
  title: 'Depth Smoke',
  category: 'elements',
  description:
    'Turns what a depth map sees into 3D smoke, live. A person looks as if made of smoke, with their face and expressions lit by your light, and you can turn the camera around them. Add it and a smoking bust shows at once. Wire Depth from Live Depth or AI Depth to smoke your own picture, move Farthest until only you are left, and set the wind and the light. Wire Light nodes into Lights to light the smoke with lamps you drag on the picture.',
  guide: {
    does: 'Whatever is in front of the camera turns to smoke that rises and drifts, lit so its shape shows. It smokes as soon as you add it.',
    steps: [
      'Add it: a smoking head rises. Press Orbit view on the picture and drag to walk around the smoke; Turn does the same with a slider.',
      'Right-click your camera or video and pick "Turn into smoke". Or wire Live Depth into Depth.',
      'Move Farthest up until only you are left. Wire Person Mask into Only here to be exact. Detail makes nose and lips stand out more.',
      'Set Wind and Light direction (180 lights from behind). Or press Add a light and drag a real lamp on the picture: behind you it rims you.',
    ],
    seeAlso: ['depth-live', 'person-mask', 'light-3d', 'smoke-fire-3d', 'rain-on-depth'],
  },
  keywords: ['smoke', 'vapor', 'mist', 'ghost', 'depth', '3d', 'particles', 'volumetric', 'portrait', 'live', 'orbit', 'point cloud', 'dissolve'],
  inputs: {
    depth: { type: 'image', label: 'Depth' },
    image: { type: 'image', label: 'Picture' },
    mask: { type: 'mask', label: 'Only here' },
    lights: { type: 'model', multi: true, label: 'Lights', addLabel: '+ add light' },
    camera: { type: 'camera', label: 'Camera', visibleIf: (p) => p.__advanced === true || p.useCamera === true },
  },
  outputs: { image: { type: 'image', label: 'Image' } },
  defaultPins: ['near', 'far', 'amount', 'detailBoost', 'turn', 'wind', 'windDir'],
  params: {
    near: { type: 'number', default: 1, min: 0, max: 1, step: 0.01, label: 'Nearest', hint: 'The nearest depth that smokes (1 = right at the camera, white in the depth map).' },
    far: { type: 'number', default: 0.35, min: 0, max: 1, step: 0.01, label: 'Farthest', hint: 'The farthest depth that smokes. Move it up until only you are left.' },
    amount: { type: 'number', default: 1, min: 0.05, max: 4, softMax: 2.5, step: 0.01, label: 'Amount', hint: 'How thick the smoke is.' },
    // a node saved before this setting keeps the depth as it was
    detailBoost: { type: 'number', default: DETAIL_DEFAULT, absent: 0, min: 0, max: 4, softMax: 3, step: 0.01, label: 'Detail', hint: 'Makes small features like a nose and lips stand out more. 0 leaves the depth as it is.' },
    turn: { type: 'number', default: 0, min: -180, max: 180, step: 1, unit: 'deg', label: 'Turn', hideWhenWired: 'camera', hint: 'Walk the camera around the smoke. 0 is the view of the picture.' },
    wind: { type: 'number', default: 0, min: 0, max: 2, step: 0.01, label: 'Wind', hint: 'How hard the wind carries the smoke. 0 is still air.' },
    windDir: { type: 'number', default: 0, min: -180, max: 180, step: 1, unit: 'deg', label: 'Wind direction', hint: '0 blows to the right, 90 away from the camera, 180 to the left, -90 toward the camera.' },
    lightDir: { type: 'number', default: -55, min: -180, max: 180, step: 1, unit: 'deg', label: 'Light direction', group: 'Light', visibleIf: ownLight, hint: 'Where the light comes from: 0 from the camera, -90 from the left, 90 from the right, 180 from behind (the smoke glows).' },
    lightHeight: { type: 'number', default: 30, min: -90, max: 90, step: 1, unit: 'deg', label: 'Light height', group: 'Light', visibleIf: ownLight, hint: 'Above 0 lights from above, below 0 from underneath.' },
    lightColor: { type: 'color', default: [1, 0.95, 0.88, 1], label: 'Light color', group: 'Light', visibleIf: ownLight },
    ambient: { type: 'number', default: 0.16, min: 0, max: 1, step: 0.01, label: 'Ambient light', group: 'Light', hint: 'Light from everywhere. Lower gives deeper shadows.' },
    glow: { advanced: true, type: 'number', default: GLOW_DEFAULT, min: 0, max: 1, step: 0.01, label: 'Glow through', group: 'Light', hint: 'How much light comes through the smoke when the light is behind it.' },
    shadows: { advanced: true, type: 'number', default: 1, min: 0, max: 3, softMax: 2, step: 0.01, label: 'Shadows', group: 'Light', hint: 'How much the smoke shades itself. 0 lets the light go everywhere.' },
    tilt: { advanced: true, type: 'number', default: 0, min: -80, max: 80, step: 1, unit: 'deg', label: 'Tilt', group: 'View', hideWhenWired: 'camera', hint: 'Look from above (over 0) or below.' },
    zoom: { advanced: true, type: 'number', default: 1, min: 0.3, max: 3, step: 0.01, label: 'Zoom', group: 'View', hideWhenWired: 'camera' },
    // only old projects have it on (a wired camera needs no switch); kept so they load and look as before
    useCamera: { type: 'bool', default: false, label: 'Use a camera', visibleIf: () => false, hint: 'Only in older projects. A wired 3D Camera is used without it.' },
    relief: { advanced: true, type: 'number', default: 0.6, min: 0, max: 2, step: 0.01, label: 'Relief', group: 'Shape', hint: 'How deep the depth map is in 3D.' },
    thickness: { advanced: true, type: 'number', default: 0.3, min: 0, max: 1, step: 0.01, label: 'Thickness', group: 'Shape', hint: 'How deep the smoke is behind the surface. 0.3 is about as deep as a head.' },
    back: {
      advanced: true,
      type: 'enum',
      default: 'rounded',
      label: 'Back',
      group: 'Shape',
      hint: 'A depth map only sees the front. Rounded makes up a smooth back; Open leaves a thin shell.',
      options: [
        { value: 'rounded', label: 'Rounded' },
        { value: 'open', label: 'Open' },
      ],
    },
    rise: { advanced: true, type: 'number', default: 1, min: 0, max: 3, step: 0.01, label: 'Rise', group: 'Motion', hint: 'How fast the smoke goes up.' },
    swirl: { advanced: true, type: 'number', default: 1, min: 0, max: 3, step: 0.01, label: 'Swirl', group: 'Motion', hint: 'How much it curls as it drifts away. 0 is smooth.' },
    life: { advanced: true, type: 'number', default: 1.2, min: 0.2, max: 4, step: 0.05, unit: 's', label: 'Life', group: 'Motion', hint: 'How long smoke lasts. Short keeps the face sharp, long leaves trails.' },
    speed: { advanced: true, type: 'number', default: 1, min: 0.05, max: 1, step: 0.01, label: 'Slow motion', group: 'Motion', hint: 'How fast the smoke runs. 1 is natural, lower is slow motion.' },
    seed: { advanced: true, type: 'number', default: 1, min: 0, max: 9999, step: 1, integer: true, label: 'Seed', group: 'Motion', hint: 'Another number gives another arrangement.' },
    detail: {
      advanced: true,
      type: 'enum',
      default: 'auto',
      // a node saved before Automatic without the setting stays as it was
      absent: 'normal',
      label: 'Quality',
      group: 'Quality',
      hint: 'Automatic picks Phone on a phone and Normal on a computer. Particles: Phone 100 thousand, Normal 400 thousand, High 1 million. Phone also draws at a lower resolution.',
      options: [
        { value: 'auto', label: 'Automatic' },
        { value: 'phone', label: 'Phone' },
        { value: 'normal', label: 'Normal' },
        { value: 'high', label: 'High' },
      ],
    },
    color: { advanced: true, type: 'color', default: [0.86, 0.88, 0.92, 1], label: 'Smoke color', group: 'Look' },
    colorFrom: {
      advanced: true,
      type: 'enum',
      default: 'smoke',
      label: 'Color from',
      group: 'Look',
      hint: 'From picture gives each bit of smoke the color of the Picture where it started.',
      options: [
        { value: 'smoke', label: 'Smoke color' },
        { value: 'picture', label: 'From picture' },
      ],
    },
    background: {
      advanced: true,
      type: 'enum',
      default: 'black',
      label: 'Background',
      group: 'Look',
      options: [
        { value: 'black', label: 'Black' },
        { value: 'none', label: 'See-through' },
      ],
    },
  },
  // opacity is shared out over the particle count, so more of them keep the look
  heavy: { best: () => ({ detail: 'high' }) },
  noteFix,
  summary: (p, wired) => {
    if (wired && !wired.has('depth')) return 'Wire Depth to smoke your picture';
    // how many lamps arrive is only known when rendering: the node's note says it
    const range = `Depth ${(p.far as number).toFixed(2)} to ${(p.near as number).toFixed(2)}`;
    const lit = wired?.has('lights') ? `Lit by your lights · ${range}` : range;
    return wired?.has('camera') ? `View from camera · ${lit}` : lit;
  },
  async render(ctx) {
    const { gpu } = ctx;
    const p = ctx.params;
    const pic = ctx.in.image as ImageValue | null;
    const depthIn = ctx.in.depth as ImageValue | null;
    const maskIn = ctx.in.mask as MaskValue | null;
    const out = pic ?? depthIn ?? ctx.canvas;
    const aspect = out.width / out.height;
    const detail = (p.detail === 'auto' ? (lightDevice() ? 'phone' : 'normal') : p.detail in SMOKE_DETAIL ? p.detail : 'normal') as keyof typeof SMOKE_DETAIL;
    const heavy = noteFix(p, { light: lightDevice() })?.note;
    const long = Math.min(GRID_LONG[detail], depthIn ? Math.max(depthIn.width, depthIn.height) : Math.max(out.width, out.height));
    const grid = { width: Math.max(16, Math.round(aspect >= 1 ? long : long * aspect)), height: Math.max(16, Math.round(aspect >= 1 ? long / aspect : long)), unit: 1 };
    const t = ctx.time;
    const loopFrames = t.loop ? Math.max(1, Math.round(t.loopSeconds * t.fps)) : 0;
    const fromPic = p.colorFrom === 'picture' && !!pic;
    const run = smokeRun(gpu, ctx.path, SMOKE_DETAIL[detail]);
    const near = Math.max(p.near, p.far);
    const far = Math.min(p.near, p.far);
    const rounded = p.back === 'rounded';
    // the depth grid and the guessed back are kept while nothing they are made from can have changed
    const live = ctx.inputIsLive('depth') || ctx.inputIsLive('mask');
    const still = !live && !ctx.inputVaries('depth') && !ctx.inputVaries('mask');
    const source = `${grid.width}x${grid.height}|${ctx.inputSignature('depth', { ignoreLiveTick: true })}|${ctx.inputSignature('mask', { ignoreLiveTick: true })}`;
    const recycle = (made: { texture: GPUTexture }) => gpu.recycle(made);
    const textures: Record<string, ImageValue | MaskValue> = {};
    if (depthIn) textures.depthMap = depthIn;
    if (maskIn) textures.onlyHere = maskIn;
    const depth = run.keep('grid', source, still ? 0 : 1, () => gpu.pass({ label: 'depth-smoke-prep', size: grid, format: 'rgba16float', textures, wgsl: prep(!!depthIn, !!maskIn) }), recycle);
    // "Detail": worked out like the grid; over moving depth it follows on from the frame before (not after a jump, a scrub or a new size)
    const boost = p.detailBoost;
    let fine: GPUTexture | null = null;
    if (boost > 0) {
      const half = { width: Math.max(16, grid.width >> 1), height: Math.max(16, grid.height >> 1), unit: 1 };
      const frame = Math.round(t.frame);
      // a video is worked out once per frame, so drawing the same frame again gives the same picture
      const key = `${source}|${near}|${far}|${still || live ? '' : frame}`;
      fine = run.keep('detail', key, live ? 1 : 0, (had) => {
        const step = frame - run.detailFrame;
        const follows = !still && !!had && had.width === half.width && had.height === half.height && (step === 1 || (live && step === 0));
        run.detailFrame = frame;
        const across = gpu.pass({ label: 'depth-smoke-base', size: half, format: 'rgba16float', textures: { prepTex: { texture: depth } }, uniforms: { near, far }, wgsl: BASE_X });
        const made = gpu.pass({ label: 'depth-smoke-detail', size: half, format: 'rgba16float', textures: { prepTex: { texture: depth }, across, before: { texture: follows ? had : across.texture } }, uniforms: { near, far, hold: follows ? DETAIL_HOLD : 0 }, wgsl: DETAIL });
        gpu.recycle(across);
        return made;
      }, recycle);
    }
    let shape: GPUTexture | null = null;
    if (rounded) {
      const small = { width: Math.max(16, Math.round(aspect >= 1 ? SHAPE_LONG : SHAPE_LONG * aspect)), height: Math.max(16, Math.round(aspect >= 1 ? SHAPE_LONG / aspect : SHAPE_LONG)), unit: 1 };
      // the back is a blurred guess: a live camera gets a new one every third picture, a video or an animation every picture
      shape = run.keep('shape', `${source}|${near}|${far}`, live ? 3 : still ? 0 : 1, () => {
        const runs = gpu.pass({ label: 'depth-smoke-runs', size: small, format: 'rgba16float', textures: { prepTex: { texture: depth } }, uniforms: { near, far }, wgsl: RUNS });
        const made = gpu.pass({ label: 'depth-smoke-shape', size: small, format: 'rgba16float', textures: { runs }, wgsl: SMOOTH });
        gpu.recycle(runs);
        return made;
      }, recycle);
    }
    // the smoke is summed at half size on a large picture (the Phone detail: smaller still): softer, and much less work
    const scale = Math.min(out.width, out.height) > 480 ? (detail === 'phone' ? 0.375 : 0.5) : 1;
    let sums: SmokeSums | null = null;

    // the camera: the wired one, or its own orbit around the middle of the depth range
    const wired = ctx.in.camera as CameraValue | null;
    // where the smoke stands for a camera: scene units per picture height, and the world depth of the middle of the depth range
    const old = p.useCamera === true;
    const space = lampSpace(near, far, p.relief, null);
    const unit = old ? OLD_UNIT : space.height;
    const midZ = old ? 0 : space.z;
    const short = Math.min(out.width, out.height);
    const own: CameraValue = {
      kind: 'camera',
      projection: 'perspective',
      // Turn 0 puts every point back on the pixel it came from
      fov: (2 * Math.atan(short / (2 * out.height * EYE * p.zoom)) * 180) / Math.PI,
      orthoSize: unit,
      position: orbitPosition([0, 0, midZ], EYE * unit, p.turn, p.tilt),
      target: [0, 0, midZ],
      roll: 0,
      shift: [0, 0],
    };
    const cam = wired ?? own;
    // for the viewer's Orbit view only: start from this view and turn about the same point as Turn
    publishView(ctx.path, wired ? null : own, own.target);
    const basis = cameraBasis(cam);
    // lamps of Light nodes replace the node's own light, also when all of them are turned down to nothing
    const models = ((ctx.in.lights as (ModelValue | null)[] | null) ?? []).filter((m): m is ModelValue => !!m);
    const lamps = lampsOf(models.flatMap((m) => m.parts));
    const hasLamp = models.some((m) => m.parts.some((q) => q.light));
    const lit = !models.length ? null : lamps.length ? `Lit by ${lamps.length} ${lamps.length === 1 ? 'light' : 'lights'}` : hasLamp ? 'Lights are off: only Ambient light' : 'No light in Lights: unwire it to set one here';
    const note = [heavy, lit].filter(Boolean).join('. ');
    if (note) ctx.note(note);
    // the light is set as seen from the picture, so it stays on the smoke while the camera walks around
    const az = (p.lightDir * Math.PI) / 180;
    const el = (p.lightHeight * Math.PI) / 180;

    const sig = [ctx.inputSignature('depth', { ignoreLiveTick: true }), ctx.inputSignature('mask', { ignoreLiveTick: true }), fromPic ? ctx.inputSignature('image', { ignoreLiveTick: true }) : ''].join('|');
    // a box round the smoke, for the light's map: the picture, the depth range, the back and how far it drifts
    const drift = 0.45 * p.wind * p.life * 0.7;
    const blow = (p.windDir * Math.PI) / 180;
    const up = 0.15 * p.rise * p.life * 0.7;
    const front = ((near - far) * p.relief) / 2 + 0.05 + (boost > 0 ? DETAIL_MOST * (near - far) * p.relief : 0);
    const behind = front + (rounded ? Math.min(0.5, p.thickness) : p.thickness * 0.22);
    const box = {
      center: [(Math.cos(blow) * drift) / 2, up / 2, (behind - front) / 2 + (Math.sin(blow) * drift) / 2],
      half: [aspect * 0.55 + (Math.abs(Math.cos(blow)) * drift) / 2, 0.57 + up / 2, (front + behind) / 2 + (Math.abs(Math.sin(blow)) * drift) / 2],
    };
    await run.ensure(
      { count: run.count, near, far, relief: p.relief, thickness: p.thickness, rise: p.rise, swirl: p.swirl, life: p.life, wind: p.wind, windDir: p.windDir, seed: p.seed, rounded, boost },
      { frame: t.frame, fps: t.fps, speed: p.speed, loopFrames },
      depth,
      fine,
      shape,
      fromPic ? pic!.texture : null,
      aspect,
      sig,
      () => {
        sums = drawSmoke(gpu, run, Math.max(1, Math.round(out.width * scale)), Math.max(1, Math.round(out.height * scale)), {
          camPos: basis.position,
          camRight: basis.right,
          camUp: basis.up,
          camFwd: basis.forward,
          ortho: cam.projection === 'orthographic',
          fovTan: Math.tan((Math.min(170, Math.max(1, cam.fov)) * Math.PI) / 360),
          orthoHalf: Math.max(0.001, cam.orthoSize) / 2,
          shift: cam.shift,
          unit,
          midZ,
          light: [Math.sin(az) * Math.cos(el), Math.sin(el), -Math.cos(az) * Math.cos(el)],
          lightColor: p.lightColor as number[],
          ambient: p.ambient,
          smoke: p.color as number[],
          fromPic,
          amount: p.amount,
          glow: p.glow,
          shadows: p.shadows,
          box,
          lamps: hasLamp ? { list: lamps, space: old && wired ? lampSpace(near, far, p.relief, OLD_UNIT) : space } : undefined,
        });
      },
    );
    const { sums: light, cover } = sums!;
    const image = gpu.pass({
      label: 'depth-smoke-over',
      size: out,
      textures: { sums: { texture: light }, cover: { texture: cover } },
      wgsl: /* wgsl */ `${SMOKE_RESOLVE}
fn fx(uv: vec2f, px: vec2f) -> vec4f {
  let s = clamp(smokeResolve(uv), vec4f(0.0), vec4f(1.0));
  return ${p.background === 'black' ? 'vec4f(s.rgb, 1.0)' : 'vec4f(min(s.rgb, vec3f(s.a)), s.a)'};
}`,
    });
    gpu.releaseScratchTexture(light);
    gpu.releaseScratchTexture(cover);
    return { image };
  },
});
