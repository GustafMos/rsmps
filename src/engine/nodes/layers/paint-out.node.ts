/**
 * Paint Out: removes a masked thing from a video by borrowing, spot by spot, from other moments of the same video that show what is behind it
 * (lined up through the surface of a Planar Track, or in place when the camera stands still). Only what no moment shows is inpainted.
 */
import { defineNode } from '../../define';
import { borrowFrames, borrowOffsets, planeStep } from '../../lib/paint-out';
import { blurMask, growMask, resample, type Tex } from '../../lib/mask-util';
import { invert3, type M3 } from '../../lib/warp';
import { inpaintImage } from './inpaint.node';
import type { ImageValue, MaskValue, NodeGpu, PlaneValue } from '../../types';

/** Most frames a preview looks at. An export looks at all that are asked for. */
const PREVIEW_FRAMES = 4;
/** Longest side of the pictures the light is compared on. */
const LIGHT_SIDE = 512;
const IDENTITY: M3 = [1, 0, 0, 0, 1, 0, 0, 0, 1];

/** Where a pixel of now lies in the other frame, and how well that frame shows it (inside the picture and not masked there). */
const VISIBLE_WGSL = /* wgsl */ `
fn place(uv: vec2f) -> vec3f {
  let v = vec3f(uv, 1.0);
  let w = dot(u.hC, v);
  if (w <= 1e-6) { return vec3f(0.0, 0.0, 0.0); }
  return vec3f(vec2f(dot(u.hA, v), dot(u.hB, v)) / w, 1.0);
}
fn visibleAt(q: vec3f) -> f32 {
  if (q.z < 0.5) { return 0.0; }
  let d = min(min(q.x, 1.0 - q.x) * u.size0.x, min(q.y, 1.0 - q.y) * u.size0.y);
  let m = textureSampleLevel(omask, smp, q.xy, 0.0).r;
  return clamp(d + 0.5, 0.0, 1.0) * (1.0 - clamp(m * 2.0, 0.0, 1.0));
}
`;

const mapUniforms = (m: M3, size: { width: number; height: number }) => ({ hA: [m[0], m[1], m[2]], hB: [m[3], m[4], m[5]], hC: [m[6], m[7], m[8]], size0: [size.width, size.height] });

/** Halve a picture until it is one pixel: the mean of everything in it. */
function meanPixel(gpu: NodeGpu, src: ImageValue): ImageValue {
  let cur = src;
  while (cur.width > 1 || cur.height > 1) {
    const prev = cur;
    cur = gpu.pass({
      label: 'paint-out mean',
      size: { width: Math.ceil(prev.width / 2), height: Math.ceil(prev.height / 2), unit: 1 },
      textures: { src: prev },
      format: 'rgba16float',
      wgsl: /* wgsl */ `
fn fx(uv: vec2f, px: vec2f) -> vec4f {
  let last = vec2i(textureDimensions(src)) - 1;
  let p = vec2i(floor(px)) * 2;
  var s = vec4f(0.0);
  for (var j = 0; j < 2; j++) {
    for (var i = 0; i < 2; i++) { s += textureLoad(src, min(p + vec2i(i, j), last), 0); }
  }
  return s * 0.25;
}`,
    });
    gpu.recycle(prev);
  }
  return cur;
}

/** Colour sums (times coverage) of the ring around the mask, in this frame and in the aligned other one: what the gain is made of. */
function ringMeans(gpu: NodeGpu, now: ImageValue, other: ImageValue, omask: Tex, ring: Tex, m: M3): [ImageValue, ImageValue] {
  const k = Math.min(1, LIGHT_SIDE / Math.max(now.width, now.height));
  const size = { width: Math.max(1, Math.round(now.width * k)), height: Math.max(1, Math.round(now.height * k)), unit: 1 };
  const side = (which: 'now' | 'other') =>
    meanPixel(
      gpu,
      gpu.pass({
        label: `paint-out ring ${which}`,
        size,
        format: 'rgba16float',
        textures: { src: which === 'now' ? now : other, omask, ring },
        uniforms: mapUniforms(m, now),
        wgsl: /* wgsl */ `${VISIBLE_WGSL}
fn fx(uv: vec2f, px: vec2f) -> vec4f {
  let q = place(uv);
  let w = textureSampleLevel(ring, smp, uv, 0.0).r * visibleAt(q);
  return vec4f(textureSampleLevel(src, smp, ${which === 'now' ? 'uv' : 'q.xy'}, 0.0).rgb * w, w);
}`,
      }),
    );
  return [side('now'), side('other')];
}

export default defineNode({
  id: 'paint-out',
  title: 'Paint Out',
  category: 'composite',
  description:
    'Removes a masked thing from a video. What is behind it is borrowed from other moments of the same video that show it, so grain and detail stay; only what no moment shows is filled from the surroundings. For a moving camera, wire the Plane of a Planar Track.',
  keywords: ['remove object', 'clean plate', 'wire removal', 'rig removal', 'erase', 'cleanup', 'person removal', 'inpaint video', 'get rid of', 'delete from video'],
  guide: {
    does: 'Removes a masked thing from a video, using what other moments of it show there.',
    steps: [
      'Wire the video into Video, and into Area to remove a mask that moves with the thing (AI Mask, or a keyed shape).',
      'Camera moving? Wire the Plane of a Planar Track of what is behind it into Surface behind.',
      'Play it. A smudge means no frame within Reach shows that spot: raise Reach.',
    ],
    needs: [
      { input: 'image', hint: 'The video.' },
      { input: 'mask', hint: 'White over the thing to remove.' },
    ],
    seeAlso: ['inpaint', 'planar-track'],
  },
  inputs: {
    image: { type: 'image', required: true, label: 'Video' },
    mask: { type: 'mask', required: true, label: 'Area to remove' },
    plane: { type: 'plane', label: 'Surface behind', hint: 'For a moving camera: the Plane of a Planar Track of what is behind the thing.' },
  },
  outputs: {
    image: { type: 'image', label: 'Image' },
    missing: { type: 'mask', label: 'Missing', hint: 'White where no other moment showed what is behind.' },
  },
  params: {
    reach: { type: 'number', default: 1, min: 0.04, max: 10, softMax: 4, step: 0.04, unit: 's', label: 'Reach', hint: 'How far before and after each frame to look for what is behind, in seconds.' },
    samples: { type: 'number', default: 8, min: 2, max: 24, step: 1, integer: true, label: 'Frames to try', advanced: true, hint: 'How many other frames are looked at within the reach. The preview tries at most 4; the export tries all.' },
    rest: {
      type: 'enum',
      default: 'fill',
      options: [
        { value: 'fill', label: 'Inpaint' },
        { value: 'leave', label: 'Leave as is' },
        { value: 'clear', label: 'Transparent' },
      ],
      label: 'Not shown',
      hint: 'What to do where no frame shows what is behind, for example under a mask that never moves off that spot.',
    },
    grow: { type: 'number', default: 4, min: 0, max: 200, softMax: 50, step: 0.5, unit: 'px', label: 'Grow mask', advanced: true, hint: 'Expands the mask first, so halos and soft edges of the thing are not left or copied.' },
    feather: { type: 'number', default: 2, min: 0, max: 100, step: 0.5, unit: 'px', label: 'Seam feather', advanced: true },
    matchLight: { type: 'bool', default: true, label: 'Match light', advanced: true, hint: 'Brightens or darkens the borrowed patch to fit its surroundings.' },
  },
  summary: (p, wired) => {
    if (wired && !wired.has('image')) return 'Wire a video into Video';
    if (wired && !wired.has('mask')) return 'Wire the area to remove';
    return `${p.reach} s each way, ${p.samples} frames, ${wired?.has('plane') ? 'follows the surface' : 'camera still'}`;
  },
  async render(ctx) {
    const p = ctx.params;
    const gpu = ctx.gpu;
    const src = ctx.in.image;
    const fit = (m: Tex): Tex => (m.width === src.width && m.height === src.height ? m : resample(gpu, m, src.width, src.height));
    const mask = fit(ctx.in.mask);
    const grown = (m: Tex): Tex => (p.grow > 0.01 ? growMask(gpu, m, p.grow) : m);
    const hole = grown(mask);

    const blank = (label: string) => gpu.pass({ label, size: src, format: 'rgba16float', wgsl: 'fn fx(uv: vec2f, px: vec2f) -> vec4f { return vec4f(0.0); }' });
    let acc = blank('paint-out empty');
    let have = blank('paint-out empty');

    const moving = ctx.inputVaries('image');
    const planeWired = ctx.inputSignature('plane') !== '';
    const planeNow = ctx.in.plane as PlaneValue | null;
    const inverse = planeNow && planeNow.confidence > 0 ? invert3(planeNow.h) : null;
    let frames: number[] = [];
    if (!moving) ctx.note('Still picture: nothing to borrow from, so it is filled from the surroundings');
    else if (planeWired && !inverse) ctx.note(planeNow ? 'Surface lost on this frame: filled from the surroundings' : 'No surface on this frame: press Track on Planar Track');
    else {
      const t = ctx.time;
      const count = ctx.quality === 'preview' ? Math.min(PREVIEW_FRAMES, p.samples) : p.samples;
      const total = t.loop ? t.loopFrames : Math.max(1, Math.round(t.duration * t.fps));
      frames = borrowFrames(t.frame, borrowOffsets(Math.max(1, Math.round(p.reach * t.fps)), count), total, t.loop);
    }

    let ring: Tex | null = null;
    if (frames.length && p.matchLight) {
      const wide = growMask(gpu, hole, Math.max(2, 8 * src.unit));
      ring = gpu.passMask({
        label: 'paint-out ring',
        size: src,
        textures: { wide, hole },
        wgsl: 'fn fx(uv: vec2f, px: vec2f) -> vec4f { return vec4f(vec3f(clamp(textureSampleLevel(wide, smpNearest, uv, 0.0).r - textureSampleLevel(hole, smpNearest, uv, 0.0).r, 0.0, 1.0)), 1.0); }',
      });
      gpu.recycle(wide);
    }

    for (const frame of frames) {
      const at = { seconds: frame / ctx.time.fps };
      let m = IDENTITY;
      if (planeWired) {
        const there = ctx.inputVaries('plane') ? ((await ctx.pull('plane', at)) as PlaneValue | null) : planeNow;
        const step = there && there.confidence > 0 ? planeStep(planeNow!, inverse!, there) : null;
        if (!step) continue;
        m = step;
      }
      const other = (await ctx.pull('image', at)) as ImageValue | null;
      if (!other || other.width !== src.width || other.height !== src.height) continue;
      let omask: Tex = hole;
      if (ctx.inputVaries('mask')) {
        const raw = (await ctx.pull('mask', at)) as MaskValue | null;
        if (!raw) continue;
        const sized = fit(raw);
        omask = grown(sized);
        if (sized !== raw && sized !== omask) gpu.recycle(sized);
      }
      const means = ring ? ringMeans(gpu, src, other, omask, ring, m) : null;
      // front to back: the nearest moment that shows a spot wins, one frame's pixels per spot (grain and sharpness stay)
      const add = (which: 'colour' | 'coverage') =>
        gpu.pass({
          label: `paint-out ${which}`,
          size: src,
          format: 'rgba16float',
          textures: { acc, have, other, omask, meanNow: means?.[0] ?? null, meanThere: means?.[1] ?? null },
          uniforms: mapUniforms(m, src),
          wgsl: /* wgsl */ `${VISIBLE_WGSL}
fn fx(uv: vec2f, px: vec2f) -> vec4f {
  let q = place(uv);
  let had = textureSampleLevel(have, smpNearest, uv, 0.0).r;
  let take = visibleAt(q) * (1.0 - had);
  ${
    which === 'coverage'
      ? 'return vec4f(vec3f(had + take), 1.0);'
      : `var c = textureSampleLevel(other, smp, q.xy, 0.0);
  ${
    means
      ? `let a = textureLoad(meanNow, vec2i(0), 0);
  let b = textureLoad(meanThere, vec2i(0), 0);
  if (a.a > 1e-6) {
    let gain = clamp((a.rgb + a.a * 0.004) / (b.rgb + b.a * 0.004), vec3f(0.5), vec3f(2.0));
    c = vec4f(min(c.rgb * gain, vec3f(c.a)), c.a);
  }`
      : ''
  }
  return textureSampleLevel(acc, smpNearest, uv, 0.0) + c * take;`
  }
}`,
        });
      const nextAcc = add('colour');
      const nextHave = add('coverage');
      for (const t of [acc, have, ...(means ?? []), ...(omask !== hole ? [omask] : [])]) gpu.recycle(t);
      acc = nextAcc;
      have = nextHave;
    }

    // the seam: feathered outwards, and never less than the mask itself
    const soft = p.feather > 0.05 ? blurMask(gpu, hole, p.feather) : hole;
    const cover = gpu.passMask({
      label: 'paint-out cover',
      size: src,
      textures: { soft, core: mask },
      wgsl: 'fn fx(uv: vec2f, px: vec2f) -> vec4f { return vec4f(vec3f(max(textureSampleLevel(soft, smpNearest, uv, 0.0).r, textureSampleLevel(core, smpNearest, uv, 0.0).r)), 1.0); }',
    });
    const missing = gpu.passMask({
      label: 'paint-out missing',
      size: src,
      textures: { hole, have },
      wgsl: /* wgsl */ `
fn fx(uv: vec2f, px: vec2f) -> vec4f {
  let m = textureSampleLevel(hole, smpNearest, uv, 0.0).r * (1.0 - textureSampleLevel(have, smpNearest, uv, 0.0).r);
  return vec4f(vec3f(select(m, 0.0, m < 0.002)), 1.0);
}`,
    });
    if (!ctx.wants('image')) return { image: null, missing };

    let image = gpu.pass({
      label: 'paint-out borrow',
      size: src,
      textures: { src, acc, have, cover, missing },
      uniforms: { clearRest: p.rest === 'clear' },
      wgsl: /* wgsl */ `
fn fx(uv: vec2f, px: vec2f) -> vec4f {
  var c = textureSampleLevel(src, smpNearest, uv, 0.0);
  let cov = textureSampleLevel(cover, smpNearest, uv, 0.0).r;
  let h = textureSampleLevel(have, smpNearest, uv, 0.0).r;
  if (cov > 0.002 && h > 0.002) { c = mix(c, textureSampleLevel(acc, smpNearest, uv, 0.0) / h, cov); }
  if (u.clearRest > 0.5) { c *= 1.0 - textureSampleLevel(missing, smpNearest, uv, 0.0).r; }
  return c;
}`,
    });
    if (p.rest === 'fill') {
      const borrowed = image;
      const filled = inpaintImage(gpu, borrowed, missing, { grow: 0, feather: p.feather, smoothness: 0.5, texture: 0.7 });
      // outside the mask the source comes through bit for bit
      image = gpu.pass({
        label: 'paint-out keep',
        size: src,
        textures: { src, filled, cover, missing },
        wgsl: /* wgsl */ `
fn fx(uv: vec2f, px: vec2f) -> vec4f {
  let touched = max(textureSampleLevel(cover, smpNearest, uv, 0.0).r, textureSampleLevel(missing, smpNearest, uv, 0.0).r);
  if (touched <= 0.002) { return textureSampleLevel(src, smpNearest, uv, 0.0); }
  return textureSampleLevel(filled, smpNearest, uv, 0.0);
}`,
      });
    }
    return { image, missing };
  },
});
