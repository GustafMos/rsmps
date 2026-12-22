/**
 * Match Move: makes a picture or a mask follow a surface that Planar Track found. Pure function of the plane on the wire: all of it is
 * Corner Pin's pass (lib/pin-pass.ts) with the corners (or the whole picture) of this frame.
 */
import { defineNode } from '../../define';
import { pinPass } from '../../lib/pin-pass';
import { applyH, homography, invert3, UNIT_QUAD, type M3, type Pt } from '../../lib/warp';
import type { ImageValue, MaskValue, PlaneValue } from '../../types';

const SAMPLES = 8;
type Layout = 'fill' | 'drawn' | 'flatten';

/** The pass of one position of the surface (its corners now; `ref` the corners on the reference frame). Null when they cannot make one. */
export function matchPass(layout: Layout, corners: readonly Pt[], ref: readonly Pt[]): { matrix: M3; corners: Pt[]; mode: 0 | 1; front: boolean } | null {
  if (layout === 'fill') {
    const h = homography(UNIT_QUAD, corners as Pt[]);
    const m = h && invert3(h);
    return m ? { matrix: m, corners: corners as Pt[], mode: 0, front: false } : null;
  }
  if (layout === 'flatten') {
    const m = homography(UNIT_QUAD, corners as Pt[]);
    return m ? { matrix: m, corners: corners as Pt[], mode: 1, front: false } : null;
  }
  // As drawn: every point of this frame looks back to where it was on the reference frame
  const h = homography(ref as Pt[], corners as Pt[]);
  let m = h && invert3(h);
  if (!m) return null;
  const cx = (corners[0][0] + corners[1][0] + corners[2][0] + corners[3][0]) / 4;
  const cy = (corners[0][1] + corners[1][1] + corners[2][1] + corners[3][1]) / 4;
  if (m[6] * cx + m[7] * cy + m[8] < 0) m = m.map((v) => -v) as M3;
  return { matrix: m, corners: UNIT_QUAD.map((p) => applyH(h!, p)), mode: 1, front: true };
}

const mix = (a: readonly Pt[], b: readonly Pt[], t: number): Pt[] => a.map((p, i) => [p[0] + (b[i][0] - p[0]) * t, p[1] + (b[i][1] - p[1]) * t]);

export default defineNode({
  id: 'match-move',
  limitable: false, // no Only affect: see ONLY_AFFECT_OPTED_OUT in only-affect.test.ts
  title: 'Match Move',
  category: 'transform',
  description: 'Sticks a picture or a mask to a surface that Planar Track followed: replace a screen, put a sign on a wall, make a mask move with a surface, or flatten the surface into a straight-on picture.',
  keywords: ['match move', 'screen replacement', 'replace a screen', 'pin to track', 'stick', 'follow', 'tracked roto', 'corner pin', 'perspective', 'planar'],
  guide: {
    does: 'Makes a picture or a mask follow a surface in a video.',
    steps: [
      'Add Planar Track after the video and press Track.',
      'Wire its Plane into Plane, and a picture or a mask into Picture or Mask.',
      'Merge the result over the video.',
    ],
    needs: [{ input: 'plane', hint: 'From Planar Track.' }],
    seeAlso: ['planar-track', 'corner-pin', 'merge'],
  },
  inputs: {
    image: { type: 'image', label: 'Picture' },
    mask: { type: 'mask', label: 'Mask' },
    plane: { type: 'plane', label: 'Plane', hint: 'From Planar Track.' },
    reference: { type: 'image', label: 'Size from', hint: 'Optional: the video, for its frame size.' },
  },
  outputs: { image: { type: 'image', label: 'Image' }, mask: { type: 'mask', label: 'Mask' } },
  params: {
    mode: {
      type: 'enum',
      default: 'fill',
      options: [
        { value: 'fill', label: 'Fill the surface' },
        { value: 'drawn', label: 'As drawn' },
        { value: 'flatten', label: 'Flatten' },
      ],
      label: 'Mode',
      hint: 'Fill the surface pins the whole picture into the tracked quad. As drawn keeps the picture where you laid it out on the reference frame and moves it with the surface (a mask always does this). Flatten takes the picture as the video and shows what is inside the quad seen face-on.',
    },
    soften: { type: 'number', default: 1, min: 0, max: 200, softMax: 50, step: 0.5, unit: 'px', label: 'Soften', advanced: true, hint: 'Soft edge of the pinned picture. 1 is a clean, smooth edge; 0 is a hard stair-stepped edge.' },
    motionBlur: { type: 'bool', default: false, label: 'Motion blur', advanced: true, hint: 'Blurs along the movement of the surface, like a camera shutter.' },
    shutter: { type: 'number', default: 0.5, min: 0, max: 1, step: 0.05, label: 'Shutter', advanced: true, visibleIf: (p) => p.motionBlur === true, hint: 'Part of the time to the next frame that the shutter is open.' },
  },
  summary: (p, wired) => {
    if (wired && !wired.has('plane')) return 'Wire a Planar Track into Plane';
    if (wired && !wired.has('image') && !wired.has('mask')) return 'Wire a picture or a mask';
    const mode = p.mode === 'drawn' ? 'As drawn' : p.mode === 'flatten' ? 'Flatten' : 'Fill the surface';
    return `${mode}${p.motionBlur ? ' · motion blur' : ''}`;
  },
  async render(ctx) {
    const p = ctx.params;
    const image = ctx.in.image;
    const mask = ctx.in.mask;
    const plane = ctx.in.plane as PlaneValue | null;
    if (!plane) {
      ctx.note('No plane on this frame: press Track on Planar Track');
      return { image, mask };
    }
    if (plane.confidence <= 0) ctx.note('Lost on this frame: the last good shape is held');
    const layout = p.mode as Layout;

    // the positions of the surface while the shutter is open
    const positions: Pt[][] = [plane.corners as Pt[]];
    if (p.motionBlur && p.shutter > 0) {
      const t = ctx.time;
      const last = t.frame + 1 >= Math.max(1, Math.round(t.duration * t.fps));
      const other = (await ctx.pull('plane', { seconds: (t.frame + (last ? -1 : 1)) / t.fps })) as PlaneValue | null;
      if (other) {
        // on the last frame the movement into it is carried on
        const next = last ? mix(plane.corners as Pt[], other.corners as Pt[], -1) : (other.corners as Pt[]);
        positions.length = 0;
        for (let k = 0; k < SAMPLES; k++) positions.push(mix(plane.corners as Pt[], next, (p.shutter * k) / SAMPLES));
      }
    }

    const draw = <T extends ImageValue | MaskValue>(src: T, how: Layout, asMask: boolean): T => {
      const size = ctx.in.reference ?? (how === 'fill' ? ctx.canvas : src);
      const run = (o: Parameters<typeof ctx.gpu.pass>[0]) => (asMask ? ctx.gpu.passMask(o) : ctx.gpu.pass(o)) as T;
      const samples: T[] = [];
      for (const corners of positions) {
        const spec = matchPass(how, corners, plane.refCorners as Pt[]);
        if (spec) samples.push(run(pinPass(src, { label: 'match-move', size, soften: p.soften, ...spec })));
      }
      if (!samples.length) return src;
      if (samples.length === 1) return samples[0];
      const names = samples.map((_, i) => `s${i}`);
      const out = run({
        label: 'match-move blur',
        size: samples[0],
        textures: Object.fromEntries(names.map((n, i) => [n, samples[i]])),
        wgsl: /* wgsl */ `
fn fx(uv: vec2f, px: vec2f) -> vec4f {
  return (${names.map((n) => `textureSampleLevel(${n}, smp, uv, 0.0)`).join(' + ')}) / ${names.length}.0;
}`,
      });
      for (const s of samples) ctx.gpu.recycle(s);
      return out;
    };
    return {
      image: image && ctx.wants('image') ? draw(image, layout, false) : null,
      // a mask is a drawing on the reference frame: it always moves as drawn
      mask: mask && ctx.wants('mask') ? draw(mask, 'drawn', true) : null,
    };
  },
});
