import { defineNode } from '../../define';
import { cameraBasis, orbitPosition } from '../../lib/gen-camera';
import { drawSmoke, EYE, SMOKE_DETAIL, smokeRun } from '../../lib/smoke-depth/sim';
import type { CameraValue, ImageValue, MaskValue } from '../../types';

/**
 * Depth Smoke: whatever a depth map sees, made of smoke in 3D (lib/smoke-depth/sim.ts). Particles are born on the depth surface and drift away;
 * the depth map is read again every step, so a live camera's smoke follows what is there now. One compute pass per step, one instanced draw.
 */

/** Long side of the depth grid the particles are born on. */
const GRID_LONG = 960;
/** Scene units per picture height when a camera is wired (the picture is 2 units tall, like other 3D things). */
const WIRED_UNIT = 2;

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

export default defineNode({
  id: 'smoke-from-depth',
  title: 'Depth Smoke',
  category: 'elements',
  description:
    'Turns what a depth map sees into 3D smoke, live. A person looks as if made of smoke, with their face and expressions lit by your light, and you can turn the camera around them. Add it and a smoking bust shows at once. Wire Depth from Live Depth or AI Depth to smoke your own picture, move Farthest until only you are left, and set the wind and the light.',
  guide: {
    does: 'Whatever is in front of the camera turns to smoke that rises and drifts, lit so its shape shows. It smokes as soon as you add it.',
    steps: [
      'Add it. A head made of smoke already rises; drag Turn to look at it from the side.',
      'Right-click your camera or video and pick "Turn into smoke". Or wire Live Depth into Depth.',
      'Move Farthest up until only you are left. Wire Person Mask into Only here to be exact.',
      'Set Light direction so the face has shadows, then Wind and Wind direction.',
    ],
    seeAlso: ['depth-live', 'person-mask', 'smoke-fire-3d', 'rain-on-depth'],
  },
  keywords: ['smoke', 'vapor', 'mist', 'ghost', 'depth', '3d', 'particles', 'volumetric', 'portrait', 'live', 'orbit', 'point cloud', 'dissolve'],
  inputs: {
    depth: { type: 'image', label: 'Depth' },
    image: { type: 'image', label: 'Picture' },
    mask: { type: 'mask', label: 'Only here' },
    camera: { type: 'camera', label: 'Camera', visibleIf: (p) => p.useCamera === true },
  },
  outputs: { image: { type: 'image', label: 'Image' } },
  defaultPins: ['near', 'far', 'amount', 'turn', 'wind', 'windDir'],
  params: {
    near: { type: 'number', default: 1, min: 0, max: 1, step: 0.01, label: 'Nearest', hint: 'The nearest depth that smokes (1 = right at the camera, white in the depth map).' },
    far: { type: 'number', default: 0.35, min: 0, max: 1, step: 0.01, label: 'Farthest', hint: 'The farthest depth that smokes. Move it up until only you are left.' },
    amount: { type: 'number', default: 1, min: 0.05, max: 4, softMax: 2.5, step: 0.01, label: 'Amount', hint: 'How thick the smoke is.' },
    turn: { type: 'number', default: 0, min: -180, max: 180, step: 1, unit: 'deg', label: 'Turn', hint: 'Walk the camera around the smoke. 0 is the view of the picture.' },
    wind: { type: 'number', default: 0, min: 0, max: 2, step: 0.01, label: 'Wind', hint: 'How hard the wind carries the smoke. 0 is still air.' },
    windDir: { type: 'number', default: 0, min: -180, max: 180, step: 1, unit: 'deg', label: 'Wind direction', hint: '0 blows to the right, 90 away from the camera, 180 to the left, -90 toward the camera.' },
    lightDir: { type: 'number', default: -55, min: -180, max: 180, step: 1, unit: 'deg', label: 'Light direction', group: 'Light', hint: 'Where the light comes from: 0 from the camera, -90 from the left, 90 from the right.' },
    lightHeight: { type: 'number', default: 30, min: -90, max: 90, step: 1, unit: 'deg', label: 'Light height', group: 'Light', hint: 'Above 0 lights from above, below 0 from underneath.' },
    lightColor: { type: 'color', default: [1, 0.95, 0.88, 1], label: 'Light color', group: 'Light' },
    ambient: { type: 'number', default: 0.16, min: 0, max: 1, step: 0.01, label: 'Ambient light', group: 'Light', hint: 'Light from everywhere. Lower gives deeper shadows.' },
    tilt: { advanced: true, type: 'number', default: 0, min: -80, max: 80, step: 1, unit: 'deg', label: 'Tilt', group: 'View', hint: 'Look from above (over 0) or below.' },
    zoom: { advanced: true, type: 'number', default: 1, min: 0.3, max: 3, step: 0.01, label: 'Zoom', group: 'View' },
    useCamera: { advanced: true, type: 'bool', default: false, label: 'Use a camera', group: 'View', hint: 'Show a socket where you wire a 3D Camera. It then replaces Turn, Tilt and Zoom.' },
    relief: { advanced: true, type: 'number', default: 0.6, min: 0, max: 2, step: 0.01, label: 'Relief', group: 'Shape', hint: 'How deep the depth map is in 3D.' },
    thickness: { advanced: true, type: 'number', default: 0.3, min: 0, max: 1, step: 0.01, label: 'Thickness', group: 'Shape', hint: 'Some smoke starts a little behind the surface, so it is not paper thin from the side.' },
    rise: { advanced: true, type: 'number', default: 1, min: 0, max: 3, step: 0.01, label: 'Rise', group: 'Motion', hint: 'How fast the smoke goes up.' },
    swirl: { advanced: true, type: 'number', default: 1, min: 0, max: 3, step: 0.01, label: 'Swirl', group: 'Motion', hint: 'How much it curls as it drifts away. 0 is smooth.' },
    life: { advanced: true, type: 'number', default: 1.2, min: 0.2, max: 4, step: 0.05, unit: 's', label: 'Life', group: 'Motion', hint: 'How long smoke lasts. Short keeps the face sharp, long leaves trails.' },
    speed: { advanced: true, type: 'number', default: 1, min: 0.05, max: 1, step: 0.01, label: 'Slow motion', group: 'Motion', hint: 'How fast the smoke runs. 1 is natural, lower is slow motion.' },
    seed: { advanced: true, type: 'number', default: 1, min: 0, max: 9999, step: 1, integer: true, label: 'Seed', group: 'Motion', hint: 'Another number gives another arrangement.' },
    detail: {
      advanced: true,
      type: 'enum',
      default: 'normal',
      label: 'Detail',
      group: 'Quality',
      hint: 'How many particles: Phone 150 thousand, Normal 400 thousand, High 1 million.',
      options: [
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
  summary: (p, wired) =>
    wired && !wired.has('depth') ? 'Wire Depth to smoke your picture' : `Depth ${(p.far as number).toFixed(2)} to ${(p.near as number).toFixed(2)}`,
  async render(ctx) {
    const { gpu } = ctx;
    const p = ctx.params;
    const pic = ctx.in.image as ImageValue | null;
    const depthIn = ctx.in.depth as ImageValue | null;
    const maskIn = ctx.in.mask as MaskValue | null;
    const out = pic ?? depthIn ?? ctx.canvas;
    const aspect = out.width / out.height;
    const long = Math.min(GRID_LONG, depthIn ? Math.max(depthIn.width, depthIn.height) : Math.max(out.width, out.height));
    const grid = { width: Math.max(16, Math.round(aspect >= 1 ? long : long * aspect)), height: Math.max(16, Math.round(aspect >= 1 ? long / aspect : long)), unit: 1 };
    const textures: Record<string, ImageValue | MaskValue> = {};
    if (depthIn) textures.depthMap = depthIn;
    if (maskIn) textures.onlyHere = maskIn;
    const depth = gpu.pass({ label: 'depth-smoke-prep', size: grid, format: 'rgba16float', textures, wgsl: prep(!!depthIn, !!maskIn) });

    const t = ctx.time;
    const loopFrames = t.loop ? Math.max(1, Math.round(t.loopSeconds * t.fps)) : 0;
    const fromPic = p.colorFrom === 'picture' && !!pic;
    const run = smokeRun(gpu, ctx.path, SMOKE_DETAIL[p.detail as keyof typeof SMOKE_DETAIL] ?? SMOKE_DETAIL.normal);
    const smoke = gpu.alloc(out.width, out.height, out.unit ?? 1, 'rgba16float');

    // the camera: its own orbit around the middle of the depth range, or the wired one
    const wired = p.useCamera ? (ctx.in.camera as CameraValue | null) : null;
    const short = Math.min(out.width, out.height);
    const cam: CameraValue = wired ?? {
      kind: 'camera',
      projection: 'perspective',
      // Turn 0 puts every point back on the pixel it came from
      fov: (2 * Math.atan(short / (2 * out.height * EYE * p.zoom)) * 180) / Math.PI,
      orthoSize: 1,
      position: orbitPosition([0, 0, 0], EYE, p.turn, p.tilt),
      target: [0, 0, 0],
      roll: 0,
      shift: [0, 0],
    };
    const basis = cameraBasis(cam);
    // the light is set as seen from the picture, so it stays on the smoke while the camera walks around
    const az = (p.lightDir * Math.PI) / 180;
    const el = (p.lightHeight * Math.PI) / 180;

    const sig = [ctx.inputSignature('depth', { ignoreLiveTick: true }), ctx.inputSignature('mask', { ignoreLiveTick: true }), fromPic ? ctx.inputSignature('image', { ignoreLiveTick: true }) : ''].join('|');
    await run.ensure(
      { count: run.count, near: Math.max(p.near, p.far), far: Math.min(p.near, p.far), relief: p.relief, thickness: p.thickness, rise: p.rise, swirl: p.swirl, life: p.life, wind: p.wind, windDir: p.windDir, seed: p.seed },
      { frame: t.frame, fps: t.fps, speed: p.speed, loopFrames },
      depth.texture,
      fromPic ? pic!.texture : null,
      aspect,
      sig,
      () =>
        drawSmoke(gpu, run, smoke, {
          camPos: basis.position,
          camRight: basis.right,
          camUp: basis.up,
          camFwd: basis.forward,
          ortho: cam.projection === 'orthographic',
          fovTan: Math.tan((Math.min(170, Math.max(1, cam.fov)) * Math.PI) / 360),
          orthoHalf: Math.max(0.001, cam.orthoSize) / 2,
          shift: cam.shift,
          unit: wired ? WIRED_UNIT : 1,
          light: [Math.sin(az) * Math.cos(el), Math.sin(el), -Math.cos(az) * Math.cos(el)],
          lightColor: p.lightColor as number[],
          ambient: p.ambient,
          smoke: p.color as number[],
          fromPic,
          amount: p.amount,
        }),
    );
    gpu.recycle(depth);
    const image = gpu.pass({
      label: 'depth-smoke-over',
      size: out,
      textures: { smokeTex: smoke },
      wgsl: /* wgsl */ `fn fx(uv: vec2f, px: vec2f) -> vec4f {
  let s = clamp(textureSampleLevel(smokeTex, smpNearest, uv, 0.0), vec4f(0.0), vec4f(1.0));
  return ${p.background === 'black' ? 'vec4f(s.rgb, 1.0)' : 'vec4f(min(s.rgb, vec3f(s.a)), s.a)'};
}`,
    });
    gpu.recycle(smoke);
    return { image };
  },
});
