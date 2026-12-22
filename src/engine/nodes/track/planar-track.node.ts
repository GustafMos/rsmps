/**
 * Planar Track: follows a flat surface (a screen, a wall, a sign) through a clip and gives its position in every frame as a `plane`.
 *
 * PROCESS MODE (docs/ENGINE.md), like Stabilize:
 *   1. TRACK (the process job, once, saved with the project): every frame is read as a small grey picture and the surface inside the
 *      four corners of the reference frame is followed forward and back (lib/planar-track.ts). Nothing leaves the device.
 *   2. RENDER: the stored 3x3 of the frame becomes the plane on the wire, and the preview picture draws the outline.
 * Until it is tracked the plane exists only on the frame the corners were placed on (there it is known exactly).
 */
import { defineNode } from '../../define';
import { planarSide, PLANE_LOST, PLANE_UNCERTAIN, type GreyLike } from '../../lib/planar-track';
import { openPlanarSession } from '../../lib/planar-track-session';
import { DEFAULT_PLANE_QUAD, planeCornersAt, planeFacts, planeFrame, planeMatrix, planeQuad } from '../../lib/planar-plane';
import type { ImageValue, MaskValue, PlaneValue, ProcessCtx } from '../../types';
import type { Pt } from '../../lib/warp';

const IDENTITY_H: PlaneValue['h'] = [1, 0, 0, 0, 1, 0, 0, 0, 1];

/** One frame of an input as a picture, or an error in plain words. */
async function readPicture(job: ProcessCtx, input: string, at: { frame: number; proxy: number; quality: 'final' }) {
  const pulled = await job.pull(input, at);
  try {
    const v = pulled.value;
    if (!(v && typeof v === 'object' && 'texture' in v)) throw new Error([...pulled.errors.values()][0] ?? 'The picture before the Planar Track node is empty. Connect a video first.');
    const img = v as ImageValue | MaskValue;
    // premultiplied = over black, what a video holds
    return { rgba: await job.gpu.read(img, false), w: img.width, h: img.height };
  } finally {
    pulled.release();
  }
}

/** The tracking job: read every frame small, follow the surface from the reference frame, store where it is. */
async function track(job: ProcessCtx): Promise<{ meta: Record<string, unknown> }> {
  const total = Math.max(1, job.frames);
  const side = planarSide(total);
  const proxy = Math.min(1, Math.max(0.02, (side * 2) / Math.max(job.canvas.width, job.canvas.height, 1)));
  const p = job.params as unknown as { corners: unknown; refFrame: number };
  const quad = planeQuad(p.corners);
  const ref = Math.min(total - 1, Math.max(0, Math.round(p.refFrame)));
  // The matching runs in a worker (in this thread where there is none), so the page keeps drawing.
  const session = await openPlanarSession(side);
  try {
    let masked = true;
    for (let f = 0; f < total; f++) {
      await job.yield();
      const at = { frame: f, proxy, quality: 'final' as const };
      const src = await readPicture(job, 'image', at);
      let ignore: GreyLike | null = null;
      if (masked) {
        const pulled = await job.pull('ignore', at);
        try {
          const v = pulled.value;
          if (v && typeof v === 'object' && 'texture' in v) {
            const m = v as MaskValue;
            const rgba = await job.gpu.read(m, false);
            ignore = { w: m.width, h: m.height, d: Uint8Array.from({ length: m.width * m.height }, (_, i) => rgba[i * 4]) };
          } else masked = false;
        } finally {
          pulled.release();
        }
      }
      await session.push(src.rgba, src.w, src.h, ignore);
      job.progress((0.5 * (f + 1)) / total, `Reading frame ${f + 1} of ${total}`, { frame: f + 1, frames: total });
    }
    const result = await session.track({ ref, quad, signal: job.signal, onProgress: (d) => job.progress(0.5 + 0.5 * d, 'Following the surface') });
    if (result.reason) throw new Error(result.reason);
    job.store.array('h', result.h);
    job.store.array('score', result.score);
    job.store.array('state', result.state);
    let uncertain = 0;
    let lost = 0;
    for (const s of result.state) {
      if (s === PLANE_UNCERTAIN) uncertain++;
      else if (s === PLANE_LOST) lost++;
    }
    return { meta: { frames: total, fps: job.fps, refFrame: ref, corners: quad, uncertain, lost, item: job.item.dependent ? job.item.index : null } };
  } finally {
    session.close();
  }
}

export default defineNode({
  id: 'planar-track',
  title: 'Planar Track',
  category: 'track',
  description:
    'Follows a flat surface (a screen, a wall, a sign, a book cover) through a clip. Put the four corners on the surface, press Track once (no AI, nothing leaves your device), and Match Move can pin a picture or a mask onto it.',
  keywords: ['planar tracking', 'screen replacement', 'corner pin track', 'surface', 'match move', 'track a wall', 'replace a screen', 'sign', 'perspective', 'homography', 'video'],
  guide: {
    does: 'Follows a flat surface through a clip, so that a picture or a mask can stick to it.',
    steps: [
      'Wire the video into Image.',
      'Drag the four corners on the picture onto a flat surface, on a frame where it shows well.',
      'Press Track once in its settings: every frame is followed and saved.',
      'Press Put a picture on it.',
    ],
    needs: [{ input: 'image', hint: 'The video with the surface.' }],
    seeAlso: ['match-move', 'corner-pin', 'stabilize'],
  },
  inputs: {
    image: { type: 'image', required: true, lazy: true, label: 'Image' },
    ignore: { type: 'mask', lazy: true, label: 'Ignore', hint: 'Optional: what passes in front of the surface (a person, a hand). It is left out while tracking.' },
  },
  outputs: {
    plane: { type: 'plane', label: 'Plane', hint: 'Where the surface is in every frame: wire it into Match Move.' },
    image: { type: 'image', label: 'Image', hint: 'The video with the outline of the surface, to check the track.' },
  },
  optionalOutputs: ['image'],
  previewOutput: 'image',
  params: {
    corners: {
      type: 'json',
      default: DEFAULT_PLANE_QUAD.map((c) => [...c]),
      label: 'Corners',
      hint: 'Four [x, y] points from 0 to 1 of the frame: top-left, top-right, bottom-right, bottom-left. Drag the handles on the picture instead of typing.',
    },
    refFrame: {
      type: 'number',
      perFrame: 'count',
      default: 0,
      min: 0,
      max: 1000000,
      step: 1,
      integer: true,
      label: 'Corners frame',
      advanced: true,
      hint: 'The frame the corners were placed on, counted from 0. Dragging a corner sets it.',
    },
    showOutline: { type: 'bool', default: true, label: 'Show outline', hint: 'Draws the surface on the Image output, to check the track.' },
  },
  process: {
    title: 'Track',
    description: 'Follow the surface through the whole clip once and store it.',
    standIn: 'last',
    // A silently untracked export is not what anyone wants.
    required: 'always',
    auto: false,
    gpu: true,
    signature: (p, sigs) => `planar1|${sigs.image ?? ''}|${sigs.ignore ?? ''}|${JSON.stringify(planeQuad(p.corners))}|${Math.round(p.refFrame)}`,
    estimate: (_p, project) => ({ frames: Math.max(1, Math.round(project.duration * project.fps)), note: 'every frame is read once at a small size; no model, no network' }),
    run: (job) => track(job as unknown as ProcessCtx),
  },
  summary: (p, wired) => (wired && !wired.has('image') ? 'Wire a video into Image' : `corners set on frame ${Math.round(p.refFrame) + 1}`),
  async render(ctx) {
    const p = ctx.params;
    const ps = ctx.process!;
    const result = ps.servable ? ps.result : null;
    const itemOk = !result || result.meta.item === null || result.meta.item === undefined || result.meta.item === ctx.item.index;
    const h = result && itemOk ? await ps.array('h') : null;
    const frame = ctx.time.frame;

    let plane: PlaneValue | null = null;
    let outline: readonly Pt[] = planeQuad(p.corners);
    let lost = false;
    if (result && h instanceof Float32Array && h.length >= 9) {
      const n = h.length / 9;
      const f = planeFrame(frame, n, ctx.time.loop);
      const score = await ps.array('score');
      const state = await ps.array('state');
      const refCorners = planeQuad(result.meta.corners);
      const corners = planeCornersAt(h, f, refCorners);
      lost = state?.[f] === PLANE_LOST;
      outline = corners;
      plane = { kind: 'plane', h: planeMatrix(h, f), refCorners, corners, confidence: lost ? 0 : (score?.[f] ?? 1), refFrame: Number(result.meta.refFrame) || 0, key: `${result.signature}|${result.createdAt}|${f}` };
      ctx.note(`${planeFacts(result.meta)}${ps.state === 'stale' ? ' · out of date: Track again' : ''}`);
    } else {
      if (frame === Math.round(p.refFrame)) {
        const c = planeQuad(p.corners);
        plane = { kind: 'plane', h: IDENTITY_H, refCorners: c, corners: c, confidence: 1, refFrame: frame, key: `ref|${frame}|${JSON.stringify(c)}` };
      }
      ctx.note('Not tracked yet: press Track');
    }

    if (!ctx.wants('image')) return { plane, image: null };
    const src = await ctx.pull('image');
    if (!src || !p.showOutline) return { plane, image: src };
    const [a, b, c, d] = outline;
    const image = ctx.gpu.pass({
      label: 'planar outline',
      size: src,
      textures: { src },
      uniforms: { q01: [a[0], a[1], b[0], b[1]], q23: [c[0], c[1], d[0], d[1]], lost },
      wgsl: /* wgsl */ `
fn segDist(p: vec2f, a: vec2f, b: vec2f) -> f32 {
  let e = b - a;
  let t = clamp(dot(p - a, e) / max(dot(e, e), 1e-6), 0.0, 1.0);
  return length(p - a - e * t);
}
fn fx(uv: vec2f, px: vec2f) -> vec4f {
  let base = textureSampleLevel(src, smp, uv, 0.0);
  let q = array<vec2f, 4>(u.q01.xy * u.size, u.q01.zw * u.size, u.q23.xy * u.size, u.q23.zw * u.size);
  var d = 1e9;
  for (var i = 0; i < 4; i++) { d = min(d, segDist(px, q[i], q[(i + 1) % 4])); }
  let k = max(1.0, u.size.y / 540.0);
  let under = clamp(3.0 * k - d, 0.0, 1.0) * 0.7;
  let line = clamp(1.5 * k - d, 0.0, 1.0);
  let col = select(vec3f(1.0), vec3f(1.0, 0.55, 0.15), u.lost > 0.5);
  var c = base * (1.0 - under) + vec4f(0.0, 0.0, 0.0, under);
  return c * (1.0 - line) + vec4f(col, 1.0) * line;
}`,
    });
    return { plane, image };
  },
});
