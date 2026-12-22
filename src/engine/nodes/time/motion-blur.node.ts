import { defineNode } from '../../define';
import { FLOW_DEFAULTS, flowBetween, pullFrameAbs } from '../../lib/optical-flow';
import { blendImages, mod } from '../../lib/util-time';
import type { ImageValue, NodeGpu } from '../../types';
import { liveDelayParam } from '../../lib/live-delay';
import { sameShot } from '../../lib/shot-cuts';

/**
 * Largest difference (0..1) of `a` against `b` and against `c`, looked for on a 16x16 grid of 4x4 taps. Cheap: one tiny pass and ONE 1 KB read
 * for both (red = a vs b, green = a vs c). A missing picture counts as identical to `a`.
 */
function biggestDifferences(gpu: NodeGpu, a: ImageValue, b: ImageValue | null, c: ImageValue | null): Promise<[number, number]> {
  const diff = gpu.pass({
    label: 'motion-blur-probe',
    size: { width: 16, height: 16, unit: 1 },
    textures: { a, b: b ?? a, c: c ?? a },
    wgsl: /* wgsl */ `
fn fx(uv: vec2f, px: vec2f) -> vec4f {
  var m = 0.0;
  var n = 0.0;
  for (var j = 0; j < 4; j++) {
    for (var i = 0; i < 4; i++) {
      let q = (floor(px) + (vec2f(f32(i), f32(j)) + 0.5) / 4.0) / 16.0;
      let va = textureSampleLevel(a, smpNearest, q, 0.0);
      let d = abs(va - textureSampleLevel(b, smpNearest, q, 0.0));
      let e = abs(va - textureSampleLevel(c, smpNearest, q, 0.0));
      m = max(m, max(max(d.r, d.g), max(d.b, d.a)));
      n = max(n, max(max(e.r, e.g), max(e.b, e.a)));
    }
  }
  return vec4f(m, n, 0.0, 1.0);
}`,
  });
  // The copy is queued by `gpu.read` right here, before the first await, so the caller may let the frame end and use the answer later.
  const pending = gpu.read(diff, false);
  return pending.then((bytes) => {
    gpu.recycle(diff);
    let w1 = 0;
    let w2 = 0;
    for (let i = 0; i < bytes.length; i += 4) {
      w1 = Math.max(w1, bytes[i]);
      w2 = Math.max(w2, bytes[i + 1]);
    }
    return [w1 / 255, w2 / 255];
  });
}


/**
 * What "Automatic" decided, per node and picture. In preview the decision is kept for the next few frames instead of probing (and waiting for
 * the card) on every frame: footage stays footage and project animation stays animation from one frame to the next. Export ('final') always probes.
 */
const decided = new Map<string, { method: 'exact' | 'vectors'; frame: number }>();
const REPROBE_FRAMES = 12;

/**
 * True motion blur, like a camera shutter: only what moves is blurred, along its own path.
 *
 * Two ways to know the path:
 *  - 'exact': re-render what is wired in at several moments inside the open shutter and average them. Exact for anything animated
 *    inside the project (keyframes, LFOs, 3D, Transform). Needs the engine to honour `pull(..., { fractional: true })` (times between
 *    whole frames); an engine that rounds to whole frames hands back the same picture for every moment, and 'auto' then notices.
 *  - 'vectors': measure the motion between this frame and the previous one (optical flow) and smear each pixel along its own
 *    vector. Works on footage, where a moment between two frames just returns the nearest video frame.
 *  - 'auto': probe the wired input a little before and after now (fractional) and compare both with this frame on a 16x16 grid.
 *    Both differ: animation inside the project, use 'exact'. Otherwise (footage or anything quantised to frames): use 'vectors'. Object identity or `inputSignature` cannot tell these apart
 *    (the cache hands out a fresh value per time, and the signature never looks at pixels), so the probe compares pixels. If nothing
 *    moves at this very moment both pictures match and 'vectors' runs, which also finds no motion: the result is the same.
 */
export default defineNode({
  id: 'motion-blur',
  title: 'Motion Blur',
  category: 'time',
  description:
    'Real camera-style motion blur: things that move get blurred along their own path while still things stay sharp. Choose "Samples" for animation made in this project or "Motion vectors" for video footage; Automatic picks for you. Frame Blend only ghosts neighbouring frames together, Motion Smear is a glitch (datamosh) effect, and Directional Blur smears everything at one fixed angle. Needs moving footage or animation: a still picture comes back unchanged.',
  keywords: ['motion blur', 'shutter', 'shutter angle', 'speed', 'camera blur', '180 degree', 'temporal'],
  guide: {
    does: 'Blurs whatever moves, along the way it moves, like a real camera. Things that stand still stay sharp.',
    steps: [
      'Wire your moving picture (animation or video) into Moving picture.',
      'Leave How on Automatic, or choose Samples for animation made here and Motion vectors for video.',
      'Raise Shutter angle for a longer blur: 180 is the classic film look, 360 blurs across a whole frame.',
      'Press play or scrub: the blur follows the speed, so slow parts stay crisp.',
    ],
    needs: [{ input: 'image', hint: 'Wire the moving picture (video or animation) you want to blur. A still picture has no motion and comes back unchanged.' }],
    seeAlso: ['frame-blend', 'directional-blur', 'motion-smear'],
  },
  inputs: { image: { type: 'image', required: true, label: 'Moving picture' } },
  outputs: { image: { type: 'image', label: 'Image' } },
  params: {
    method: {
      aka: ['In-between moments', 'Measured motion'],
      type: 'enum',
      default: 'auto',
      label: 'How',
      options: [
        { value: 'auto', label: 'Automatic' },
        { value: 'exact', label: 'Samples' },
        { value: 'vectors', label: 'Motion vectors' },
      ],
      hint: 'Animation made in this project can be sampled between frames. Video footage cannot, so its motion is measured instead. Automatic checks which one fits.',
    },
    shutter: {
      type: 'number',
      default: 180,
      min: 0,
      max: 720,
      softMax: 360,
      step: 1,
      unit: 'deg',
      label: 'Shutter angle',
      hint: 'How long the shutter stays open. 180° is the classic film look, 360° blurs across a whole frame, higher looks dreamy.',
    },
    samples: {
      type: 'number',
      default: 12,
      min: 2,
      max: 32,
      step: 1,
      integer: true,
      label: 'Quality',
      hint: 'How many in-between moments are averaged. More is smoother but each one re-renders everything wired in, so it gets slower. If fast movement shows stripes, raise it.',
      visibleIf: (p) => p.method !== 'vectors',
    },
    liveDelay: { ...liveDelayParam, visibleIf: (p) => p.method !== 'exact' },
  },
  summary: (p) => `${p.shutter}° · ${p.method === 'exact' ? 'in-between moments' : p.method === 'vectors' ? 'measured motion' : 'automatic'}`,
  async render(ctx) {
    const p = ctx.params;
    const src = ctx.in.image;
    const gpu = ctx.gpu;
    // A still picture has no motion (the node's "needs" entry in the guide tells the user).
    if (!ctx.inputVaries('image') || p.shutter <= 0) return { image: src };
    const { fps, loopSeconds: duration, loop } = ctx.time;
    const now = ctx.time.seconds;
    const span = p.shutter / 360 / fps; // seconds the shutter is open
    const wrap = (s: number) => (loop ? mod(s, Math.max(1 / fps, duration)) : Math.max(0, s));
    const pullAt = async (s: number): Promise<ImageValue | null> => {
      const v = (await (ctx.pull as unknown as (i: string, at: { seconds: number; fractional: boolean }) => Promise<unknown>)('image', { seconds: wrap(s), fractional: true })) as ImageValue | null;
      return v && v.width === src.width && v.height === src.height ? v : null;
    };

    let method = p.method;
    if (method === 'auto') {
      // Probe slightly before AND after now. Animation made in the project differs from this frame on both sides. Footage snaps to its
      // own frames (the video element floors the time to the clip's frame rate, which is not the project's), so at most ONE side can
      // land on a neighbouring video frame, unless the clip runs at more than ~3x the project rate. Only a difference on both sides
      // means "sampled between frames". Whole-frame quantised input (driven by time.frame) matches on both sides.
      const key = `${ctx.path}|${ctx.inputSignature('image')}`;
      const prev = decided.get(key);
      const fresh = ctx.quality === 'preview' && prev && ctx.time.frame >= prev.frame && ctx.time.frame - prev.frame < REPROBE_FRAMES;
      if (fresh) method = prev.method;
      else {
        const d = 0.15 / fps;
        const [ahead, behind] = [await pullAt(now + d), await pullAt(now - d)];
        const probe = biggestDifferences(gpu, src, ahead && ahead !== src ? ahead : null, behind && behind !== src ? behind : null);
        const remember = ([da, db]: [number, number], frame: number): 'exact' | 'vectors' => {
          const m = da > 0.004 && db > 0.004 ? 'exact' : 'vectors';
          decided.delete(key);
          decided.set(key, { method: m, frame });
          while (decided.size > 64) decided.delete(decided.keys().next().value as string);
          return m;
        };
        if (ctx.quality === 'preview' && prev && ctx.time.frame >= prev.frame) {
          // Preview with an earlier decision: keep using it for this frame and let the new answer arrive after the frame (no wait on the card).
          method = prev.method;
          const frame = ctx.time.frame;
          probe.then((r) => void remember(r, frame), () => undefined);
        } else {
          method = remember(await probe, ctx.time.frame);
        }
      }
    }

    // Never across a camera cut: a moment or a frame of another shot is left out.
    const cuts = ctx.cutsUpstream?.('image') ?? [];
    const total = Math.max(1, Math.round(duration * fps));
    const inShot = (s: number) => sameShot(cuts, ctx.time.frame, loop ? mod(Math.round(s * fps), total) : Math.max(0, Math.round(s * fps)));

    if (method === 'exact') {
      const n = Math.max(2, Math.round(p.samples));
      const frames: ImageValue[] = [];
      for (let i = 0; i < n; i++) {
        const at = now - span / 2 + (span * (i + 0.5)) / n;
        const f = inShot(at) ? await pullAt(at) : null;
        if (f) frames.push(f);
      }
      if (frames.length < 2) return { image: src };
      return { image: blendImages(gpu, frames, frames.map(() => 1), 'average') };
    }

    // Motion vectors.
    const opts = { scale: FLOW_DEFAULTS.scale, levels: FLOW_DEFAULTS.levels, iterations: FLOW_DEFAULTS.iterations, window: FLOW_DEFAULTS.window, fixedWindow: true };
    if (!inShot(now - 1 / fps)) return { image: src };
    const before = await pullFrameAbs(ctx as never, 'image', ctx.time.frame - 1, src, p.liveDelay);
    if (!before) return { image: src };
    const flow = flowBetween(gpu, src, before, null, opts);
    const out = gpu.pass({
      label: 'motion-blur-vectors',
      size: src,
      textures: { src, flow },
      uniforms: { k: p.shutter / 360 },
      wgsl: /* wgsl */ `
fn motion(q: vec2f) -> vec2f { return textureSampleLevel(flow, smp, clamp(q, vec2f(0.0), vec2f(1.0)), 0.0).rg; }
fn fx(uv: vec2f, px: vec2f) -> vec4f {
  // Flow is in fractions of the picture per frame. The blur reach is wider than the object edge, so look around for the
  // fastest nearby motion: the blur then also fills in just ahead of and behind a moving shape, not only inside it.
  var m = motion(uv);
  if (length(m * u.size) < 1.5) { m = vec2f(0.0); } // flow noise on still areas
  let reach = 3.0 / vec2f(textureDimensions(flow));
  for (var j = -1; j <= 1; j++) {
    for (var i = -1; i <= 1; i++) {
      var c = motion(uv + vec2f(f32(i), f32(j)) * reach);
      if (length(c * u.size) < 1.5) { c = vec2f(0.0); }
      if (dot(c * u.size, c * u.size) > dot(m * u.size, m * u.size)) { m = c; }
    }
  }
  let v = m * u.k;
  let len = length(v * u.size);
  if (len < 1.0) { return textureSampleLevel(src, smp, uv, 0.0); }
  let n = clamp(i32(ceil(len)), 2, 32);
  var acc = vec4f(0.0);
  for (var i = 0; i < n; i++) {
    let t = (f32(i) + 0.5) / f32(n) - 0.5;
    acc += textureSampleLevel(src, smp, uv + v * t, 0.0);
  }
  return acc / f32(n);
}`,
    });
    gpu.recycle(flow);
    return { image: out };
  },
});
