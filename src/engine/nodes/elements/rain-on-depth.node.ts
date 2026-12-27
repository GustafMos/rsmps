import { defineNode } from '../../define';
import { publishView } from '../../lib/live-view';
import { LENS_NOTE } from '../../lib/node-camera';
import { drawRain3d, ownRainCamera } from '../../lib/rain-depth/draw3d';
import { drawRain, rainRun } from '../../lib/rain-depth/sim';
import type { CameraValue, ImageValue } from '../../types';

/**
 * Rain: drops that fall through the picture and land on the real surfaces of a depth map (lib/rain-depth/sim.ts). One compute pass per
 * step, one instanced draw. The depth map is read again every step, so a live camera's rain lands on what is there now.
 */

/** Long side of the depth grid the drops collide with. */
const GRID_LONG = 512;
/** Seconds of motion a streak shows at Streak 1. */
const SHUTTER = 1 / 40;

/** How faint Catch light may make a drop in the dark, at Catch light 1. */
const DARK_GAIN = 0.6;
/** Where the ground starts when no depth is wired: far at this height, nearest at the bottom edge. */
const HORIZON = 0.62;

/** r = the depth the drops hit (thin things kept), g = a softened copy for the slope of an edge. */
const prep = (hasDepth: boolean) => /* wgsl */ `
fn dp(uv: vec2f) -> f32 {
  ${hasDepth ? 'return textureSampleLevel(depthMap, smp, uv, 0.0).r;' : `return clamp((uv.y - ${HORIZON}) / ${1 - HORIZON}, 0.0, 1.0);`}
}
fn fx(uv: vec2f, px: vec2f) -> vec4f {
  let t = 1.0 / u.size;
  let sharp = max(max(dp(uv + t * vec2f(-0.25, -0.25)), dp(uv + t * vec2f(0.25, -0.25))), max(dp(uv + t * vec2f(-0.25, 0.25)), dp(uv + t * vec2f(0.25, 0.25))));
  var soft = 0.0;
  for (var j = -1; j <= 1; j++) {
    for (var i = -1; i <= 1; i++) { soft += dp(uv + t * vec2f(f32(i), f32(j)) * 2.0); }
  }
  return vec4f(sharp, soft / 9.0, 0.0, 1.0);
}`;

export default defineNode({
  id: 'rain-on-depth',
  title: 'Rain',
  category: 'elements',
  description:
    'Live rain that lands on the real surfaces of a scene. Drops fall through the picture, splash on the floor, run down an umbrella and pour off its rim, and pass behind people. Add it and rain already falls onto a floor. Wire a picture into Picture and its depth into Depth (from Live Depth or AI Depth) so it lands on the things in it.',
  guide: {
    does: 'Rain over your picture or live camera that hits what is there: it splashes, slides off and hides behind people. It rains as soon as you add it, with nothing wired.',
    steps: [
      'Add it. Rain already falls and splashes on a floor.',
      'Wire your picture or camera into Picture, and its Live Depth into Depth so the rain lands on things. Or right-click the picture and pick "Rain in this scene".',
      'Amount is how hard it rains, Wind blows it sideways. Farthest and Nearest rain (Advanced settings) keep it near or far.',
      'To look around it, drag on the picture with the middle mouse button. On a phone, press Orbit view, then drag.',
    ],
    seeAlso: ['depth-live', 'depth-ai', 'simulate-points'],
  },
  keywords: ['rain', 'rainfall', 'weather', 'storm', 'drops', 'drizzle', 'downpour', 'umbrella', 'depth', 'splash', 'live', 'particles', '3d', 'orbit', 'camera', 'turn around', 'look around', 'relief'],
  inputs: {
    image: { type: 'image', label: 'Picture' },
    depth: { type: 'image', label: 'Depth' },
    camera: { type: 'camera', label: 'Camera', visibleIf: (p) => p.__advanced === true },
  },
  outputs: {
    image: { type: 'image', label: 'Image' },
    rain: { type: 'image', label: 'Rain only', hint: 'Just the drops on a transparent background.' },
  },
  optionalOutputs: ['rain'],
  defaultPins: ['amount', 'speed'],
  params: {
    amount: { type: 'number', default: 3500, min: 0, max: 400000, softMax: 120000, step: 100, integer: true, label: 'Amount', hint: 'Drops per second. A few thousand is a shower, 100000 and more is a downpour.' },
    speed: { type: 'number', default: 1, min: 0.05, max: 1, step: 0.01, label: 'Slow motion', hint: 'How fast the rain runs. 1 is natural, lower is slow motion.' },
    wind: { type: 'number', default: 0, min: -1, max: 1, step: 0.01, label: 'Wind', hint: 'Blows the rain left (below 0) or right (above 0).' },
    size: { type: 'number', default: 1.4, absent: 2.4, min: 0.5, max: 16, step: 0.1, unit: 'px', label: 'Drop size', hint: 'How thick the drops are. Near drops look bigger than far ones.' },
    streak: { advanced: true, type: 'number', default: 1.6, absent: 1, min: 0, max: 4, step: 0.05, label: 'Streak', group: 'Look', hint: 'How long the streaks are. 0 is round drops.' },
    color: { advanced: true, type: 'color', default: [0.86, 0.91, 1, 1], label: 'Color', group: 'Look' },
    opacity: { advanced: true, type: 'number', default: 0.6, absent: 0.85, min: 0, max: 1, step: 0.01, label: 'Opacity', group: 'Look' },
    lit: { advanced: true, type: 'number', default: 0.7, absent: 0, min: 0, max: 1, step: 0.01, label: 'Catch light', group: 'Look', hint: 'Drops take the light of the picture around them: bright and coloured near lamps, faint in the dark.', aka: ['lamp light', 'glow', 'night rain'] },
    rings: { advanced: true, type: 'number', default: 0, min: 0, max: 1, step: 0.01, label: 'Rings', group: 'Landing', hint: 'Rings spreading where drops hit ground that faces up. For wet streets and puddles.', aka: ['ripples', 'puddle rings'] },
    splash: { advanced: true, type: 'number', default: 0.6, min: 0, max: 1, step: 0.01, label: 'Splash', group: 'Landing', hint: 'How many drops burst when they hit. The others run along the surface and drip off.' },
    splashDetail: { advanced: true, type: 'number', default: 1, absent: 0, min: 0, max: 1, step: 0.01, label: 'Splash detail', group: 'Landing', hint: 'Splashes and run-off break into fine, thin spray. 0 gives round beads.', aka: ['fine spray', 'droplets', 'splash crown', 'mist'] },
    grip: { advanced: true, type: 'number', default: 0.15, min: 0, max: 1, step: 0.01, label: 'Grip', group: 'Landing', hint: 'How much water clings. Higher runs off more slowly.' },
    thickness: { advanced: true, type: 'number', default: 0.35, min: 0.02, max: 1, step: 0.01, label: 'Surface depth', group: 'Landing', hint: 'How far behind a surface, in depth, rain still hits it. Rain farther back passes behind the thing.' },
    zFar: { advanced: true, type: 'number', default: 0, min: 0, max: 1, step: 0.01, label: 'Farthest rain', group: 'Depth spread', hint: 'Rain only falls from this depth (0 = far, black in the depth map)...' },
    zNear: { advanced: true, type: 'number', default: 1, min: 0, max: 1, step: 0.01, label: 'Nearest rain', group: 'Depth spread', hint: '...to this one (1 = right at the camera, white).' },
    gravity: { advanced: true, type: 'number', default: 1, min: 0.2, max: 3, step: 0.01, label: 'Gravity', group: 'Motion', hint: 'How heavily the drops fall.' },
    relief: { advanced: true, type: 'number', default: 0.6, min: 0, max: 2, step: 0.01, label: 'Relief', group: '3D view', hint: 'How far things stand out from each other when you look from the side.', visibleIf: (p) => !!(p.__wired as string[] | undefined)?.includes('camera') },
    seed: { advanced: true, type: 'number', default: 1, min: 0, max: 9999, step: 1, integer: true, label: 'Seed', group: 'Motion', hint: 'Another number gives another arrangement of drops.' },
    maxDrops: { advanced: true, type: 'number', default: 400000, min: 1000, max: 1000000, softMax: 500000, step: 1000, integer: true, label: 'Max drops', group: 'Motion', hint: 'The most drops kept at once. Lower it if a slow device stutters.' },
  },
  summary: (p, wired) => (wired && !wired.has('depth') ? 'Wire Depth in so rain lands on things' : `${Math.round(p.amount as number)} drops a second`),
  async render(ctx) {
    const { gpu } = ctx;
    const p = ctx.params;
    const pic = ctx.in.image;
    const depthIn = ctx.in.depth;
    const out = pic ?? ctx.canvas;
    const aspect = out.width / out.height;
    const long = depthIn ? Math.min(GRID_LONG, Math.max(depthIn.width, depthIn.height)) : GRID_LONG;
    const grid = { width: Math.max(16, Math.round(aspect >= 1 ? long : long * aspect)), height: Math.max(16, Math.round(aspect >= 1 ? long / aspect : long)), unit: 1 };
    const depth: ImageValue = gpu.pass({ label: depthIn ? 'rain-depth' : 'rain-floor', size: grid, format: 'rgba16float', textures: depthIn ? { depthMap: depthIn } : {}, wgsl: prep(!!depthIn) });

    const t = ctx.time;
    const loopFrames = t.loop ? Math.max(1, Math.round(t.loopSeconds * t.fps)) : 0;
    const run = rainRun(gpu, ctx.path, Math.round(p.maxDrops));
    const rain = gpu.alloc(out.width, out.height, out.unit, 'rgba8unorm');
    // through a wired camera: the picture stands as a relief and the drops fall in it (draw3d.ts). The drops themselves are the same.
    const wired = ctx.in.camera as CameraValue | null;
    // for the viewer's Orbit view only: where to start from
    publishView(ctx.path, wired ? null : ownRainCamera(out.width, out.height), [0, 0, 0]);
    const relief = wired ? gpu.alloc(out.width, out.height, out.unit, 'rgba8unorm') : null;
    await run.ensure(
      { amount: p.amount, wind: p.wind, gravity: p.gravity, splash: p.splash, grip: p.grip, zFar: p.zFar, zNear: p.zNear, thick: p.thickness, seed: p.seed, maxDrops: p.maxDrops },
      { frame: t.frame, fps: t.fps, speed: p.speed, loopFrames },
      depth.texture,
      aspect,
      ctx.inputSignature('depth', { ignoreLiveTick: true }),
      () => {
        const look = { widthPx: p.size, shutter: SHUTTER * p.streak * (0.25 + 0.75 * p.speed), color: p.color as number[], opacity: p.opacity, gravity: p.gravity, rings: p.rings, detail: p.splashDetail };
        if (!wired) return drawRain(gpu, run, depth.texture, rain, look);
        // a live picture can be remembered behind things that move; anything else is decided by its frame alone, so export and scrubbing agree
        const live = ctx.inputIsLive('image') || ctx.inputIsLive('depth') ? { key: `${t.frame}|${ctx.inputSignature('image')}|${ctx.inputSignature('depth')}`, fps: t.fps } : undefined;
        if (drawRain3d(gpu, run, depth, relief!, rain, look, { camera: wired, relief: p.relief, pic: pic ?? null, live })) ctx.note(LENS_NOTE);
      },
    );
    // over a moving depth picture the drops and splashes carry what the frames before showed
    if (ctx.inputVaries('depth')) ctx.buildsOnPast?.();
    gpu.recycle(depth);
    const under = relief ?? pic;
    // the light the drops catch: what is under the rain (through a camera: the relief), small and soft
    const lit = pic && p.lit > 0 ? p.lit : 0;
    const k = 72 / Math.max(out.width, out.height);
    const glow = lit
      ? gpu.pass({
          label: 'rain-light',
          size: { width: Math.max(4, Math.round(out.width * k)), height: Math.max(4, Math.round(out.height * k)), unit: 1 },
          format: 'rgba16float',
          textures: { pic: under! },
          wgsl: /* wgsl */ `fn fx(uv: vec2f, px: vec2f) -> vec4f {
  var c = vec3f(0.0);
  for (var j = 0; j < 6; j++) {
    for (var i = 0; i < 6; i++) {
      // values below 0 (float pictures) would make pow() NaN
      let s = max(textureSampleLevel(pic, smp, uv + (vec2f(f32(i), f32(j)) - 2.5) / (6.0 * u.size), 0.0).rgb, vec3f(0.0));
      // lamps and lit windows count for far more than their size
      c += s * (1.0 + 7.0 * pow(min(dot(s, vec3f(0.2126, 0.7152, 0.0722)), 1.0), 6.0));
    }
  }
  return vec4f(c / 36.0, 1.0);
}`,
        })
      : null;
    const image = gpu.pass({
      label: under ? 'rain-over' : 'rain-on-black',
      size: out,
      textures: glow ? { rainTex: rain, pic: under!, glow } : under ? { rainTex: rain, pic: under } : { rainTex: rain },
      uniforms: { lit },
      wgsl: /* wgsl */ `fn fx(uv: vec2f, px: vec2f) -> vec4f {
  let r = textureSampleLevel(rainTex, smpNearest, uv, 0.0);
  let b = ${under ? 'textureSampleLevel(pic, smp, uv, 0.0)' : 'vec4f(0.0, 0.0, 0.0, 1.0)'};
  ${
    glow
      ? `var near = vec3f(0.0);
  var halo = vec3f(0.0);
  let t = 1.0 / vec2f(textureDimensions(glow));
  for (var j = -1; j <= 1; j++) {
    for (var i = -1; i <= 1; i++) { near += textureSampleLevel(glow, smp, uv + t * 2.6 * vec2f(f32(i), f32(j)), 0.0).rgb; }
  }
  for (var k = 0; k < 16; k++) {
    let a = f32(k) * 2.39996;
    halo += textureSampleLevel(glow, smp, uv + t * (4.0 + 0.6 * f32(k)) * vec2f(cos(a), sin(a)), 0.0).rgb;
  }
  let l = near / 9.0 * 0.5 + halo / 16.0 * 0.9;
  let lum = dot(l, vec3f(0.2126, 0.7152, 0.0722));
  // fainter in the dark (never below DARK_GAIN, or night rain without a lamp is gone), strong and tinted where a lamp is
  let gain = mix(1.0, clamp(0.25 + 4.5 * lum * lum + 2.0 * lum, ${DARK_GAIN}, 2.6), u.lit);
  // (too dark to have a colour: no tint, which would only darken the drops further)
  let tint = mix(vec3f(1.0), l / max(lum, 0.001) * 0.6 + 0.4, u.lit * 0.8 * smoothstep(0.015, 0.12, lum));
  let a = min(r.a * gain, 1.0);
  return vec4f(r.rgb * (a / max(r.a, 0.0001)) * tint + b.rgb * (1.0 - a), a + b.a * (1.0 - a));`
      : 'return r + b * (1.0 - r.a);'
  }
}`,
    });
    if (glow) gpu.recycle(glow);
    if (relief) gpu.recycle(relief);
    if (ctx.wants('rain')) return { image, rain };
    gpu.recycle(rain);
    return { image };
  },
});
