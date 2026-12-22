import { defineNode } from '../../define';
import { simpleCamera } from '../../lib/gen-camera';
import { drawSnow } from '../../lib/snow';

/**
 * Snowfall: flakes that fall in 3D round the camera (lib/snow.ts), computed from the time alone. With a 3D Scene's Depth wired in,
 * flakes behind things are hidden. They take some of the light of the picture behind them, so a night stays dark.
 */
export default defineNode({
  id: 'snow-3d',
  title: 'Snowfall',
  category: 'elements',
  description:
    'Snow falling in real 3D: near flakes are big and quick, far ones small, and they pass behind things. Add it and snow already falls over black. Wire a picture in, and for a 3D Scene also its Camera and Depth.',
  guide: {
    does: 'Snow over your picture or 3D scene that falls in depth and hides behind the things in front of it.',
    steps: [
      'Add it. Snow already falls over black.',
      'Wire your picture into Picture. For a 3D Scene wire the same Camera into Camera and the scene\'s Depth output into Depth, so flakes go behind things and stay put when the camera moves.',
      'Amount and Size set how heavy it is, Wind blows it sideways, Swirl lets the flakes dance. Shape "Square" gives hard pixel flakes for a retro look.',
    ],
    seeAlso: ['scene-3d', 'rain-on-depth', 'fog-3d'],
  },
  keywords: ['snow', 'snowing', 'snowflakes', 'flakes', 'winter', 'weather', 'blizzard', 'flurry', 'falling snow', 'christmas', 'cold', 'particles', '3d'],
  inputs: {
    picture: { type: 'image', label: 'Picture' },
    depth: { type: 'image', label: 'Depth', hint: 'The Depth output of a 3D Scene: flakes behind things are hidden.' },
    camera: { type: 'camera', label: 'Camera' },
  },
  outputs: { image: { type: 'image', label: 'Image' } },
  defaultPins: ['amount', 'size'],
  params: {
    amount: { type: 'number', default: 4000, min: 0, max: 200000, softMax: 30000, step: 100, integer: true, label: 'Amount', hint: 'Flakes in the box of air round the camera.' },
    size: { type: 'number', default: 0.025, min: 0.002, max: 1, softMax: 0.12, step: 0.001, label: 'Size', hint: 'Width of a flake in scene units. Near ones look bigger.' },
    fall: { type: 'number', default: 0.35, min: 0, max: 5, softMax: 2, step: 0.01, label: 'Fall speed', hint: 'Scene units a second.' },
    wind: { type: 'number', default: 0.1, min: -3, max: 3, softMax: 1, step: 0.01, label: 'Wind', hint: 'Sideways speed: below 0 blows left, above 0 right.' },
    swirl: { type: 'number', default: 0.4, min: 0, max: 2, step: 0.01, label: 'Swirl', hint: 'How much the flakes wander as they fall.' },
    shape: {
      type: 'enum',
      default: 'soft',
      label: 'Shape',
      options: [
        { value: 'soft', label: 'Soft' },
        { value: 'square', label: 'Square' },
      ],
      hint: 'Soft round flakes, or hard square pixels for a retro look.',
    },
    color: { type: 'color', default: [0.93, 0.96, 1, 1], label: 'Color', group: 'Look', advanced: true },
    opacity: { type: 'number', default: 0.85, min: 0, max: 1, step: 0.01, label: 'Opacity', group: 'Look', advanced: true },
    lit: { type: 'number', default: 0.6, min: 0, max: 1, step: 0.01, label: 'Catch light', group: 'Look', advanced: true, aka: ['night snow', 'lamp light'], hint: 'Flakes take the light of the picture behind them: faint in the dark, bright by a lamp or a bright sky.' },
    box: { type: 'number', default: 8, min: 0.5, max: 200, softMax: 40, step: 0.1, label: 'Box depth', group: 'Motion', advanced: true, hint: 'How far the snowing air reaches from the camera, in scene units. The same Amount in a bigger box is thinner snow.' },
    seed: { type: 'number', default: 1, min: 0, max: 9999, step: 1, integer: true, label: 'Seed', group: 'Motion', advanced: true, hint: 'Another number gives another arrangement of flakes.' },
  },
  summary: (p, wired) => (wired?.has('picture') && !wired.has('depth') ? 'Over the whole picture: wire a Depth to hide flakes behind things' : `${Math.round(p.amount as number)} flakes`),
  async render(ctx) {
    const { gpu } = ctx;
    const p = ctx.params;
    const pic = ctx.in.picture;
    const out = pic ?? ctx.canvas;
    const size = { width: out.width, height: out.height, unit: out.unit };
    const camera = ctx.in.camera ?? simpleCamera({ ortho: false, fovDeg: 30, frameSize: 0.6, x: 0.5, y: 0.5, width: size.width, height: size.height });
    const flakes = drawSnow(
      gpu, size, camera, ctx.in.depth ?? null,
      { count: p.amount, size: p.size, fall: p.fall, wind: p.wind, swirl: p.swirl, seed: p.seed, box: p.box, hard: p.shape === 'square', color: p.color as number[], opacity: p.opacity },
      ctx.time.seconds,
    );
    // the light behind the flakes: the picture made very small, then read smoothly
    const k = 48 / Math.max(size.width, size.height);
    const glow = pic && p.lit > 0
      ? gpu.pass({
          label: 'snow-light',
          size: { width: Math.max(4, Math.round(size.width * k)), height: Math.max(4, Math.round(size.height * k)), unit: 1 },
          format: 'rgba16float',
          textures: { pic },
          wgsl: /* wgsl */ `fn fx(uv: vec2f, px: vec2f) -> vec4f {
  var c = vec3f(0.0);
  for (var j = 0; j < 6; j++) {
    for (var i = 0; i < 6; i++) { c += max(textureSampleLevel(pic, smp, uv + (vec2f(f32(i), f32(j)) - 2.5) / (6.0 * u.size), 0.0).rgb, vec3f(0.0)); }
  }
  return vec4f(c / 36.0, 1.0);
}`,
        })
      : null;
    const image = gpu.pass({
      label: 'snow-over',
      size,
      textures: { flakes, ...(pic ? { pic } : {}), ...(glow ? { glow } : {}) },
      uniforms: { tint: (p.color as number[]).slice(0, 4), lit: p.lit },
      wgsl: /* wgsl */ `fn fx(uv: vec2f, px: vec2f) -> vec4f {
  let f = textureSampleLevel(flakes, smpNearest, uv, 0.0);
  let under = ${pic ? 'textureSampleLevel(pic, smpNearest, uv, 0.0)' : 'vec4f(0.0, 0.0, 0.0, 1.0)'};
  var light = vec3f(1.0);
  ${glow ? `let g = textureSampleLevel(glow, smp, uv, 0.0).rgb;
  let l = dot(g, vec3f(0.2126, 0.7152, 0.0722));
  light = mix(vec3f(1.0), min(vec3f(0.22) + 1.2 * mix(vec3f(l), g, 0.5), vec3f(1.15)), u.lit);` : ''}
  let a = f.a * u.tint.a;
  let col = f.rgb * u.tint.a * u.tint.rgb * light;
  return vec4f(col + under.rgb * (1.0 - a), a + under.a * (1.0 - a));
}`,
    });
    gpu.recycle(flakes);
    if (glow) gpu.recycle(glow);
    return { image };
  },
});
