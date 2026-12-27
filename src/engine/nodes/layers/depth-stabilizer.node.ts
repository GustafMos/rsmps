import { defineNode } from '../../define';
import { stableRun } from '../../lib/depth-stable';
import type { ImageValue } from '../../types';

/** Depth Stabilizer: a live depth picture with holes filled and flicker calmed, plus how it moves and which way it faces (lib/depth-stable.ts). */

/** Longest side it works at. */
const LONG = 960;
const WIRE = 'Wire a depth picture into Depth';

export default defineNode({
  id: 'depth-stabilizer',
  title: 'Depth Stabilizer',
  category: 'composite',
  description:
    'Calms a flickering depth picture from Live Depth, AI Depth or a depth camera, fills the black holes a depth camera leaves, and also gives how everything moves and which way each surface faces. White is near. Everything runs on your own device.',
  keywords: ['depth camera', 'steady', 'stabilize', 'flicker', 'smooth depth', 'holes', 'fill holes', 'motion', 'normals', 'denoise', 'depth map', 'optical flow'],
  guide: {
    does: 'Makes a shaky depth picture calm and whole, and tells you how things move in it.',
    steps: [
      'Wire a depth picture into Depth, or press Steady this depth on Live Depth or AI Depth.',
      'Raise Steady if it still shimmers. Fill holes closes the black spots of a depth camera.',
      'Wire Motion into an effect that takes a flow picture, or Normals into Facing Mask.',
    ],
    needs: [{ input: 'depth', hint: WIRE }],
    seeAlso: ['depth-live', 'depth-ai', 'facing-mask'],
  },
  inputs: { depth: { type: 'image', required: true, label: 'Depth' } },
  outputs: { depth: { type: 'image', label: 'Depth' }, motion: { type: 'image', label: 'Motion' }, normals: { type: 'image', label: 'Normals' } },
  optionalOutputs: ['motion', 'normals'],
  params: {
    steady: { type: 'number', default: 0.7, min: 0, max: 0.95, step: 0.01, label: 'Steady', hint: 'Calms flicker where nothing moves. Higher is calmer. Moving outlines stay sharp.' },
    fillHoles: { type: 'bool', default: true, label: 'Fill holes', hint: 'Closes black spots inside things, where a depth camera saw nothing.' },
    smooth: { type: 'number', default: 0.3, min: 0, max: 1, step: 0.01, label: 'Smooth', hint: 'Calms speckle between neighboring points. 0 is off.' },
    nearIs: {
      type: 'enum',
      default: 'white',
      label: 'Near is',
      hint: 'Some depth cameras show near things as black. The output is always white for near.',
      options: [
        { value: 'white', label: 'White' },
        { value: 'black', label: 'Black' },
      ],
    },
  },
  summary: (p, wired) => (wired && !wired.has('depth') ? WIRE : `Steady ${p.steady.toFixed(2)}${p.fillHoles ? ' · holes filled' : ''}`),
  render(ctx) {
    const { gpu, time: t } = ctx;
    const p = ctx.params;
    const src = ctx.in.depth as ImageValue | null;
    if (!src) {
      ctx.note(WIRE);
      return { depth: null, motion: null, normals: null };
    }
    const k = Math.min(1, LONG / Math.max(src.width, src.height));
    const grid = { width: Math.max(16, Math.round(src.width * k)), height: Math.max(16, Math.round(src.height * k)) };
    const unit = src.unit * (grid.width / src.width);
    const live = ctx.inputIsLive('depth');
    const still = !live && !ctx.inputVaries('depth');
    const dt = 1 / t.fps;
    const out = stableRun(gpu, ctx.path).advance({
      depth: src,
      grid,
      aspect: src.width / src.height,
      near: 1,
      far: 0,
      steady: p.steady,
      smooth: p.smooth,
      fillHoles: p.fillHoles,
      nearBlack: p.nearIs === 'black',
      frame: t.frame,
      dt,
      // the history goes over the loop's seam only while playing or live: a scrub or an export is the same every time
      loopFrames: t.loop && ctx.quality !== 'final' && (ctx.playing || live) ? Math.max(1, Math.round(t.loopSeconds * t.fps)) : 0,
      pass: ctx.quality,
      live,
      still,
      // a still picture can change without the wiring changing (a model that just finished): name what arrived
      sig: (still && ctx.inputKey?.('depth')) || ctx.inputSignature('depth', { ignoreLiveTick: true }),
      normals: ctx.wants('normals'),
    });
    // a moving depth picture is steadied with the pictures before it
    if (!still) ctx.buildsOnPast?.();
    const make = (label: string, texture: GPUTexture, wgsl: string, uniforms?: Record<string, number>, more?: Record<string, ImageValue>) =>
      gpu.pass({ label, size: { width: texture.width, height: texture.height, unit: unit * (texture.width / grid.width) }, format: 'rgba16float', textures: { src: { texture }, ...more }, uniforms, wgsl });
    const depth = make('depth-stabilizer-grey', out.depth, 'fn fx(uv: vec2f, px: vec2f) -> vec4f { let d = textureLoad(src, vec2i(px), 0).r; return vec4f(d, d, d, 1.0); }');
    if (src.quickGuess) depth.quickGuess = true;
    // Optical Flow's encoding: fractions of the picture per frame, right and down
    const motion = ctx.wants('motion')
      ? make(
          'depth-stabilizer-motion',
          out.motion,
          `fn fx(uv: vec2f, px: vec2f) -> vec4f {
  let m = textureLoad(src, vec2i(px), 0);
  return vec4f(m.x * u.dt / u.aspect, m.y * u.dt, textureSampleLevel(depthMap, smp, uv, 0.0).r, 1.0);
}`,
          { dt, aspect: src.width / src.height },
          { depthMap: depth },
        )
      : null;
    const normals = out.normals && ctx.wants('normals') ? make('depth-stabilizer-normals', out.normals, 'fn fx(uv: vec2f, px: vec2f) -> vec4f { return textureLoad(src, vec2i(px), 0); }') : null;
    return { depth, motion, normals };
  },
});
